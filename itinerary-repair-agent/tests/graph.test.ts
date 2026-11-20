import { Deadline } from "../src/deadline";
import { buildGraph, routeAtStart } from "../src/graph";
import { recomputeLegsCached, checkPlan } from "../src/legs";
import { DECISION_001, decision001, routeAfterDecision001 } from "../src/nodes/decision001";
import { STAGE_007, makeStage007 } from "../src/nodes/stage007";
import { STAGE_008, stage008 } from "../src/nodes/stage008";
import { STAGE_009, stage009 } from "../src/nodes/stage009";
import { STAGE_010, makeStage010 } from "../src/nodes/stage010";
import { STAGE_011, makeStage011 } from "../src/nodes/stage011";
import { STAGE_012, makeStage012 } from "../src/nodes/stage012";
import { silentLogger } from "../src/logger";
import { createRuntime } from "../src/runtime";
import type { EventContext, GraphStateType, RepairWorking } from "../src/state";
import type { Diff, NormalizedUserInput, Plan, PlacesResponse } from "../src/types";
import { FakeNetwork, arrange, makePlace, makePlan, sleep, testConfig } from "./helpers";

function setup() {
  const net = new FakeNetwork();
  const config = testConfig();
  const rt = createRuntime(config, { fetchFn: net.fetchFn, logger: silentLogger });
  return { net, rt, config };
}

function stateOf(partial: Partial<GraphStateType>): GraphStateType {
  return {
    mode: "event",
    deadline: new Deadline(10000),
    ctx: undefined,
    fallbackInput: undefined,
    summary: undefined,
    route: undefined,
    working: undefined,
    outcome: undefined,
    ...partial,
  };
}

function makeCtx(plan: Plan, diff: Partial<Diff>, places: PlacesResponse["placesByPreference"] = {}, normalized: Partial<NormalizedUserInput> = {}): EventContext {
  return {
    refinementId: "ref-1",
    userInput: {},
    diff: { needsClarification: false, ...diff },
    places: { placesByPreference: places, searchFailed: false, noPlacesFound: [] },
    plan,
    normalized: { preferences: ["museum", "cafe", "mall", "zoo"], totalTime: 480, budget: 1000, location: { lat: 1, lng: 2 }, returnToHub: false, ...normalized },
  };
}

const four = makePlan(["museum", "park", "cafe", "mall"]);
const repairDiff: Partial<Diff> = { preferencesRemoved: ["park"], preferencesAdded: ["zoo"] };
const zooPlaces = { zoo: [makePlace("Zoo One", 12.95, 77.55)] };

function workingAfterReplace(): RepairWorking {
  const steps = [...four.steps];
  steps[3] = { action: "ACTIVITY", description: "ZOO: Zoo One", location: "Zoo Street", time: 45, cost: 50, preference: "zoo" };
  return { plan: four, steps, changedActivities: [3], noPlaces: [], addedNames: ["zoo one"] };
}

describe("decision_001_more_than_half_of_plan_affected", () => {
  it("routes half or fewer affected to repair (yes branch)", async () => {
    const ctx = makeCtx(four, { preferencesRemoved: ["museum", "park"] });
    const update = await decision001(stateOf({ ctx }));
    expect(update.route).toBe("repair");
    expect(update.summary?.affectedCount).toBe(2);
    expect(routeAfterDecision001(stateOf({ route: update.route }))).toBe("repair");
  });

  it("routes strictly more than half affected to regeneration (no branch)", async () => {
    const ctx = makeCtx(four, { preferencesRemoved: ["museum", "park", "cafe"] });
    const update = await decision001(stateOf({ ctx }));
    expect(update.route).toBe("regenerate");
    expect(routeAfterDecision001(stateOf({ route: update.route }))).toBe("regenerate");
  });

  it("takes the repair path when only the budget changes", async () => {
    const update = await decision001(stateOf({ ctx: makeCtx(four, { budget: 300 }) }));
    expect(update.route).toBe("repair");
    expect(update.summary?.affectedCount).toBe(0);
  });

  it("fails clearly when the event context is missing", async () => {
    await expect(decision001(stateOf({}))).rejects.toThrow("event context");
  });
});

describe("stage_007_fully_regenerate_the_plan", () => {
  it("regenerates from the normalized input and the places and labels the plan regenerated", async () => {
    const { net, rt } = setup();
    net.on("POST", "/api/refine/plan/regenerate", { status: 200, body: { plan: makePlan(["a", "b"]), planType: "generated" } });
    const ctx = makeCtx(four, {}, zooPlaces);
    const update = await makeStage007(rt)(stateOf({ ctx }));
    expect(update.outcome?.kind).toBe("regenerated");
    expect(update.outcome?.kind === "regenerated" && update.outcome.plan.planType).toBe("regenerated");
    expect(net.calls[0].body).toEqual({ userInput: ctx.normalized, placesByPreference: zooPlaces });
  });

  it("keeps the current plan with a clear message on a 422", async () => {
    const { net, rt } = setup();
    net.on("POST", "/api/refine/plan/regenerate", { status: 422, body: { error: "no feasible plan" } });
    const update = await makeStage007(rt)(stateOf({ ctx: makeCtx(four, {}) }));
    expect(update.outcome).toMatchObject({ kind: "kept", path: "regenerate", plan: four });
    expect(update.outcome && "message" in update.outcome ? update.outcome.message : "").toContain("kept");
    expect(net.count("/api/refine/plan/regenerate")).toBe(1);
  });

  it("keeps the current plan after a 502 retried once", async () => {
    const { net, rt } = setup();
    net.on("POST", "/api/refine/plan/regenerate", { status: 502, body: {} });
    const update = await makeStage007(rt)(stateOf({ ctx: makeCtx(four, {}) }));
    expect(update.outcome?.kind).toBe("kept");
    expect(net.count("/api/refine/plan/regenerate")).toBe(2);
  });
});

describe("stage_008_keep_unaffected_plan_steps and stage_009_replace_affected_activity_steps", () => {
  it("stage 008 starts from a copy of every current step", async () => {
    const update = await stage008(stateOf({ ctx: makeCtx(four, repairDiff) }));
    expect(update.working?.steps).toEqual(four.steps);
    expect(update.working?.steps).not.toBe(four.steps);
  });

  it("stage 009 replaces only the affected activity step", async () => {
    const ctx = makeCtx(four, repairDiff, zooPlaces);
    const decided = await decision001(stateOf({ ctx }));
    const kept = await stage008(stateOf({ ctx }));
    const update = await stage009(stateOf({ ctx, summary: decided.summary, working: kept.working }));
    expect(update.working?.changedActivities).toEqual([3]);
    expect(update.working?.steps[3].description).toBe("ZOO: Zoo One");
    expect(update.working?.steps[1]).toBe(four.steps[1]);
    expect(update.working?.addedNames).toEqual(["zoo one"]);
  });

  it("stage 009 reports interests without places", async () => {
    const ctx = makeCtx(four, repairDiff, { zoo: [] });
    const decided = await decision001(stateOf({ ctx }));
    const kept = await stage008(stateOf({ ctx }));
    const update = await stage009(stateOf({ ctx, summary: decided.summary, working: kept.working }));
    expect(update.working?.noPlaces).toEqual(["zoo"]);
    expect(update.working?.steps).toEqual(four.steps);
  });

  it("stage 009 needs the repair state", async () => {
    await expect(stage009(stateOf({ ctx: makeCtx(four, repairDiff) }))).rejects.toThrow("repair state");
  });
});

describe("stage_010_recompute_travel_for_neighbouring_legs", () => {
  it("sends only the legs next to the changed step", async () => {
    const { net, rt } = setup();
    arrange(net, { plan: four });
    const update = await makeStage010(rt)(stateOf({ ctx: makeCtx(four, repairDiff), working: workingAfterReplace() }));
    const body = net.calls[0].body as { affectedSteps: number[] };
    expect(net.count("/api/refine/plan/legs/recompute")).toBe(1);
    expect(body.affectedSteps).toEqual([2, 4]);
    expect(update.working?.steps[2].time).toBe(7);
    expect(update.working?.steps[1]).toBe(four.steps[1]);
    expect(update.outcome).toBeUndefined();
  });

  it("makes no call when nothing changed", async () => {
    const { net, rt } = setup();
    const working: RepairWorking = { plan: four, steps: [...four.steps], changedActivities: [], noPlaces: [], addedNames: [] };
    const update = await makeStage010(rt)(stateOf({ ctx: makeCtx(four, {}), working }));
    expect(net.calls).toHaveLength(0);
    expect(update.working?.steps).toEqual(four.steps);
  });

  it("keeps the current plan unchanged with a message when routing fails after the retry", async () => {
    const { net, rt } = setup();
    net.on("POST", "/api/refine/plan/legs/recompute", { status: 502, body: {} });
    const update = await makeStage010(rt)(stateOf({ ctx: makeCtx(four, repairDiff), working: workingAfterReplace() }));
    expect(net.count("/api/refine/plan/legs/recompute")).toBe(2);
    expect(update.outcome).toMatchObject({ kind: "kept", path: "repair", plan: four });
  });

  it("keeps the current plan when the deadline has run out and sends nothing", async () => {
    const { net, rt } = setup();
    const update = await makeStage010(rt)(stateOf({ ctx: makeCtx(four, repairDiff), working: workingAfterReplace(), deadline: new Deadline(0) }));
    expect(net.calls).toHaveLength(0);
    expect(update.outcome && "message" in update.outcome ? update.outcome.message : "").toContain("ran out of time");
  });
});

describe("stage_011_re_check_time_budget_and_return_leg", () => {
  const working = (): RepairWorking => ({ ...workingAfterReplace(), plan: { ...four, steps: workingAfterReplace().steps } });

  it("takes the verdict from the feasibility call and does not add a return leg when return-to-hub is off", async () => {
    const { net, rt } = setup();
    arrange(net, { plan: four });
    const update = await makeStage011(rt)(stateOf({ ctx: makeCtx(four, repairDiff), working: working() }));
    expect(update.outcome).toMatchObject({ kind: "repaired", feasible: true });
    expect(update.outcome?.kind === "repaired" && update.outcome.plan.planType).toBe("repaired");
    expect(net.count("/api/refine/plan/return-leg")).toBe(0);
    expect(net.count("/api/refine/plan/feasibility")).toBe(1);
  });

  it("adds the return leg and keeps the hub name when return-to-hub is on", async () => {
    const { net, rt } = setup();
    arrange(net, { plan: four });
    const update = await makeStage011(rt)(stateOf({ ctx: makeCtx(four, repairDiff, {}, { returnToHub: true }), working: working() }));
    expect(net.count("/api/refine/plan/return-leg")).toBe(1);
    expect(update.outcome?.kind === "repaired" && update.outcome.plan.hubName).toBe("Central Hub");
  });

  it("reports feasible false with the matching flags when time or budget breaks", async () => {
    const { net, rt } = setup();
    arrange(net, { plan: four, feasibility: { feasible: false, timeOk: false, budgetOk: true, returnLegOk: true } });
    const update = await makeStage011(rt)(stateOf({ ctx: makeCtx(four, repairDiff), working: working() }));
    expect(update.outcome).toMatchObject({ kind: "repaired", feasible: false });
    expect(update.outcome?.kind === "repaired" && update.outcome.message).toContain("time");
  });

  it("considers the return leg only when return-to-hub is true", async () => {
    const verdict = { feasible: false, timeOk: true, budgetOk: true, returnLegOk: false };
    const off = setup();
    arrange(off.net, { plan: four, feasibility: verdict });
    const checkedOff = await checkPlan(off.rt.clients, four, makeCtx(four, {}).normalized, new Deadline(10000));
    expect(checkedOff.feasible).toBe(true);
    expect(checkedOff.returnLegOk).toBe(true);

    const on = setup();
    arrange(on.net, { plan: four, feasibility: verdict });
    const checkedOn = await checkPlan(on.rt.clients, four, makeCtx(four, {}, {}, { returnToHub: true }).normalized, new Deadline(10000));
    expect(checkedOn.feasible).toBe(false);
    expect(checkedOn.returnLegOk).toBe(false);
  });

  it("keeps the current plan when the hub lookup fails after the retry", async () => {
    const { net, rt } = setup();
    arrange(net, { plan: four });
    net.on("POST", "/api/refine/plan/return-leg", { status: 502, body: {} });
    const update = await makeStage011(rt)(stateOf({ ctx: makeCtx(four, repairDiff, {}, { returnToHub: true }), working: working() }));
    expect(net.count("/api/refine/plan/return-leg")).toBe(2);
    expect(update.outcome).toMatchObject({ kind: "kept", path: "repair", plan: four });
  });

  it("passes an earlier keep-current-plan outcome through without calling anyone", async () => {
    const { net, rt } = setup();
    const outcome = { kind: "kept" as const, path: "repair" as const, plan: four, message: "kept" };
    const update = await makeStage011(rt)(stateOf({ ctx: makeCtx(four, repairDiff), working: working(), outcome }));
    expect(update).toEqual({});
    expect(net.calls).toHaveLength(0);
  });
});

describe("stage_012_fall_back_to_closest_feasible_plan", () => {
  it("answers with a fallback failure when no stored refinement exists", async () => {
    const { rt } = setup();
    const update = await makeStage012(rt)(stateOf({ mode: "fallback", fallbackInput: { refinementId: "unknown", userInput: {} } }));
    expect(update.outcome?.kind).toBe("fallback_failed");
  });

  it("needs the fallback input", async () => {
    const { rt } = setup();
    await expect(makeStage012(rt)(stateOf({ mode: "fallback" }))).rejects.toThrow("fallback input");
  });
});

describe("compiled graph", () => {
  it("contains a node for every process step", () => {
    const { rt } = setup();
    const names = Object.keys(buildGraph(rt).nodes);
    [DECISION_001, STAGE_007, STAGE_008, STAGE_009, STAGE_010, STAGE_011, STAGE_012].forEach((n) => expect(names).toContain(n));
  });

  it("starts at the threshold decision for events and at stage 012 for the fallback", () => {
    expect(routeAtStart(stateOf({ mode: "event" }))).toBe("event");
    expect(routeAtStart(stateOf({ mode: "fallback" }))).toBe("fallback");
  });

  it("runs the repair chain end to end, keeping unaffected steps and sending only neighbouring legs", async () => {
    const { net, rt } = setup();
    arrange(net, { plan: four });
    const ctx = makeCtx(four, repairDiff, zooPlaces);
    const result = await buildGraph(rt).invoke({ mode: "event", deadline: new Deadline(10000), ctx });
    expect(result.route).toBe("repair");
    expect(result.outcome?.kind).toBe("repaired");
    const plan = result.outcome?.kind === "repaired" ? result.outcome.plan : undefined;
    expect(plan?.steps[3].description).toBe("ZOO: Zoo One");
    expect(plan?.steps[1]).toEqual(four.steps[1]);
    expect(plan?.steps[5]).toEqual(four.steps[5]);
    expect(net.paths()).toEqual(["POST /api/refine/plan/legs/recompute", "POST /api/refine/plan/feasibility"]);
    expect(net.count("/api/refine/plan/regenerate")).toBe(0);
  });

  it("runs full regeneration when more than half is affected and never repairs", async () => {
    const { net, rt } = setup();
    arrange(net, { plan: four });
    net.on("POST", "/api/refine/plan/regenerate", { status: 200, body: { plan: makePlan(["a", "b"]), planType: "generated" } });
    const ctx = makeCtx(four, { preferencesRemoved: ["museum", "park", "cafe"] }, zooPlaces);
    const result = await buildGraph(rt).invoke({ mode: "event", deadline: new Deadline(10000), ctx });
    expect(result.route).toBe("regenerate");
    expect(result.outcome?.kind).toBe("regenerated");
    expect(net.paths()).toEqual(["POST /api/refine/plan/regenerate"]);
  });

  it("with exactly half affected repairs instead of regenerating", async () => {
    const { net, rt } = setup();
    arrange(net, { plan: four });
    const ctx = makeCtx(four, { preferencesRemoved: ["museum", "park"] });
    const result = await buildGraph(rt).invoke({ mode: "event", deadline: new Deadline(10000), ctx });
    expect(result.route).toBe("repair");
    expect(net.count("/api/refine/plan/regenerate")).toBe(0);
  });

  it("a budget-only change keeps every step and recomputes nothing", async () => {
    const { net, rt } = setup();
    arrange(net, { plan: four });
    const ctx = makeCtx(four, { budget: 300 });
    const result = await buildGraph(rt).invoke({ mode: "event", deadline: new Deadline(10000), ctx });
    expect(result.outcome?.kind === "repaired" && result.outcome.plan.steps).toEqual(four.steps);
    expect(net.paths()).toEqual(["POST /api/refine/plan/feasibility"]);
  });

  it("a routing failure returns the current plan unchanged and skips the re-check", async () => {
    const { net, rt } = setup();
    arrange(net, { plan: four });
    net.on("POST", "/api/refine/plan/legs/recompute", { status: 502, body: {} });
    const result = await buildGraph(rt).invoke({ mode: "event", deadline: new Deadline(10000), ctx: makeCtx(four, repairDiff, zooPlaces) });
    expect(result.outcome).toMatchObject({ kind: "kept", plan: four });
    expect(net.count("/api/refine/plan/feasibility")).toBe(0);
  });
});

describe("leg recomputation and leg cache", () => {
  const plan = makePlan(["p0", "p1", "p2", "p3"]);

  it("recomputes independent segments concurrently", async () => {
    const { net, rt } = setup();
    const starts: number[] = [];
    net.on("POST", "/api/refine/plan/legs/recompute", async (call) => {
      starts.push(Date.now());
      await sleep(150);
      return { status: 200, body: { plan: (call.body as { plan: Plan }).plan, routingCalls: 1 } };
    });
    const began = Date.now();
    await recomputeLegsCached(rt.clients, plan, [0, 2, 6, 8], new Deadline(10000));
    expect(net.count("/api/refine/plan/legs/recompute")).toBe(2);
    expect(Date.now() - began).toBeLessThan(290);
    expect(Math.abs(starts[1] - starts[0])).toBeLessThan(100);
  });

  it("does not send legs already in the cache and fetches a changed leg again", async () => {
    const { net, rt } = setup();
    arrange(net, { plan });
    await recomputeLegsCached(rt.clients, plan, [2, 4], new Deadline(10000));
    await recomputeLegsCached(rt.clients, plan, [2, 4], new Deadline(10000));
    expect(net.count("/api/refine/plan/legs/recompute")).toBe(1);
    const moved: Plan = { ...plan, steps: plan.steps.map((s, i) => (i === 3 ? { ...s, location: "Somewhere else" } : s)) };
    await recomputeLegsCached(rt.clients, moved, [2, 4], new Deadline(10000));
    expect(net.count("/api/refine/plan/legs/recompute")).toBe(2);
  });
});
