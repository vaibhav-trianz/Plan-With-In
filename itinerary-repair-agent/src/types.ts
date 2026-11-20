import { z } from "zod";

export const PlanTypeSchema = z.enum(["generated", "repaired", "regenerated", "fallback"]);
export type PlanType = z.infer<typeof PlanTypeSchema>;

const NumOrString = z.union([z.number(), z.string()]);

/** One itinerary step as the planwithin-backend produces it (TRAVEL, ACTIVITY or RETURN). */
export const StepSchema = z
  .object({
    action: z.string().optional(),
    description: z.string().optional(),
    location: z.string().optional(),
    time: z.number().optional(),
    cost: z.number().optional(),
    preference: z.string().optional(),
    category: z.string().optional(),
    mode: z.string().optional(),
    lat: NumOrString.optional(),
    lng: NumOrString.optional(),
  })
  .passthrough();
export type Step = z.infer<typeof StepSchema>;

export const PlanSchema = z
  .object({
    steps: z.array(StepSchema),
    totalCost: NumOrString.optional(),
    totalTimeUsed: NumOrString.optional(),
    address: z.string().optional(),
    planType: PlanTypeSchema.optional(),
    hubName: z.string().optional(),
  })
  .passthrough();
export type Plan = z.infer<typeof PlanSchema>;

export const PlaceSchema = z
  .object({
    name: z.string(),
    lat: NumOrString.optional(),
    lng: NumOrString.optional(),
    fullAddress: z.string().optional(),
    address: z.string().optional(),
    category: z.string().optional(),
    rating: z.number().optional(),
    averageTime: z.number().optional(),
    averageSpend: z.number().optional(),
  })
  .passthrough();
export type Place = z.infer<typeof PlaceSchema>;

export const NormalizedUserInputSchema = z
  .object({
    preferences: z.array(z.string()),
    totalTime: z.number(),
    budget: z.union([z.number(), z.string(), z.record(z.unknown())]),
    location: z.record(z.unknown()),
    returnToHub: z.boolean().optional(),
    bufferTime: z.number().optional(),
  })
  .passthrough();
export type NormalizedUserInput = z.infer<typeof NormalizedUserInputSchema>;

export const DiffSchema = z
  .object({
    needsClarification: z.boolean(),
    affectedSteps: z.array(z.unknown()).optional(),
    preferencesAdded: z.array(z.string()).optional(),
    preferencesRemoved: z.array(z.string()).optional(),
    totalTime: z.number().optional(),
    budget: z.union([z.number(), z.string()]).optional(),
    returnToHub: z.boolean().optional(),
  })
  .passthrough();
export type Diff = z.infer<typeof DiffSchema>;

export const PlacesResponseSchema = z
  .object({
    placesByPreference: z.record(z.array(PlaceSchema)),
    searchFailed: z.boolean(),
    noPlacesFound: z.array(z.string()).optional(),
  })
  .passthrough();
export type PlacesResponse = z.infer<typeof PlacesResponseSchema>;

export const RegenerateResponseSchema = z.object({ plan: PlanSchema, planType: PlanTypeSchema }).passthrough();
export type RegenerateResponse = z.infer<typeof RegenerateResponseSchema>;

export const FeasibilityResponseSchema = z
  .object({ feasible: z.boolean(), timeOk: z.boolean(), budgetOk: z.boolean(), returnLegOk: z.boolean() })
  .passthrough();
export type FeasibilityResponse = z.infer<typeof FeasibilityResponseSchema>;

export const ReturnLegResponseSchema = z.object({ plan: PlanSchema, hubName: z.string().optional() }).passthrough();
export type ReturnLegResponse = z.infer<typeof ReturnLegResponseSchema>;

export const RecomputeResponseSchema = z.object({ plan: PlanSchema, routingCalls: z.number().optional() }).passthrough();
export type RecomputeResponse = z.infer<typeof RecomputeResponseSchema>;

/** Body of POST /events/PlacesReady. */
export const PlacesReadyEventSchema = z.object({
  refinementId: z.string().min(1),
  searchFailed: z.boolean(),
  userInput: z.record(z.unknown()),
  currentPlan: z.record(z.unknown()),
});
export type PlacesReadyEvent = z.infer<typeof PlacesReadyEventSchema>;

/** Body of POST /api/repair/fallback. */
export const FallbackRequestSchema = z.object({
  refinementId: z.string().min(1),
  userInput: z.record(z.unknown()),
});
export type FallbackRequest = z.infer<typeof FallbackRequestSchema>;

export interface PlanRegeneratedEvent {
  refinementId: string;
  plan: Plan;
  planType: PlanType;
  message?: string;
}

export interface PlanRepairCheckedEvent {
  refinementId: string;
  plan: Plan;
  planType: PlanType;
  feasible: boolean;
  message?: string;
}
