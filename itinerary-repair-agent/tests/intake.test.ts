import { FakeNetwork, arrange, buildProcessor, eventBodies, makePlace, makePlan, placesReadyEvent, sleep, testConfig } from "./helpers";

const four = makePlan(["museum", "park", "cafe", "mall"]);
const zoo = { zoo: [makePlace("Zoo One", 12.95, 77.55)] };
const REGEN = "/events/PlanRegenerated";
const CHECKED = "/events/PlanRepairChecked";

function eventPaths(net: FakeNetwork): string[] {
  return net.calls.filter((c) => c.path.startsWith("/events/")).map((c) => c.path);
}

describe("PlacesReady intake", () => {
  it("repairs a small change and publishes PlanRepairChecked once with plan, feasible, plan type, and refinement id", async () => {
    const net = new FakeNetwork();
    arrange(net, { plan: four, diff: { preferencesRemoved: ["park"], preferencesAdded: ["zoo"] }, places: zoo, preferences: ["museum", "cafe", "mall", "zoo"] });
    const { rt, processor } = buildProcessor(net);
    const result = await processor.handle(placesReadyEvent(four));
    expect(result).toMatchObject({ status: "published", event: "PlanRepairChecked" });
    expect(eventPaths(net)).toEqual([CHECKED]);
    const [body] = eventBodies(net, CHECKED);
    expect(body).toMatchObject({ refinementId: "ref-1", planType: "repaired", feasible: true });
    const plan = body["plan"] as { steps: Array<{ description: string }> };
    expect(plan.steps[3].description).toBe("ZOO: Zoo One");
    expect(net.calls.find((c) => c.path === CHECKED)?.url).toBe(`${rt.config.refinementOrchestratorUrl}${CHECKED}`);
    expect(rt.store.get("ref-1")).toMatchObject({ addedNames: ["zoo one"], currentPlan: four });
    expect(rt.store.get("ref-1")?.repairedPlan).toBeDefined();
  });

  it("publishes feasible false when the re-check fails so the flow owner can call the fallback", async () => {
    const net = new FakeNetwork();
    arrange(net, { plan: four, diff: { preferencesRemoved: ["park"], preferencesAdded: ["zoo"] }, places: zoo, feasibility: { feasible: false, timeOk: false, budgetOk: true, returnLegOk: true } });
    const { processor } = buildProcessor(net);
    await processor.handle(placesReadyEvent(four));
    const [body] = eventBodies(net, CHECKED);
    expect(body).toMatchObject({ feasible: false, planType: "repaired" });
    expect(String(body["message"])).toContain("time");
  });

  it("regenerates when more than half is affected and publishes PlanRegenerated with plan type regenerated", async () => {
    const net = new FakeNetwork();
    arrange(net, { plan: four, diff: { preferencesRemoved: ["museum", "park", "cafe"] }, places: zoo });
    net.on("POST", "/api/refine/plan/regenerate", { status: 200, body: { plan: makePlan(["zoo", "beach"]), planType: "generated" } });
    const { processor } = buildProcessor(net);
    const result = await processor.handle(placesReadyEvent(four));
    expect(result).toMatchObject({ status: "published", event: "PlanRegenerated" });
    expect(eventPaths(net)).toEqual([REGEN]);
    const [body] = eventBodies(net, REGEN);
    expect(body).toMatchObject({ refinementId: "ref-1", planType: "regenerated" });
    expect((body["plan"] as { steps: unknown[] }).steps).toHaveLength(5);
    expect(net.count("/api/refine/plan/legs/recompute")).toBe(0);
  });

  it("keeps the current plan and publishes a clear message when regeneration answers 422", async () => {
    const net = new FakeNetwork();
    arrange(net, { plan: four, diff: { preferencesRemoved: ["museum", "park", "cafe"] } });
    net.on("POST", "/api/refine/plan/regenerate", { status: 422, body: { error: "no feasible plan" } });
    const { processor } = buildProcessor(net);
    await processor.handle(placesReadyEvent(four));
    const [body] = eventBodies(net, REGEN);
    expect(body["plan"]).toEqual(four);
    expect(String(body["message"])).toContain("kept");
    expect(net.count("/api/refine/plan/regenerate")).toBe(1);
  });

  it("keeps the current plan after a 502 on regeneration retried once", async () => {
    const net = new FakeNetwork();
    arrange(net, { plan: four, diff: { preferencesRemoved: ["museum", "park", "cafe"] } });
    net.on("POST", "/api/refine/plan/regenerate", { status: 502, body: {} });
    const { processor } = buildProcessor(net);
    await processor.handle(placesReadyEvent(four));
    expect(net.count("/api/refine/plan/regenerate")).toBe(2);
    expect(eventBodies(net, REGEN)[0]["plan"]).toEqual(four);
  });

  it("with only a budget change keeps all steps, recomputes nothing and takes the repair path", async () => {
    const net = new FakeNetwork();
    arrange(net, { plan: four, diff: { budget: 300 } });
    const { processor } = buildProcessor(net);
    await processor.handle(placesReadyEvent(four));
    expect(net.count("/api/refine/plan/legs/recompute")).toBe(0);
    expect(net.count("/api/refine/plan/regenerate")).toBe(0);
    expect(eventBodies(net, CHECKED)[0]["plan"]).toMatchObject({ steps: four.steps });
  });

  it("leaves the plan unchanged and publishes a clear message when the event says the search failed", async () => {
    const net = new FakeNetwork();
    arrange(net, { plan: four, diff: { preferencesRemoved: ["park"] } });
    const { processor } = buildProcessor(net);
    await processor.handle(placesReadyEvent(four, { searchFailed: true }));
    expect(net.count("/api/refine/plan/legs/recompute")).toBe(0);
    expect(net.count("/api/refine/plan/regenerate")).toBe(0);
    const [body] = eventBodies(net, CHECKED);
    expect(body["plan"]).toEqual(four);
    expect(String(body["message"])).toContain("search failed");
  });

  it("also keeps the plan when the discovery agent reports the search failed", async () => {
    const net = new FakeNetwork();
    arrange(net, { plan: four, diff: { preferencesRemoved: ["park"] }, searchFailed: true });
    const { processor } = buildProcessor(net);
    await processor.handle(placesReadyEvent(four));
    expect(eventBodies(net, CHECKED)[0]["plan"]).toEqual(four);
    expect(net.count("/api/refine/plan/feasibility")).toBe(0);
  });

  it("produces no change and no event when the diff needs clarification", async () => {
    const net = new FakeNetwork();
    arrange(net, { plan: four, diff: { needsClarification: true, preferencesRemoved: ["park"] } });
    const { processor } = buildProcessor(net);
    const result = await processor.handle(placesReadyEvent(four));
    expect(result).toEqual({ status: "ignored", reason: "needs_clarification" });
    expect(eventPaths(net)).toEqual([]);
    expect(net.count("/api/refine/plan/legs/recompute")).toBe(0);
  });

  it("keeps the current plan when a context read fails after the retry", async () => {
    const net = new FakeNetwork();
    arrange(net, { plan: four, diff: { preferencesRemoved: ["park"] } });
    net.on("GET", /^\/api\/intent\/diffs\//, { status: 502, body: {} });
    const { processor } = buildProcessor(net);
    await processor.handle(placesReadyEvent(four));
    expect(net.count(/^\/api\/intent\/diffs\//)).toBe(2);
    const [body] = eventBodies(net, CHECKED);
    expect(String(body["message"])).toContain("kept");
    expect(body["plan"]).toMatchObject({ steps: four.steps });
  });

  it("runs the four context reads concurrently", async () => {
    const net = new FakeNetwork();
    arrange(net, { plan: four, diff: { budget: 300 } });
    const delayed = (body: unknown) => async () => {
      await sleep(200);
      return { status: 200, body };
    };
    net.on("GET", /^\/api\/intent\/diffs\//, delayed({ needsClarification: false, budget: 300 }));
    net.on("GET", /^\/api\/discovery\/places\//, delayed({ placesByPreference: {}, searchFailed: false }));
    net.on("POST", "/api/refine/plan/normalize", delayed(four));
    net.on("POST", "/api/refine/user-input/normalize", delayed({ preferences: [], totalTime: 480, budget: 1000, location: {} }));
    const { processor } = buildProcessor(net);
    const began = Date.now();
    await processor.handle(placesReadyEvent(four));
    expect(Date.now() - began).toBeLessThan(400);
    expect(net.count(/^\/api\/(intent|discovery|refine\/(plan|user-input)\/normalize)/)).toBe(4);
  });

  it("a 1-of-6 refinement skips regeneration, recomputes only the two neighbouring legs and finishes well under 10 seconds", async () => {
    const six = makePlan(["p0", "p1", "p2", "p3", "p4", "p5"]);
    const net = new FakeNetwork();
    arrange(net, { plan: six, diff: { preferencesRemoved: ["p2"] }, places: { p0: [makePlace("Alt Place", 12.93, 77.53)] }, preferences: ["p0"] });
    const { processor } = buildProcessor(net);
    const began = Date.now();
    await processor.handle(placesReadyEvent(six));
    expect(Date.now() - began).toBeLessThan(10000);
    expect(net.count("/api/refine/plan/regenerate")).toBe(0);
    expect(net.count("/api/refine/plan/legs/recompute")).toBe(1);
    const recompute = net.calls.find((c) => c.path === "/api/refine/plan/legs/recompute");
    expect((recompute?.body as { affectedSteps: number[] }).affectedSteps).toEqual([4, 6]);
  });

  it("submit acknowledges at once, processes in the background and survives a failed publish", async () => {
    const net = new FakeNetwork();
    arrange(net, { plan: four, diff: { budget: 300 } });
    net.on("POST", CHECKED, { status: 500, body: {} });
    const { processor } = buildProcessor(net);
    processor.submit(placesReadyEvent(four));
    await expect(processor.settled()).resolves.toBeUndefined();
    expect(net.count(CHECKED)).toBe(2);
  });

  it("publishes with a bearer token and no bare role header", async () => {
    const net = new FakeNetwork();
    arrange(net, { plan: four, diff: { budget: 300 } });
    const { processor } = buildProcessor(net, testConfig());
    await processor.handle(placesReadyEvent(four));
    expect(net.calls.length).toBeGreaterThan(0);
    net.calls.forEach((c) => {
      expect(c.headers["authorization"]).toMatch(/^Bearer /);
      expect(c.headers["x-user-role"]).toBeUndefined();
    });
  });
});
