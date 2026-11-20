/**
 * Shared runtime of one refinement: retry once with a short timeout, a hard
 * deadline covering every retry, external-call counters and in-memory TTL caches
 * for places and route legs. Settings are read only from process.env.
 */

export const KEEP_PLAN_MESSAGE =
  "The map services could not be reached in time. Your current plan is kept unchanged; please try again.";

export interface LatLng {
  lat: number;
  lng: number;
}

export interface RouteLeg {
  travelTimeMinutes: number;
  distanceKm?: number;
  travelCost: number;
}

export interface PlaceRecord {
  name: string;
  lat: number;
  lng: number;
  fullAddress?: string;
  category?: string;
  averageTime?: number;
  averageSpend?: number;
  [key: string]: unknown;
}

/** Error carrying the HTTP status a refine route answers with. */
export class RefineError extends Error {
  readonly status: 400 | 422 | 502;

  constructor(status: 400 | 422 | 502, message: string) {
    super(message);
    this.name = "RefineError";
    this.status = status;
  }
}

/** An external call still failed after the single retry. */
export class ExternalCallError extends RefineError {
  constructor(cause?: unknown) {
    super(502, KEEP_PLAN_MESSAGE);
    this.name = "ExternalCallError";
    this.cause = cause;
  }
}

/** The hard deadline of the refinement has passed; no further call is started. */
export class DeadlineExceededError extends RefineError {
  constructor() {
    super(502, KEEP_PLAN_MESSAGE);
    this.name = "DeadlineExceededError";
  }
}

export interface RefineConfig {
  totalBudgetMs: number;
  callTimeoutMs: number;
  cacheTtlMs: number;
  maxCacheEntries: number;
}

const DEFAULT_TOTAL_BUDGET_MS = 9000;
const DEFAULT_CALL_TIMEOUT_MS = 2500;
const DEFAULT_CACHE_TTL_MS = 600000;
const MAX_CACHE_ENTRIES = 200;
/** Header values at or above this are absolute epoch milliseconds, below are a duration. */
const ABSOLUTE_DEADLINE_MIN = 100000000000;

function positiveNumber(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return raw !== undefined && raw.trim() !== "" && Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadRefineConfig(env: NodeJS.ProcessEnv = process.env): RefineConfig {
  return {
    totalBudgetMs: positiveNumber(env.REFINE_TOTAL_BUDGET_MS, DEFAULT_TOTAL_BUDGET_MS),
    callTimeoutMs: positiveNumber(env.REFINE_CALL_TIMEOUT_MS, DEFAULT_CALL_TIMEOUT_MS),
    cacheTtlMs: positiveNumber(env.REFINE_CACHE_TTL_MS, DEFAULT_CACHE_TTL_MS),
    maxCacheEntries: MAX_CACHE_ENTRIES
  };
}

interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

/** In-memory cache whose entries expire after a lifetime and which holds a bounded number of entries. */
export class TtlCache<V> {
  private readonly entries = new Map<string, CacheEntry<V>>();

  constructor(
    private readonly maxEntries: number,
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now
  ) {}

  get(key: string): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: V): void {
    this.entries.delete(key);
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
    }
    this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
  }

  get size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }
}

export interface RefineCaches {
  places: TtlCache<PlaceRecord[]>;
  legs: TtlCache<RouteLeg>;
}

export function createCaches(config: RefineConfig, now: () => number = Date.now): RefineCaches {
  return {
    places: new TtlCache<PlaceRecord[]>(config.maxCacheEntries, config.cacheTtlMs, now),
    legs: new TtlCache<RouteLeg>(config.maxCacheEntries, config.cacheTtlMs, now)
  };
}

let sharedCaches: RefineCaches | undefined;

/** Process-wide caches, so a later refinement is answered from what an earlier one fetched. */
export function getSharedCaches(): RefineCaches {
  if (!sharedCaches) sharedCaches = createCaches(loadRefineConfig());
  return sharedCaches;
}

function round(value: number, decimals: number): string {
  return value.toFixed(decimals);
}

/** Place cache key: preference, tag and location rounded to two decimals (about 1 km). */
export function placeCacheKey(preference: string, tag: string | undefined, location: LatLng): string {
  return [preference.toLowerCase(), (tag ?? "").trim().toLowerCase(), round(location.lat, 2), round(location.lng, 2)].join("|");
}

/** Route leg cache key: from and to rounded to four decimals (about 10 m). */
export function legCacheKey(from: LatLng, to: LatLng): string {
  return [round(from.lat, 4), round(from.lng, 4), round(to.lat, 4), round(to.lng, 4)].join("|");
}

export interface Attempt {
  signal: AbortSignal;
  timeoutMs: number;
}

export interface RetryOptions {
  timeoutMs: number;
  /** Absolute epoch milliseconds after which no attempt is started. */
  deadline: number;
  now?: () => number;
  onAttempt?: () => void;
}

function runAttempt<T>(call: (attempt: Attempt) => Promise<T>, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`external call timed out after ${Math.round(timeoutMs)} ms`));
    }, timeoutMs);
    Promise.resolve()
      .then(() => call({ signal: controller.signal, timeoutMs }))
      .then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error);
        }
      );
  });
}

/**
 * Runs `call` and retries it exactly once. Each attempt gets the smaller of the call timeout and
 * the time left before the deadline. With the deadline passed no attempt is started.
 */
export async function retryOnce<T>(call: (attempt: Attempt) => Promise<T>, options: RetryOptions): Promise<T> {
  const now = options.now ?? Date.now;
  let lastError: unknown;

  for (let attemptNumber = 0; attemptNumber < 2; attemptNumber += 1) {
    const remaining = options.deadline - now();
    if (remaining <= 0) throw new DeadlineExceededError();

    options.onAttempt?.();
    try {
      return await runAttempt(call, Math.min(options.timeoutMs, remaining));
    } catch (error) {
      lastError = error;
    }
  }
  throw new ExternalCallError(lastError);
}

export type CallKind = "places" | "routing" | "hubs";

export interface RefineCounters {
  places: number;
  routing: number;
  hubs: number;
  cacheHits: number;
}

export interface RefineContext {
  config: RefineConfig;
  deadline: number;
  now: () => number;
  counters: RefineCounters;
  caches: RefineCaches;
  /** Runs one external call through retryOnce and counts every attempt under `kind`. */
  call<T>(kind: CallKind, fn: (attempt: Attempt) => Promise<T>): Promise<T>;
  /** Answers from `cache` when present (counting a hit), otherwise loads and stores. */
  cached<V>(cache: TtlCache<V>, key: string, load: () => Promise<V>): Promise<V>;
  externalCalls(): number;
}

export interface ContextOptions {
  /** Raw X-Refine-Deadline header: a duration in ms, or an absolute epoch ms timestamp. */
  deadlineHeader?: string | string[];
  config?: RefineConfig;
  caches?: RefineCaches;
  now?: () => number;
}

function resolveDeadline(header: string | string[] | undefined, config: RefineConfig, now: number): number {
  const raw = Array.isArray(header) ? header[0] : header;
  const value = raw === undefined || raw.trim() === "" ? Number.NaN : Number(raw);
  if (Number.isFinite(value) && value > 0) {
    return value >= ABSOLUTE_DEADLINE_MIN ? value : now + value;
  }
  return now + config.totalBudgetMs;
}

export function createRefineContext(options: ContextOptions = {}): RefineContext {
  const config = options.config ?? loadRefineConfig();
  const now = options.now ?? Date.now;
  const caches = options.caches ?? getSharedCaches();
  const deadline = resolveDeadline(options.deadlineHeader, config, now());
  const counters: RefineCounters = { places: 0, routing: 0, hubs: 0, cacheHits: 0 };

  return {
    config,
    deadline,
    now,
    counters,
    caches,
    call<T>(kind: CallKind, fn: (attempt: Attempt) => Promise<T>): Promise<T> {
      return retryOnce(fn, {
        timeoutMs: config.callTimeoutMs,
        deadline,
        now,
        onAttempt: () => {
          counters[kind] += 1;
        }
      });
    },
    async cached<V>(cache: TtlCache<V>, key: string, load: () => Promise<V>): Promise<V> {
      const hit = cache.get(key);
      if (hit !== undefined) {
        counters.cacheHits += 1;
        return hit;
      }
      const value = await load();
      cache.set(key, value);
      return value;
    },
    externalCalls(): number {
      return counters.places + counters.routing + counters.hubs;
    }
  };
}
