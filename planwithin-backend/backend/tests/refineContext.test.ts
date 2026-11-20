/**
 * Unit tests of the shared refinement runtime (refineContext.ts): retry once, the hard deadline,
 * counters and the TTL caches. No network is involved.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DeadlineExceededError,
  ExternalCallError,
  KEEP_PLAN_MESSAGE,
  RefineError,
  TtlCache,
  createCaches,
  createRefineContext,
  legCacheKey,
  loadRefineConfig,
  placeCacheKey,
  retryOnce,
  type Attempt,
  type RefineConfig
} from "../src/refine/refineContext";

const CONFIG: RefineConfig = { totalBudgetMs: 9000, callTimeoutMs: 2500, cacheTtlMs: 1000, maxCacheEntries: 3 };

function clock(start = 1_000_000): { now: () => number; advance: (ms: number) => void } {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    }
  };
}

describe("retryOnce", () => {
  it("returns the result of the first attempt without a retry", async () => {
    let attempts = 0;
    const value = await retryOnce(async () => {
      attempts += 1;
      return "ok";
    }, { timeoutMs: 100, deadline: Date.now() + 5000 });
    assert.equal(value, "ok");
    assert.equal(attempts, 1);
  });

  it("retries a failing call exactly once and returns the second result", async () => {
    let attempts = 0;
    const value = await retryOnce(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("first fails");
      return "second";
    }, { timeoutMs: 100, deadline: Date.now() + 5000 });
    assert.equal(value, "second");
    assert.equal(attempts, 2);
  });

  it("raises an ExternalCallError with the keep-current-plan message after the second failure", async () => {
    let attempts = 0;
    await assert.rejects(
      retryOnce(async () => {
        attempts += 1;
        throw new Error(`failure ${attempts}`);
      }, { timeoutMs: 100, deadline: Date.now() + 5000 }),
      (error: unknown) => {
        assert.ok(error instanceof ExternalCallError);
        assert.ok(error instanceof RefineError);
        assert.equal(error.status, 502);
        assert.equal(error.message, KEEP_PLAN_MESSAGE);
        return true;
      }
    );
    assert.equal(attempts, 2);
  });

  it("raises a DeadlineExceededError without starting a call when the deadline has passed", async () => {
    let attempts = 0;
    await assert.rejects(
      retryOnce(async () => {
        attempts += 1;
        return "never";
      }, { timeoutMs: 100, deadline: Date.now() - 1 }),
      (error: unknown) => error instanceof DeadlineExceededError && error.status === 502
    );
    assert.equal(attempts, 0);
  });

  it("does not start the retry when the first failure used up the deadline", async () => {
    const time = clock();
    let attempts = 0;
    await assert.rejects(
      retryOnce(async () => {
        attempts += 1;
        time.advance(600);
        throw new Error("slow failure");
      }, { timeoutMs: 100, deadline: time.now() + 500, now: time.now }),
      (error: unknown) => error instanceof DeadlineExceededError
    );
    assert.equal(attempts, 1);
  });

  it("gives each attempt the smaller of the call timeout and the time left", async () => {
    const time = clock();
    const timeouts: number[] = [];
    await assert.rejects(
      retryOnce(async (attempt: Attempt) => {
        timeouts.push(attempt.timeoutMs);
        time.advance(300);
        throw new Error("fail");
      }, { timeoutMs: 250, deadline: time.now() + 400, now: time.now }),
      ExternalCallError
    );
    assert.deepEqual(timeouts, [250, 100]);
  });

  it("aborts an attempt that outlasts its timeout and counts it as a failure", async () => {
    let aborted = 0;
    let attempts = 0;
    await assert.rejects(
      retryOnce(
        (attempt: Attempt) => {
          attempts += 1;
          return new Promise<string>(() => {
            attempt.signal.addEventListener("abort", () => {
              aborted += 1;
            });
          });
        },
        { timeoutMs: 10, deadline: Date.now() + 5000 }
      ),
      ExternalCallError
    );
    assert.equal(attempts, 2);
    assert.equal(aborted, 2);
  });
});

describe("TtlCache", () => {
  it("expires entries after the configured lifetime", () => {
    const time = clock();
    const cache = new TtlCache<string>(10, 1000, time.now);
    cache.set("k", "v");
    assert.equal(cache.get("k"), "v");
    time.advance(999);
    assert.equal(cache.get("k"), "v");
    time.advance(1);
    assert.equal(cache.get("k"), undefined);
    assert.equal(cache.size, 0);
  });

  it("holds at most the fixed number of entries, dropping the oldest", () => {
    const cache = new TtlCache<number>(2, 1000);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);
    assert.equal(cache.size, 2);
    assert.equal(cache.get("a"), undefined);
    assert.equal(cache.get("b"), 2);
    assert.equal(cache.get("c"), 3);
  });
});

describe("cache keys", () => {
  it("round the place location to two decimals and ignore case", () => {
    const one = placeCacheKey("Eating", " Street Food ", { lat: 12.9001, lng: 77.6001 });
    const two = placeCacheKey("eating", "street food", { lat: 12.9004, lng: 77.5999 });
    assert.equal(one, two);
    assert.notEqual(one, placeCacheKey("eating", "cafe", { lat: 12.9001, lng: 77.6001 }));
    assert.notEqual(one, placeCacheKey("eating", "street food", { lat: 12.95, lng: 77.6 }));
  });

  it("round route legs to four decimals", () => {
    const from = { lat: 12.90001, lng: 77.60001 };
    const to = { lat: 12.91, lng: 77.62 };
    assert.equal(legCacheKey(from, to), legCacheKey({ lat: 12.90004, lng: 77.59999 }, to));
    assert.notEqual(legCacheKey(from, to), legCacheKey({ lat: 12.9005, lng: 77.6 }, to));
  });
});

describe("createRefineContext", () => {
  it("defaults the deadline to the total budget of 9000 ms", () => {
    const time = clock();
    const ctx = createRefineContext({ config: CONFIG, now: time.now, caches: createCaches(CONFIG, time.now) });
    assert.equal(ctx.deadline, time.now() + 9000);
  });

  it("reads the deadline header as a duration or as an absolute timestamp", () => {
    const time = clock();
    const caches = createCaches(CONFIG, time.now);
    const duration = createRefineContext({ config: CONFIG, now: time.now, caches, deadlineHeader: "2500" });
    assert.equal(duration.deadline, time.now() + 2500);
    const absolute = createRefineContext({ config: CONFIG, now: time.now, caches, deadlineHeader: "1700000000000" });
    assert.equal(absolute.deadline, 1_700_000_000_000);
    const invalid = createRefineContext({ config: CONFIG, now: time.now, caches, deadlineHeader: ["soon"] });
    assert.equal(invalid.deadline, time.now() + 9000);
  });

  it("counts every attempt under its kind, including the retry", async () => {
    const ctx = createRefineContext({ config: CONFIG, caches: createCaches(CONFIG) });
    await assert.rejects(ctx.call("routing", () => Promise.reject(new Error("down"))), ExternalCallError);
    await ctx.call("places", () => Promise.resolve([]));
    assert.deepEqual(ctx.counters, { places: 1, routing: 2, hubs: 0, cacheHits: 0 });
    assert.equal(ctx.externalCalls(), 3);
  });

  it("answers a cache hit with no external call and counts the hit", async () => {
    const ctx = createRefineContext({ config: CONFIG, caches: createCaches(CONFIG) });
    const cache = new TtlCache<string>(5, 1000);
    let loads = 0;
    const load = (): Promise<string> => {
      loads += 1;
      return Promise.resolve("value");
    };
    assert.equal(await ctx.cached(cache, "key", load), "value");
    assert.equal(await ctx.cached(cache, "key", load), "value");
    assert.equal(loads, 1);
    assert.equal(ctx.counters.cacheHits, 1);
  });

  it("does not cache a failed load", async () => {
    const ctx = createRefineContext({ config: CONFIG, caches: createCaches(CONFIG) });
    await assert.rejects(ctx.cached(ctx.caches.legs, "k", () => Promise.reject(new Error("fail"))));
    assert.equal(ctx.caches.legs.size, 0);
  });
});

describe("loadRefineConfig", () => {
  it("uses the defaults when nothing valid is set", () => {
    assert.deepEqual(loadRefineConfig({}), { totalBudgetMs: 9000, callTimeoutMs: 2500, cacheTtlMs: 600000, maxCacheEntries: 200 });
    assert.equal(loadRefineConfig({ REFINE_TOTAL_BUDGET_MS: "abc" }).totalBudgetMs, 9000);
    assert.equal(loadRefineConfig({ REFINE_TOTAL_BUDGET_MS: "-4" }).totalBudgetMs, 9000);
  });

  it("reads the three settings from the environment", () => {
    const config = loadRefineConfig({ REFINE_TOTAL_BUDGET_MS: "7000", REFINE_CALL_TIMEOUT_MS: "1500", REFINE_CACHE_TTL_MS: "30000" });
    assert.equal(config.totalBudgetMs, 7000);
    assert.equal(config.callTimeoutMs, 1500);
    assert.equal(config.cacheTtlMs, 30000);
  });
});
