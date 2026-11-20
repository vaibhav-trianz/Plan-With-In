import { z } from "zod";
import type { Config } from "./config";
import { signServiceToken } from "./auth";
import { logger } from "./logger";
import {
  NormalizedPlanSchema,
  NormalizedUserInputSchema,
  type NormalizedPlan,
  type NormalizedUserInput,
} from "./schemas";

/** The only outbound operations the agent may perform. */
export const TOOL_ALLOWLIST = {
  normalize_user_input: "/api/refine/user-input/normalize",
  normalize_plan: "/api/refine/plan/normalize",
} as const;
export type ToolName = keyof typeof TOOL_ALLOWLIST;

export function assertToolAllowed(name: string): asserts name is ToolName {
  if (!Object.prototype.hasOwnProperty.call(TOOL_ALLOWLIST, name)) {
    throw new ToolNotAllowedError(name);
  }
}

export class ToolNotAllowedError extends Error {
  constructor(name: string) {
    super(`tool ${name} is not on the allowlist`);
  }
}

/** Raised when a backend call fails for good. `invalid` means the backend rejected the payload (400). */
export class BackendError extends Error {
  constructor(
    message: string,
    readonly kind: "invalid" | "unavailable" | "bad_response",
    readonly status?: number,
  ) {
    super(message);
  }
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface BackendClient {
  normalizeUserInput(userInput: Record<string, unknown>): Promise<NormalizedUserInput>;
  normalizePlan(currentPlan: Record<string, unknown>): Promise<NormalizedPlan>;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Deterministic transport used when DRY_RUN=true: answers both normalize operations from the request body. */
export const dryRunFetch: FetchLike = async (url, init) => {
  const body = asRecord(JSON.parse(typeof init.body === "string" ? init.body : "{}"));
  const json = (payload: unknown, status = 200): Response =>
    new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });

  if (url.endsWith(TOOL_ALLOWLIST.normalize_user_input)) {
    const userInput = asRecord(body.userInput);
    const budgetRaw = userInput.budget;
    const budgetAmount =
      typeof budgetRaw === "number"
        ? budgetRaw
        : typeof asRecord(budgetRaw).amount === "number"
          ? (asRecord(budgetRaw).amount as number)
          : 500;
    const location = asRecord(userInput.location);
    return json({
      budget: budgetAmount,
      location: Object.keys(location).length > 0 ? location : { lat: Number(userInput.lat ?? 0), lng: Number(userInput.lng ?? 0) },
      totalTime: typeof userInput.totalTime === "number" ? userInput.totalTime : 180,
      bufferTime: typeof userInput.bufferTime === "number" ? userInput.bufferTime : 30,
      preferences: Array.isArray(userInput.preferences) ? userInput.preferences : [],
      returnToHub: typeof userInput.returnToHub === "boolean" ? userInput.returnToHub : false,
    });
  }
  if (url.endsWith(TOOL_ALLOWLIST.normalize_plan)) {
    const plan = asRecord(body.currentPlan);
    return json({
      steps: Array.isArray(plan.steps) ? plan.steps : [],
      address: typeof plan.address === "string" ? plan.address : undefined,
      totalCost: plan.totalCost === undefined ? undefined : String(plan.totalCost),
      totalTimeUsed: plan.totalTimeUsed === undefined ? undefined : String(plan.totalTimeUsed),
    });
  }
  return json({ error: "unknown operation" }, 404);
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Typed HTTP client for the two planwithin-backend normalize operations. */
export function createBackendClient(config: Config, fetchImpl?: FetchLike): BackendClient {
  const transport: FetchLike = fetchImpl ?? (config.DRY_RUN ? dryRunFetch : (url, init) => fetch(url, init));

  function authHeaders(): Record<string, string> {
    if (config.DRY_RUN && !config.SERVICE_TOKEN_SECRET) return {};
    return { authorization: `Bearer ${signServiceToken(config.SERVICE_TOKEN_SECRET, "intent-agent")}` };
  }

  async function call<T>(tool: ToolName, body: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> {
    assertToolAllowed(tool);
    const base = config.PLANWITHIN_BACKEND_URL.replace(/\/+$/, "");
    if (!base && !config.DRY_RUN) throw new BackendError("PLANWITHIN_BACKEND_URL is not configured", "unavailable");
    const url = `${base}${TOOL_ALLOWLIST[tool]}`;
    const attempts = config.BACKEND_RETRIES + 1;
    let lastError: BackendError = new BackendError("backend call failed", "unavailable");

    for (let attempt = 1; attempt <= attempts; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.BACKEND_TIMEOUT_MS);
      try {
        const res = await transport(url, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json", ...authHeaders() },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (res.status === 400) {
          throw new BackendError(`${tool} rejected the payload`, "invalid", 400);
        }
        if (!res.ok) {
          lastError = new BackendError(`${tool} returned status ${res.status}`, "unavailable", res.status);
        } else {
          const parsed = schema.safeParse(await res.json());
          if (!parsed.success) throw new BackendError(`${tool} response failed validation`, "bad_response", res.status);
          return parsed.data;
        }
      } catch (err) {
        if (err instanceof BackendError && err.kind !== "unavailable") throw err;
        lastError = err instanceof BackendError ? err : new BackendError(`${tool} call failed`, "unavailable");
      } finally {
        clearTimeout(timer);
      }
      logger.warn("backend_call_failed", { tool, attempt });
      if (attempt < attempts) await sleep(50);
    }
    throw lastError;
  }

  return {
    normalizeUserInput: (userInput) =>
      call("normalize_user_input", { userInput }, NormalizedUserInputSchema),
    normalizePlan: (currentPlan) => call("normalize_plan", { currentPlan }, NormalizedPlanSchema),
  };
}
