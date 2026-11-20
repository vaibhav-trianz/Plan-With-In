import type { ZodType, ZodTypeDef } from "zod";
import { TtlCache } from "./cache";
import type { AppConfig } from "./config";
import type { Deadline } from "./deadline";
import { ContractShapeError } from "./errors";
import { ProviderHttp } from "./http";
import type {
  Diff,
  FeasibilityResponse,
  NormalizedUserInput,
  Plan,
  PlacesResponse,
  PlanRegeneratedEvent,
  PlanRepairCheckedEvent,
  RecomputeResponse,
  RegenerateResponse,
  ReturnLegResponse,
} from "./types";
import {
  DiffSchema,
  FeasibilityResponseSchema,
  NormalizedUserInputSchema,
  PlacesResponseSchema,
  PlanSchema,
  RecomputeResponseSchema,
  RegenerateResponseSchema,
  ReturnLegResponseSchema,
} from "./types";

/** Every outbound operation this service performs: method, path template and the dependency that serves it. */
export const OUTBOUND_OPERATIONS = [
  { owner: "planwithin-backend", method: "POST", path: "/api/refine/plan/normalize" },
  { owner: "planwithin-backend", method: "POST", path: "/api/refine/user-input/normalize" },
  { owner: "place-discovery-agent", method: "GET", path: "/api/discovery/places/{refinementId}" },
  { owner: "planwithin-backend", method: "POST", path: "/api/refine/plan/regenerate" },
  { owner: "planwithin-backend", method: "POST", path: "/api/refine/plan/feasibility" },
  { owner: "planwithin-backend", method: "POST", path: "/api/refine/plan/return-leg" },
  { owner: "intent-agent", method: "GET", path: "/api/intent/diffs/{refinementId}" },
  { owner: "planwithin-backend", method: "POST", path: "/api/refine/plan/legs/recompute" },
  { owner: "refinement-orchestrator", method: "POST", path: "/events/PlanRegenerated" },
  { owner: "refinement-orchestrator", method: "POST", path: "/events/PlanRepairChecked" },
] as const;

export interface CachedLeg {
  time?: number;
  cost?: number;
}

function parseShape<T>(schema: ZodType<T, ZodTypeDef, unknown>, operation: string, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new ContractShapeError(operation, result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  }
  return result.data;
}

/** Typed clients for every consumed operation, plus the places and route-leg caches. */
export class ProviderClients {
  private readonly placesCache: TtlCache<PlacesResponse>;
  readonly legCache: TtlCache<CachedLeg>;

  constructor(private readonly http: ProviderHttp, private readonly config: AppConfig) {
    this.placesCache = new TtlCache<PlacesResponse>(config.cacheTtlMs);
    this.legCache = new TtlCache<CachedLeg>(config.cacheTtlMs);
  }

  /** POST /api/refine/plan/normalize */
  async readCurrentPlan(currentPlan: Record<string, unknown>, deadline: Deadline): Promise<Plan> {
    const operation = "POST /api/refine/plan/normalize";
    const data = await this.http.request({
      operation,
      method: "POST",
      url: `${this.config.planwithinBackendUrl}/api/refine/plan/normalize`,
      body: { currentPlan },
      deadline,
    });
    return parseShape(PlanSchema, operation, data);
  }

  /** POST /api/refine/user-input/normalize */
  async normalizeUserInput(userInput: Record<string, unknown>, deadline: Deadline): Promise<NormalizedUserInput> {
    const operation = "POST /api/refine/user-input/normalize";
    const data = await this.http.request({
      operation,
      method: "POST",
      url: `${this.config.planwithinBackendUrl}/api/refine/user-input/normalize`,
      body: { userInput },
      deadline,
    });
    return parseShape(NormalizedUserInputSchema, operation, data);
  }

  /** GET /api/discovery/places/{refinementId}; the answer is cached per refinement so repeat reads make no provider call. */
  async getPlaces(refinementId: string, deadline: Deadline): Promise<PlacesResponse> {
    const cached = this.placesCache.get(refinementId);
    if (cached) return cached;
    const operation = "GET /api/discovery/places/{refinementId}";
    const data = await this.http.request({
      operation,
      method: "GET",
      url: `${this.config.placeDiscoveryAgentUrl}/api/discovery/places/${encodeURIComponent(refinementId)}`,
      deadline,
    });
    const places = parseShape(PlacesResponseSchema, operation, data);
    this.placesCache.set(refinementId, places);
    return places;
  }

  /** GET /api/intent/diffs/{refinementId} */
  async getDiff(refinementId: string, deadline: Deadline): Promise<Diff> {
    const operation = "GET /api/intent/diffs/{refinementId}";
    const data = await this.http.request({
      operation,
      method: "GET",
      url: `${this.config.intentAgentUrl}/api/intent/diffs/${encodeURIComponent(refinementId)}`,
      deadline,
    });
    return parseShape(DiffSchema, operation, data);
  }

  /** POST /api/refine/plan/regenerate */
  async regenerate(userInput: NormalizedUserInput, placesByPreference: PlacesResponse["placesByPreference"], deadline: Deadline): Promise<RegenerateResponse> {
    const operation = "POST /api/refine/plan/regenerate";
    const data = await this.http.request({
      operation,
      method: "POST",
      url: `${this.config.planwithinBackendUrl}/api/refine/plan/regenerate`,
      body: { userInput, placesByPreference },
      deadline,
    });
    return parseShape(RegenerateResponseSchema, operation, data);
  }

  /** POST /api/refine/plan/feasibility */
  async checkFeasibility(plan: Plan, userInput: NormalizedUserInput, deadline: Deadline): Promise<FeasibilityResponse> {
    const operation = "POST /api/refine/plan/feasibility";
    const data = await this.http.request({
      operation,
      method: "POST",
      url: `${this.config.planwithinBackendUrl}/api/refine/plan/feasibility`,
      body: { plan, userInput },
      deadline,
    });
    return parseShape(FeasibilityResponseSchema, operation, data);
  }

  /** POST /api/refine/plan/return-leg */
  async addReturnLeg(plan: Plan, deadline: Deadline): Promise<ReturnLegResponse> {
    const operation = "POST /api/refine/plan/return-leg";
    const data = await this.http.request({
      operation,
      method: "POST",
      url: `${this.config.planwithinBackendUrl}/api/refine/plan/return-leg`,
      body: { plan, returnToHub: true },
      deadline,
    });
    return parseShape(ReturnLegResponseSchema, operation, data);
  }

  /** POST /api/refine/plan/legs/recompute */
  async recomputeLegs(plan: Plan, affectedSteps: number[], deadline: Deadline): Promise<RecomputeResponse> {
    const operation = "POST /api/refine/plan/legs/recompute";
    const data = await this.http.request({
      operation,
      method: "POST",
      url: `${this.config.planwithinBackendUrl}/api/refine/plan/legs/recompute`,
      body: { plan, affectedSteps },
      deadline,
    });
    return parseShape(RecomputeResponseSchema, operation, data);
  }

  /** POST /events/PlanRegenerated on the refinement orchestrator. */
  async publishPlanRegenerated(event: PlanRegeneratedEvent): Promise<void> {
    await this.http.request({
      operation: "POST /events/PlanRegenerated",
      method: "POST",
      url: `${this.config.refinementOrchestratorUrl}/events/PlanRegenerated`,
      body: event,
    });
  }

  /** POST /events/PlanRepairChecked on the refinement orchestrator. */
  async publishPlanRepairChecked(event: PlanRepairCheckedEvent): Promise<void> {
    await this.http.request({
      operation: "POST /events/PlanRepairChecked",
      method: "POST",
      url: `${this.config.refinementOrchestratorUrl}/events/PlanRepairChecked`,
      body: event,
    });
  }
}
