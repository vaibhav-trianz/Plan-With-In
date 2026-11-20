import type { DependencyUrls } from './config';
import type { Deadline } from './deadline';
import { DependencyFailure, type ServiceCaller } from './http';
import {
  DiffResponseSchema,
  FallbackResponseSchema,
  NormalizedPlanSchema,
  PlacesResponseSchema,
  type DiffResponse,
  type FallbackResponse,
  type JsonObject,
  type NormalizedPlan,
  type PlacesResponse,
  type RefinementRequestedPayload,
} from './types';

/** Typed clients for every operation the orchestrator consumes. */
export class RefinementClients {
  constructor(
    private readonly caller: ServiceCaller,
    private readonly urls: DependencyUrls,
  ) {}

  /** POST /events/RefinementRequested on intent-agent. */
  async publishRefinementRequested(payload: RefinementRequestedPayload, deadline: Deadline): Promise<void> {
    await this.caller.call(
      {
        step: 'publish_refinement_requested',
        refinementId: payload.refinementId,
        method: 'POST',
        url: `${this.urls.intentAgent}/events/RefinementRequested`,
        body: payload,
      },
      deadline,
    );
  }

  /** POST /api/refine/plan/normalize on planwithin-backend. A 400 surfaces as DependencyFailure('bad_request'). */
  async normalizePlan(refinementId: string, currentPlan: JsonObject, deadline: Deadline): Promise<NormalizedPlan> {
    const response = await this.caller.call(
      {
        step: 'check_plan',
        refinementId,
        method: 'POST',
        url: `${this.urls.planwithinBackend}/api/refine/plan/normalize`,
        body: { currentPlan },
      },
      deadline,
    );
    return this.parse('check_plan', NormalizedPlanSchema.safeParse(response.body));
  }

  /** GET /api/intent/diffs/{refinementId} on intent-agent. */
  async getDiff(refinementId: string, deadline: Deadline): Promise<DiffResponse> {
    const response = await this.caller.call(
      {
        step: 'read_diff',
        refinementId,
        method: 'GET',
        url: `${this.urls.intentAgent}/api/intent/diffs/${encodeURIComponent(refinementId)}`,
      },
      deadline,
    );
    return this.parse('read_diff', DiffResponseSchema.safeParse(response.body));
  }

  /** GET /api/discovery/places/{refinementId} on place-discovery-agent. A 404 is reported as a failed search. */
  async getPlaces(refinementId: string, deadline: Deadline): Promise<PlacesResponse> {
    try {
      const response = await this.caller.call(
        {
          step: 'read_places',
          refinementId,
          method: 'GET',
          url: `${this.urls.placeDiscoveryAgent}/api/discovery/places/${encodeURIComponent(refinementId)}`,
        },
        deadline,
      );
      return this.parse('read_places', PlacesResponseSchema.safeParse(response.body));
    } catch (error) {
      if (error instanceof DependencyFailure && error.kind === 'not_found') {
        return { placesByPreference: {}, searchFailed: true };
      }
      throw error;
    }
  }

  /** POST /api/repair/fallback on itinerary-repair-agent. A 422 surfaces as DependencyFailure('unprocessable'). */
  async fallback(refinementId: string, userInput: JsonObject, deadline: Deadline): Promise<FallbackResponse> {
    const response = await this.caller.call(
      {
        step: 'fallback',
        refinementId,
        method: 'POST',
        url: `${this.urls.itineraryRepairAgent}/api/repair/fallback`,
        body: { refinementId, userInput },
      },
      deadline,
    );
    return this.parse('fallback', FallbackResponseSchema.safeParse(response.body));
  }

  private parse<T>(
    step: string,
    result: { success: true; data: T } | { success: false },
  ): T {
    if (!result.success) throw new DependencyFailure('invalid_response', step);
    return result.data;
  }
}
