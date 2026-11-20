import { verifyServiceToken } from "../src/auth";
import { Deadline } from "../src/deadline";
import { ContractShapeError, DeadlineExceededError, ProviderRejectedError, ProviderUnavailableError } from "../src/errors";
import { silentLogger } from "../src/logger";
import { createRuntime } from "../src/runtime";
import { FEASIBLE, FakeNetwork, makePlan, sleep, testConfig } from "./helpers";

const longDeadline = (): Deadline => new Deadline(10000);

function setup(extra: Record<string, string> = {}) {
  const net = new FakeNetwork();
  const cfg = testConfig(extra);
  const rt = createRuntime(cfg, { fetchFn: net.fetchFn, logger: silentLogger });
  return { net, rt, cfg };
}

const plan = makePlan(["museum", "park"]);
const normalizedInput = { preferences: ["museum"], totalTime: 480, budget: 1000, location: { lat: 1, lng: 2 }, returnToHub: false };

describe("provider client requests (DRY_RUN=false, injected transport)", () => {
  it("reads the current plan with the real URL, method, body and a verifiable bearer token", async () => {
    const { net, rt, cfg } = setup();
    net.on("POST", "/api/refine/plan/normalize", { status: 200, body: { steps: plan.steps, totalCost: "1", totalTimeUsed: "2", address: "A", planType: "generated" } });
    const result = await rt.clients.readCurrentPlan({ steps: [] }, longDeadline());
    expect(result.address).toBe("A");
    const call = net.calls[0];
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${cfg.planwithinBackendUrl}/api/refine/plan/normalize`);
    expect(call.body).toEqual({ currentPlan: { steps: [] } });
    expect(verifyServiceToken(cfg.signingSecret, call.headers["authorization"])).toBe(true);
    expect(call.headers["x-user-role"]).toBeUndefined();
  });

  it("normalizes user input", async () => {
    const { net, rt, cfg } = setup();
    net.on("POST", "/api/refine/user-input/normalize", { status: 200, body: { ...normalizedInput, bufferTime: 30 } });
    const result = await rt.clients.normalizeUserInput({ totalTime: 480 }, longDeadline());
    expect(result.totalTime).toBe(480);
    expect(net.calls[0].url).toBe(`${cfg.planwithinBackendUrl}/api/refine/user-input/normalize`);
    expect(net.calls[0].body).toEqual({ userInput: { totalTime: 480 } });
  });

  it("reads places from the place discovery agent", async () => {
    const { net, rt, cfg } = setup();
    net.on("GET", /^\/api\/discovery\/places\//, { status: 200, body: { placesByPreference: { zoo: [{ name: "Zoo One" }] }, searchFailed: false, noPlacesFound: ["mall"] } });
    const result = await rt.clients.getPlaces("ref 1", longDeadline());
    expect(result.noPlacesFound).toEqual(["mall"]);
    expect(net.calls[0].method).toBe("GET");
    expect(net.calls[0].url).toBe(`${cfg.placeDiscoveryAgentUrl}/api/discovery/places/ref%201`);
    expect(net.calls[0].body).toBeUndefined();
  });

  it("reads the userInput diff from the intent agent", async () => {
    const { net, rt, cfg } = setup();
    net.on("GET", /^\/api\/intent\/diffs\//, { status: 200, body: { needsClarification: false, preferencesRemoved: ["park"], totalTime: 300 } });
    const result = await rt.clients.getDiff("ref-1", longDeadline());
    expect(result.preferencesRemoved).toEqual(["park"]);
    expect(net.calls[0].url).toBe(`${cfg.intentAgentUrl}/api/intent/diffs/ref-1`);
  });

  it("regenerates, checks feasibility, adds the return leg and recomputes legs with the contract bodies", async () => {
    const { net, rt, cfg } = setup();
    net.on("POST", "/api/refine/plan/regenerate", { status: 200, body: { plan, planType: "regenerated" } });
    net.on("POST", "/api/refine/plan/feasibility", { status: 200, body: FEASIBLE });
    net.on("POST", "/api/refine/plan/return-leg", { status: 200, body: { plan, hubName: "Central Hub" } });
    net.on("POST", "/api/refine/plan/legs/recompute", { status: 200, body: { plan, routingCalls: 2 } });
    const places = { museum: [] };

    expect((await rt.clients.regenerate(normalizedInput, places, longDeadline())).planType).toBe("regenerated");
    expect((await rt.clients.checkFeasibility(plan, normalizedInput, longDeadline())).feasible).toBe(true);
    expect((await rt.clients.addReturnLeg(plan, longDeadline())).hubName).toBe("Central Hub");
    expect((await rt.clients.recomputeLegs(plan, [0, 2], longDeadline())).routingCalls).toBe(2);

    expect(net.calls.map((c) => c.url)).toEqual([
      `${cfg.planwithinBackendUrl}/api/refine/plan/regenerate`,
      `${cfg.planwithinBackendUrl}/api/refine/plan/feasibility`,
      `${cfg.planwithinBackendUrl}/api/refine/plan/return-leg`,
      `${cfg.planwithinBackendUrl}/api/refine/plan/legs/recompute`,
    ]);
    expect(net.calls[0].body).toEqual({ userInput: normalizedInput, placesByPreference: places });
    expect(net.calls[1].body).toEqual({ plan, userInput: normalizedInput });
    expect(net.calls[2].body).toEqual({ plan, returnToHub: true });
    expect(net.calls[3].body).toEqual({ plan, affectedSteps: [0, 2] });
    net.calls.forEach((c) => expect(verifyServiceToken(cfg.signingSecret, c.headers["authorization"])).toBe(true));
  });

  it("publishes both events to the refinement orchestrator with a bearer token", async () => {
    const { net, rt, cfg } = setup();
    net.on("POST", "/events/PlanRegenerated", { status: 200, body: { accepted: true } });
    net.on("POST", "/events/PlanRepairChecked", { status: 200, body: { accepted: true } });
    await rt.clients.publishPlanRegenerated({ refinementId: "r", plan, planType: "regenerated", message: "m" });
    await rt.clients.publishPlanRepairChecked({ refinementId: "r", plan, planType: "repaired", feasible: false });
    expect(net.calls.map((c) => c.url)).toEqual([`${cfg.refinementOrchestratorUrl}/events/PlanRegenerated`, `${cfg.refinementOrchestratorUrl}/events/PlanRepairChecked`]);
    expect(net.calls[1].body).toEqual({ refinementId: "r", plan, planType: "repaired", feasible: false });
    net.calls.forEach((c) => expect(c.headers["authorization"]).toMatch(/^Bearer /));
  });
});

describe("retry, timeout, deadline and cache behaviour", () => {
  it("retries once on a 5xx and succeeds: exactly two attempts", async () => {
    const { net, rt } = setup();
    let n = 0;
    net.on("POST", "/api/refine/plan/feasibility", () => {
      n += 1;
      return n === 1 ? { status: 503, body: {} } : { status: 200, body: FEASIBLE };
    });
    const result = await rt.clients.checkFeasibility(plan, normalizedInput, longDeadline());
    expect(result.feasible).toBe(true);
    expect(net.count("/api/refine/plan/feasibility")).toBe(2);
  });

  it("fails twice with a typed keep-current-plan error after exactly two attempts", async () => {
    const { net, rt } = setup();
    net.on("POST", "/api/refine/plan/feasibility", { status: 502, body: {} });
    const failure = await rt.clients.checkFeasibility(plan, normalizedInput, longDeadline()).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ProviderUnavailableError);
    expect((failure as ProviderUnavailableError).keepCurrentPlan).toBe(true);
    expect(net.count("/api/refine/plan/feasibility")).toBe(2);
  });

  it("does not retry a 4xx answer", async () => {
    const { net, rt } = setup();
    net.on("POST", "/api/refine/plan/regenerate", { status: 422, body: { error: "no feasible plan" } });
    const failure = await rt.clients.regenerate(normalizedInput, {}, longDeadline()).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ProviderRejectedError);
    expect((failure as ProviderRejectedError).status).toBe(422);
    expect(net.count("/api/refine/plan/regenerate")).toBe(1);
  });

  it("retries once after a timeout and then gives up", async () => {
    const { net, rt } = setup({ PROVIDER_TIMEOUT_MS: "40" });
    net.on("GET", /^\/api\/intent\/diffs\//, async () => {
      await sleep(150);
      return { status: 200, body: { needsClarification: false } };
    });
    const failure = await rt.clients.getDiff("ref-1", longDeadline()).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ProviderUnavailableError);
    expect(net.count(/^\/api\/intent\/diffs\//)).toBe(2);
  });

  it("does not send a call after the refinement deadline has passed", async () => {
    const { net, rt } = setup();
    const failure = await rt.clients.getDiff("ref-1", new Deadline(0)).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(DeadlineExceededError);
    expect(net.calls).toHaveLength(0);
  });

  it("rejects a provider answer that does not match the contract shape", async () => {
    const { net, rt } = setup();
    net.on("POST", "/api/refine/plan/normalize", { status: 200, body: { totalCost: "1" } });
    const failure = await rt.clients.readCurrentPlan({}, longDeadline()).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ContractShapeError);
  });

  it("asking for the same preference places twice makes one provider call; another refinement is fetched again", async () => {
    const { net, rt } = setup();
    net.on("GET", /^\/api\/discovery\/places\//, { status: 200, body: { placesByPreference: {}, searchFailed: false } });
    await rt.clients.getPlaces("ref-1", longDeadline());
    await rt.clients.getPlaces("ref-1", longDeadline());
    expect(net.count(/^\/api\/discovery\/places\//)).toBe(1);
    await rt.clients.getPlaces("ref-2", longDeadline());
    expect(net.count(/^\/api\/discovery\/places\//)).toBe(2);
  });
});
