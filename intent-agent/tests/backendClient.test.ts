import { verifyServiceToken } from "../src/auth";
import {
  assertToolAllowed,
  BackendError,
  createBackendClient,
  dryRunFetch,
  ToolNotAllowedError,
  type FetchLike,
} from "../src/backendClient";
import { currentPlan, hangUntilAborted, jsonResponse, testConfig, userInput } from "./helpers";

const normalizedInput = {
  budget: 1000,
  location: { lat: 12.97, lng: 77.59 },
  totalTime: 480,
  bufferTime: 30,
  preferences: ["Eating", "Shopping"],
  returnToHub: false,
};
const normalizedPlan = {
  steps: currentPlan.steps,
  address: "Central Hub",
  planType: "generated",
  totalCost: "300",
  totalTimeUsed: "200",
};

function recorder(handler: (n: number, init: RequestInit) => Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl: FetchLike = (url, init) => {
    calls.push({ url, init });
    return handler(calls.length, init);
  };
  return { calls, fetchImpl };
}

describe("backend client with DRY_RUN=false against a stubbed transport", () => {
  const config = testConfig({ DRY_RUN: "false" });

  it("calls the normalize-user-input contract path with a signed bearer token", async () => {
    const { calls, fetchImpl } = recorder(async () => jsonResponse(normalizedInput));
    const client = createBackendClient(config, fetchImpl);
    const result = await client.normalizeUserInput(userInput);
    expect(result).toEqual(normalizedInput);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${config.PLANWITHIN_BACKEND_URL}/api/refine/user-input/normalize`);
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ userInput });
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.authorization.startsWith("Bearer ")).toBe(true);
    expect(verifyServiceToken(config.SERVICE_TOKEN_SECRET, headers.authorization.slice(7)).sub).toBe("intent-agent");
    expect(headers["x-user-role"]).toBeUndefined();
  });

  it("calls the normalize-plan contract path and validates the response shape", async () => {
    const { calls, fetchImpl } = recorder(async () => jsonResponse(normalizedPlan));
    const client = createBackendClient(config, fetchImpl);
    const result = await client.normalizePlan(currentPlan);
    expect(result.steps).toHaveLength(3);
    expect(result.totalCost).toBe("300");
    expect(calls[0].url).toBe(`${config.PLANWITHIN_BACKEND_URL}/api/refine/plan/normalize`);
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ currentPlan });
  });

  it("does not retry a 400 and reports the rejection", async () => {
    const { calls, fetchImpl } = recorder(async () => jsonResponse({ error: "invalid user input" }, 400));
    const client = createBackendClient(config, fetchImpl);
    await expect(client.normalizeUserInput(userInput)).rejects.toMatchObject({ kind: "invalid", status: 400 });
    expect(calls).toHaveLength(1);
  });

  it("retries once after a timeout and then succeeds", async () => {
    const { calls, fetchImpl } = recorder((n, init) =>
      n === 1 ? hangUntilAborted(init) : Promise.resolve(jsonResponse(normalizedInput)),
    );
    const client = createBackendClient(config, fetchImpl);
    await expect(client.normalizeUserInput(userInput)).resolves.toEqual(normalizedInput);
    expect(calls).toHaveLength(2);
  });

  it("fails after two timeouts", async () => {
    const { calls, fetchImpl } = recorder((_n, init) => hangUntilAborted(init));
    const client = createBackendClient(config, fetchImpl);
    await expect(client.normalizePlan(currentPlan)).rejects.toMatchObject({ kind: "unavailable" });
    expect(calls).toHaveLength(2);
  });

  it("retries a 503 once and fails when it repeats", async () => {
    const { calls, fetchImpl } = recorder(async () => jsonResponse({}, 503));
    const client = createBackendClient(config, fetchImpl);
    await expect(client.normalizePlan(currentPlan)).rejects.toBeInstanceOf(BackendError);
    expect(calls).toHaveLength(2);
  });

  it("rejects a response that does not match the contract shape", async () => {
    const { fetchImpl } = recorder(async () => jsonResponse({ budget: "lots" }));
    const client = createBackendClient(config, fetchImpl);
    await expect(client.normalizeUserInput(userInput)).rejects.toMatchObject({ kind: "bad_response" });
  });

  it("fails when the backend URL is not configured", async () => {
    const unset = testConfig({ DRY_RUN: "false", PLANWITHIN_BACKEND_URL: "" });
    const client = createBackendClient(unset, async () => jsonResponse(normalizedInput));
    await expect(client.normalizeUserInput(userInput)).rejects.toMatchObject({ kind: "unavailable" });
  });
});

describe("backend client under DRY_RUN", () => {
  it("answers both operations from the deterministic transport", async () => {
    const client = createBackendClient(testConfig({ DRY_RUN: "true" }));
    const input = await client.normalizeUserInput(userInput);
    expect(input).toMatchObject({ totalTime: 480, budget: 1000, preferences: ["Eating", "Shopping"] });
    const plan = await client.normalizePlan(currentPlan);
    expect(plan.steps).toHaveLength(3);
    expect(plan.totalCost).toBe("300");
  });

  it("returns 404 for an unknown path and derives budgets from objects", async () => {
    const unknown = await dryRunFetch("/other", { method: "POST", body: "{}" });
    expect(unknown.status).toBe(404);
    const res = await dryRunFetch("/api/refine/user-input/normalize", {
      method: "POST",
      body: JSON.stringify({ userInput: { budget: { amount: 250 }, lat: 1, lng: 2 } }),
    });
    expect(await res.json()).toMatchObject({ budget: 250, location: { lat: 1, lng: 2 } });
  });
});

describe("tool allowlist", () => {
  it("allows only the two normalize operations", () => {
    expect(() => assertToolAllowed("normalize_user_input")).not.toThrow();
    expect(() => assertToolAllowed("normalize_plan")).not.toThrow();
    expect(() => assertToolAllowed("delete_plan")).toThrow(ToolNotAllowedError);
  });
});
