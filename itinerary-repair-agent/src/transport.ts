import type { AppConfig } from "./config";
import type { FetchFn, HttpResponseLike } from "./http";

function reply(status: number, body: unknown): HttpResponseLike {
  return { status, text: async () => JSON.stringify(body) };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

const DRY_RUN_STEPS = [
  { action: "TRAVEL", description: "Head towards Dry Run Museum", location: "1 Sample Road", time: 12, cost: 20 },
  { action: "ACTIVITY", description: "MUSEUM: Dry Run Museum", location: "1 Sample Road", time: 60, cost: 100, preference: "museum" },
  { action: "RETURN", description: "Complete your journey and return home", location: "Original Starting Point", time: 12, cost: 20 },
];

/** Deterministic transport used when DRY_RUN=true: the same request always yields the same canned response. */
export const dryRunFetch: FetchFn = async (url, init) => {
  const path = new URL(url, "http://dry-run.invalid").pathname;
  const body = asRecord(init.body ? (JSON.parse(init.body) as unknown) : {});

  if (path === "/api/refine/plan/normalize") {
    const current = asRecord(body["currentPlan"]);
    const steps = Array.isArray(current["steps"]) ? current["steps"] : DRY_RUN_STEPS;
    return reply(200, { planType: "generated", address: "Dry Run Base", totalCost: "140", totalTimeUsed: "84", ...current, steps });
  }
  if (path === "/api/refine/user-input/normalize") {
    const input = asRecord(body["userInput"]);
    return reply(200, {
      preferences: Array.isArray(input["preferences"]) ? input["preferences"] : [],
      totalTime: typeof input["totalTime"] === "number" ? input["totalTime"] : 480,
      budget: typeof input["budget"] === "number" ? input["budget"] : 1000,
      location: asRecord(input["location"]),
      returnToHub: input["returnToHub"] === true,
      bufferTime: 30,
    });
  }
  if (path.startsWith("/api/discovery/places/")) {
    return reply(200, { placesByPreference: {}, searchFailed: false, noPlacesFound: [] });
  }
  if (path.startsWith("/api/intent/diffs/")) {
    return reply(200, { needsClarification: false, affectedSteps: [], preferencesAdded: [], preferencesRemoved: [] });
  }
  if (path === "/api/refine/plan/regenerate") {
    return reply(200, { plan: { steps: DRY_RUN_STEPS, totalCost: "140", totalTimeUsed: "84", address: "Dry Run Base" }, planType: "regenerated" });
  }
  if (path === "/api/refine/plan/feasibility") {
    return reply(200, { feasible: true, timeOk: true, budgetOk: true, returnLegOk: true });
  }
  if (path === "/api/refine/plan/return-leg") {
    return reply(200, { plan: asRecord(body["plan"]), hubName: "Dry Run Hub" });
  }
  if (path === "/api/refine/plan/legs/recompute") {
    const plan = asRecord(body["plan"]);
    const affected = Array.isArray(body["affectedSteps"]) ? (body["affectedSteps"] as unknown[]) : [];
    const steps = (Array.isArray(plan["steps"]) ? (plan["steps"] as unknown[]) : []).map((s, i) =>
      affected.includes(i) ? { ...asRecord(s), time: 10, cost: 20 } : s,
    );
    return reply(200, { plan: { ...plan, steps }, routingCalls: affected.length });
  }
  if (path === "/events/PlanRegenerated" || path === "/events/PlanRepairChecked") {
    return reply(200, { accepted: true });
  }
  return reply(404, { error: "unknown dry-run route" });
};

/** Chooses the transport: the stub under DRY_RUN, the global fetch otherwise. */
export function createTransport(config: AppConfig): FetchFn {
  if (config.dryRun) return dryRunFetch;
  return (url, init) => fetch(url, init);
}
