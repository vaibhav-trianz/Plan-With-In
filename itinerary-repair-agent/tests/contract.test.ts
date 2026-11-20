import request from "supertest";
import { verifyServiceToken } from "../src/auth";
import { createApp } from "../src/appFactory";
import { OUTBOUND_OPERATIONS } from "../src/clients";
import { Deadline } from "../src/deadline";
import { loadConfig } from "../src/config";
import { DryRunChatModel } from "../src/llm";
import { silentLogger } from "../src/logger";
import { createRuntime } from "../src/runtime";
import { dryRunFetch } from "../src/transport";
import { FakeNetwork, arrange, bearer, makePlace, makePlan, placesReadyEvent, testConfig } from "./helpers";
import type { RecordedCall } from "./helpers";

const four = makePlan(["museum", "park", "cafe", "mall"]);

function template(call: RecordedCall): string {
  return `${call.method} ${call.path.replace(/^(\/api\/(?:discovery\/places|intent\/diffs))\/[^/]+$/, "$1/{refinementId}")}`;
}

const allowed = new Set<string>(OUTBOUND_OPERATIONS.map((o) => `${o.method} ${o.path}`));

describe("outbound calls match the frozen dependency contracts", () => {
  it("lists exactly the contract operations: eight dependency reads/commands and the two published events", () => {
    expect([...allowed].sort()).toEqual(
      [
        "GET /api/discovery/places/{refinementId}",
        "GET /api/intent/diffs/{refinementId}",
        "POST /api/refine/plan/feasibility",
        "POST /api/refine/plan/legs/recompute",
        "POST /api/refine/plan/normalize",
        "POST /api/refine/plan/regenerate",
        "POST /api/refine/plan/return-leg",
        "POST /api/refine/user-input/normalize",
        "POST /events/PlanRegenerated",
        "POST /events/PlanRepairChecked",
      ].sort(),
    );
  });

  it("every call made across repair, regeneration and fallback is a contract operation with a bearer token and no role header", async () => {
    const net = new FakeNetwork();
    const config = testConfig();
    arrange(net, {
      plan: four,
      diff: { preferencesRemoved: ["park"], preferencesAdded: ["zoo"] },
      places: { zoo: [makePlace("Zoo One", 12.95, 77.55)] },
      preferences: ["museum", "cafe", "mall", "zoo"],
      returnToHub: true,
    });
    const app = createApp(config, { fetchFn: net.fetchFn, model: new DryRunChatModel(), logger: silentLogger });
    await request(app).post("/events/PlacesReady").set("Authorization", bearer(config)).send(placesReadyEvent(four));
    await app.locals.processor.settled();
    await request(app).post("/api/repair/fallback").set("Authorization", bearer(config)).send({ refinementId: "ref-1", userInput: { totalTime: 100 } });

    const regen = new FakeNetwork();
    arrange(regen, { plan: four, diff: { preferencesRemoved: ["museum", "park", "cafe"] } });
    const second = createApp(config, { fetchFn: regen.fetchFn, logger: silentLogger });
    await request(second).post("/events/PlacesReady").send(placesReadyEvent(four));
    await second.locals.processor.settled();

    const calls = [...net.calls, ...regen.calls];
    expect(calls.length).toBeGreaterThan(10);
    const seen = new Set(calls.map(template));
    seen.forEach((op) => expect(allowed.has(op)).toBe(true));
    ["POST /api/refine/plan/regenerate", "POST /api/refine/plan/return-leg", "POST /events/PlanRegenerated", "POST /events/PlanRepairChecked"].forEach((op) => expect(seen.has(op)).toBe(true));
    calls.forEach((call) => {
      expect(verifyServiceToken(config.signingSecret, call.headers["authorization"])).toBe(true);
      expect(call.headers["x-user-role"]).toBeUndefined();
    });
  });

  it("sends each call to the base URL of the service that owns the operation", async () => {
    const net = new FakeNetwork();
    const config = testConfig();
    arrange(net, { plan: four, diff: { budget: 100 } });
    const app = createApp(config, { fetchFn: net.fetchFn, logger: silentLogger });
    await request(app).post("/events/PlacesReady").send(placesReadyEvent(four));
    await app.locals.processor.settled();
    const owners: Record<string, string> = {
      "planwithin-backend": config.planwithinBackendUrl,
      "place-discovery-agent": config.placeDiscoveryAgentUrl,
      "intent-agent": config.intentAgentUrl,
      "refinement-orchestrator": config.refinementOrchestratorUrl,
    };
    for (const call of net.calls) {
      const op = OUTBOUND_OPERATIONS.find((o) => `${o.method} ${o.path}` === template(call));
      expect(op).toBeDefined();
      if (op) expect(call.url.startsWith(`${owners[op.owner]}/`)).toBe(true);
    }
  });
});

describe("dry-run transport answers every consumed operation in the contract shape", () => {
  const rt = createRuntime(loadConfig({ ...process.env, DRY_RUN: "true" }), { logger: silentLogger });
  const deadline = () => new Deadline(5000);
  const plan = makePlan(["museum", "park"]);

  it("normalizes the plan and the user input", async () => {
    const current = await rt.clients.readCurrentPlan({ steps: plan.steps }, deadline());
    expect(current.steps).toHaveLength(plan.steps.length);
    const normalized = await rt.clients.normalizeUserInput({ preferences: ["museum"], totalTime: 300, budget: 700, returnToHub: true }, deadline());
    expect(normalized).toMatchObject({ preferences: ["museum"], totalTime: 300, budget: 700, returnToHub: true });
  });

  it("reads places and the diff", async () => {
    await expect(rt.clients.getPlaces("r1", deadline())).resolves.toMatchObject({ placesByPreference: {}, searchFailed: false });
    await expect(rt.clients.getDiff("r1", deadline())).resolves.toMatchObject({ needsClarification: false });
  });

  it("regenerates, checks feasibility, adds the return leg and recomputes", async () => {
    const regenerated = await rt.clients.regenerate({ preferences: [], totalTime: 1, budget: 1, location: {} }, {}, deadline());
    expect(regenerated.planType).toBe("regenerated");
    await expect(rt.clients.checkFeasibility(plan, { preferences: [], totalTime: 1, budget: 1, location: {} }, deadline())).resolves.toMatchObject({ feasible: true });
    await expect(rt.clients.addReturnLeg(plan, deadline())).resolves.toMatchObject({ hubName: "Dry Run Hub" });
    const recomputed = await rt.clients.recomputeLegs(plan, [0], deadline());
    expect(recomputed.plan.steps[0]).toMatchObject({ time: 10, cost: 20 });
    expect(recomputed.routingCalls).toBe(1);
  });

  it("accepts both published events", async () => {
    await expect(rt.clients.publishPlanRegenerated({ refinementId: "r1", plan, planType: "regenerated" })).resolves.toBeUndefined();
    await expect(rt.clients.publishPlanRepairChecked({ refinementId: "r1", plan, planType: "repaired", feasible: true })).resolves.toBeUndefined();
  });

  it("answers an unknown path with 404 and is deterministic for the same input", async () => {
    const init = { method: "GET", headers: {} };
    expect((await dryRunFetch("http://any.test/unknown", init)).status).toBe(404);
    const a = await (await dryRunFetch("http://any.test/api/discovery/places/r1", init)).text();
    const b = await (await dryRunFetch("http://any.test/api/discovery/places/r1", init)).text();
    expect(a).toBe(b);
  });

  it("fills in the default plan when the dry-run read has no steps to echo", async () => {
    const res = await dryRunFetch("http://any.test/api/refine/plan/normalize", { method: "POST", headers: {}, body: JSON.stringify({ currentPlan: {} }) });
    const body = JSON.parse(await res.text()) as { steps: unknown[] };
    expect(body.steps.length).toBeGreaterThan(0);
  });
});
