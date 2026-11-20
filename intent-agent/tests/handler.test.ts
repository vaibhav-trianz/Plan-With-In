import type { BackendClient } from "../src/backendClient";
import { BackendError, createBackendClient } from "../src/backendClient";
import { buildGraph, type IntentGraph } from "../src/graph";
import { createRefinementHandler, clarificationKey } from "../src/handler";
import type { EventPublisher } from "../src/events";
import { DryRunChatModel } from "../src/dryRunModel";
import { InMemoryDiffRepository } from "../src/repository";
import type { NormalizedPlan, NormalizedUserInput, RefinementRequested, UserInputDiffReady } from "../src/schemas";
import { currentPlan, places, RecordingPublisher, ScriptedModel, testConfig, userInput } from "./helpers";

const normalizedInput: NormalizedUserInput = {
  budget: 1000,
  location: { lat: 12.97, lng: 77.59 },
  totalTime: 480,
  bufferTime: 30,
  preferences: ["Eating", "Shopping"],
  returnToHub: false,
};
const normalizedPlan: NormalizedPlan = { steps: currentPlan.steps, address: "Central Hub" };

const okBackend: BackendClient = {
  normalizeUserInput: async () => normalizedInput,
  normalizePlan: async () => normalizedPlan,
};

function event(overrides: Partial<RefinementRequested> = {}): RefinementRequested {
  return { refinementId: "h-1", requestText: "add games", userInput, currentPlan, placesByPreference: places, ...overrides };
}

function setup(options: { backend?: BackendClient; graph?: IntentGraph; publisher?: EventPublisher } = {}) {
  const config = testConfig({ DRY_RUN: "true" });
  const repo = new InMemoryDiffRepository();
  const publisher = new RecordingPublisher();
  const graph = options.graph ?? buildGraph({ model: new DryRunChatModel(), config });
  const handle = createRefinementHandler({
    config,
    repo,
    backend: options.backend ?? okBackend,
    graph,
    publisher: options.publisher ?? publisher,
  });
  return { config, repo, publisher, handle };
}

describe("refinement handler", () => {
  it("stores the diff and publishes UserInputDiffReady once with the pass-through fields", async () => {
    const { handle, repo, publisher } = setup();
    const outcome = await handle(event());
    expect(outcome.status).toBe("processed");
    const stored = await repo.get("h-1");
    expect(stored?.diff.preferencesAdded).toEqual(["Games"]);
    expect(stored?.eventPublished).toBe(true);
    expect(publisher.events).toHaveLength(1);
    const sent: UserInputDiffReady = publisher.events[0];
    expect(sent).toEqual({
      refinementId: "h-1",
      userInput,
      currentPlan,
      lat: 12.97,
      lng: 77.59,
      needsClarification: false,
      preferencesAdded: ["Games"],
      preferencesRemoved: [],
      searchTags: {},
      placesByPreference: places,
    });
  });

  it("omits placesByPreference when the request did not carry it", async () => {
    const { handle, publisher } = setup();
    await handle(event({ placesByPreference: undefined }));
    expect("placesByPreference" in publisher.events[0]).toBe(false);
  });

  it("treats a redelivered message as a duplicate", async () => {
    const { handle, publisher } = setup();
    await handle(event());
    expect(await handle(event())).toEqual({ status: "duplicate" });
    expect(publisher.events).toHaveLength(1);
  });

  it("treats two simultaneous deliveries as one run", async () => {
    const { handle, publisher } = setup();
    const [a, b] = await Promise.all([handle(event()), handle(event())]);
    expect([a.status, b.status].sort()).toEqual(["duplicate", "processed"]);
    expect(publisher.events).toHaveLength(1);
  });

  it("runs again for a new clarification answer on the same refinement", async () => {
    const { handle, publisher } = setup();
    await handle(event({ requestText: "make it better" }));
    const second = await handle(event({ requestText: "make it better", clarificationAnswer: "add reading" }));
    expect(second.status).toBe("processed");
    expect(publisher.events.map((e) => e.needsClarification)).toEqual([true, false]);
    expect(publisher.events[1].preferencesAdded).toEqual(["Reading"]);
  });

  it("keys clarification answers by hash and uses an empty key for none", () => {
    expect(clarificationKey(undefined)).toBe("");
    expect(clarificationKey("add reading")).toMatch(/^[0-9a-f]{64}$/);
    expect(clarificationKey("a")).not.toBe(clarificationKey("b"));
  });

  it("publishes an unchanged diff when the backend rejects the user input", async () => {
    const backend: BackendClient = {
      normalizeUserInput: async () => {
        throw new BackendError("rejected", "invalid", 400);
      },
      normalizePlan: async () => normalizedPlan,
    };
    const { handle, repo, publisher } = setup({ backend });
    expect(await handle(event())).toEqual({ status: "failed", reason: "backend_rejected" });
    const diff = (await repo.get("h-1"))?.diff;
    expect(diff).toMatchObject({
      needsClarification: false,
      preferencesAdded: [],
      preferencesRemoved: [],
      affectedSteps: [],
      totalTime: 480,
      budget: 1000,
      returnToHub: false,
    });
    expect(publisher.events).toHaveLength(1);
    expect(publisher.events[0]).toMatchObject({ needsClarification: false, preferencesAdded: [], preferencesRemoved: [] });
    expect(publisher.events[0].lat).toBe(12.97);
  });

  it("leaves the plan unchanged when the normalize call fails twice", async () => {
    const config = testConfig({ DRY_RUN: "false" });
    let calls = 0;
    const backend = createBackendClient(config, async () => {
      calls += 1;
      throw new Error("down");
    });
    const { handle, publisher } = setup({ backend });
    expect(await handle(event())).toEqual({ status: "failed", reason: "backend_unavailable" });
    expect(calls).toBeGreaterThanOrEqual(2);
    expect(publisher.events).toHaveLength(1);
    expect(publisher.events[0]).toMatchObject({ needsClarification: false, preferencesAdded: [], preferencesRemoved: [] });
  });

  it("publishes an unchanged diff when the graph run itself fails", async () => {
    const graph = { invoke: async () => { throw new Error("graph crashed"); } } as unknown as IntentGraph;
    const { handle, publisher } = setup({ graph });
    expect(await handle(event())).toEqual({ status: "failed", reason: "run_failed" });
    expect(publisher.events[0]).toMatchObject({ needsClarification: false, preferencesAdded: [] });
  });

  it("asks for clarification when the model keeps returning invalid output, after 3 attempts per step", async () => {
    const config = testConfig({ DRY_RUN: "true" });
    const model = new ScriptedModel(() => "this is not json");
    const publisher = new RecordingPublisher();
    const repo = new InMemoryDiffRepository();
    const handle = createRefinementHandler({
      config,
      repo,
      backend: okBackend,
      graph: buildGraph({ model, config }),
      publisher,
    });
    const outcome = await handle(event());
    expect(outcome.status).toBe("processed");
    const interpretCalls = model.requests.filter((r) => r.system.includes("STEP: interpret_request"));
    expect(interpretCalls).toHaveLength(3);
    const diff = (await repo.get("h-1"))?.diff;
    expect(diff?.needsClarification).toBe(true);
    expect(diff?.preferencesAdded).toEqual([]);
    expect(diff?.clarifyingQuestion).not.toBe("");
    expect(publisher.events[0].needsClarification).toBe(true);
  });

  it("still returns the stored diff when the event cannot be delivered", async () => {
    const failing: EventPublisher = {
      publishDiffReady: async () => {
        throw new Error("subscriber down");
      },
    };
    const { handle, repo } = setup({ publisher: failing });
    expect((await handle(event())).status).toBe("processed");
    expect((await repo.get("h-1"))?.eventPublished).toBe(false);
    expect((await handle(event())).status).toBe("processed");
  });
});
