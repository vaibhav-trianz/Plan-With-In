import { z } from 'zod';

export const PLAN_TYPES = ['generated', 'repaired', 'regenerated', 'fallback'] as const;
export const REFINE_STATUSES = ['applied', 'needs_clarification', 'kept_unchanged', 'fallback'] as const;

export const PlanTypeSchema = z.enum(PLAN_TYPES);
export const RefineStatusSchema = z.enum(REFINE_STATUSES);

export type PlanType = z.infer<typeof PlanTypeSchema>;
export type RefineStatus = z.infer<typeof RefineStatusSchema>;

export const JsonObjectSchema = z.record(z.string(), z.unknown());
export type JsonObject = z.infer<typeof JsonObjectSchema>;

/** Body of POST /api/plans/refine. */
export const RefineRequestSchema = z.object({
  userInput: JsonObjectSchema,
  currentPlan: JsonObjectSchema,
  requestText: z.string().min(1),
  placesByPreference: JsonObjectSchema.optional(),
  clarificationAnswer: z.string().optional(),
});
export type RefineRequest = z.infer<typeof RefineRequestSchema>;

/** Body of the RefinementRequested event published to the intent agent. */
export interface RefinementRequestedPayload {
  refinementId: string;
  userInput: JsonObject;
  currentPlan: JsonObject;
  requestText: string;
  placesByPreference?: JsonObject;
  clarificationAnswer?: string;
}

/** Response body of POST /api/plans/refine. */
export interface RefineResult {
  status: RefineStatus;
  plan?: JsonObject;
  planType?: PlanType;
  message?: string;
  userInput?: JsonObject;
  suggestedOptions?: unknown[];
  clarifyingQuestion?: string;
  placesByPreference?: JsonObject;
}

/* ---------------------------------------------------------------- events */

export const UserInputDiffReadySchema = z.object({
  refinementId: z.string().min(1),
  needsClarification: z.boolean(),
  userInput: JsonObjectSchema.optional(),
  currentPlan: JsonObjectSchema.optional(),
  placesByPreference: JsonObjectSchema.optional(),
  preferencesAdded: z.array(z.unknown()).optional(),
  preferencesRemoved: z.array(z.unknown()).optional(),
  searchTags: JsonObjectSchema.optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
});
export type UserInputDiffReady = z.infer<typeof UserInputDiffReadySchema>;

export const PlacesReadySchema = z.object({
  refinementId: z.string().min(1),
  searchFailed: z.boolean(),
  userInput: JsonObjectSchema.optional(),
  currentPlan: JsonObjectSchema.optional(),
});
export type PlacesReady = z.infer<typeof PlacesReadySchema>;

export const PlanRegeneratedSchema = z.object({
  refinementId: z.string().min(1),
  plan: JsonObjectSchema,
  planType: PlanTypeSchema.optional(),
  message: z.string().optional(),
});
export type PlanRegenerated = z.infer<typeof PlanRegeneratedSchema>;

export const PlanRepairCheckedSchema = z.object({
  refinementId: z.string().min(1),
  feasible: z.boolean(),
  plan: JsonObjectSchema.optional(),
  planType: PlanTypeSchema.optional(),
  message: z.string().optional(),
});
export type PlanRepairChecked = z.infer<typeof PlanRepairCheckedSchema>;

export const EVENT_SCHEMAS = {
  UserInputDiffReady: UserInputDiffReadySchema,
  PlacesReady: PlacesReadySchema,
  PlanRegenerated: PlanRegeneratedSchema,
  PlanRepairChecked: PlanRepairCheckedSchema,
} as const;

export type EventName = keyof typeof EVENT_SCHEMAS;
export const EVENT_NAMES = Object.keys(EVENT_SCHEMAS) as EventName[];

export interface EventPayloadMap {
  UserInputDiffReady: UserInputDiffReady;
  PlacesReady: PlacesReady;
  PlanRegenerated: PlanRegenerated;
  PlanRepairChecked: PlanRepairChecked;
}

/** One delivered event, tagged with its name. */
export type BusEvent = {
  [K in EventName]: { name: K; payload: EventPayloadMap[K] };
}[EventName];

/* ------------------------------------------------- consumed operations */

export const NormalizedPlanSchema = z.object({
  steps: z.array(z.unknown()),
  address: z.string().optional(),
  totalCost: z.union([z.string(), z.number()]).optional(),
  totalTimeUsed: z.union([z.string(), z.number()]).optional(),
  planType: PlanTypeSchema.optional(),
});
export type NormalizedPlan = z.infer<typeof NormalizedPlanSchema>;

export const DiffResponseSchema = z.object({
  needsClarification: z.boolean(),
  clarifyingQuestion: z.string().optional(),
  suggestedOptions: z.array(z.unknown()).optional(),
});
export type DiffResponse = z.infer<typeof DiffResponseSchema>;

export const PlacesResponseSchema = z.object({
  placesByPreference: JsonObjectSchema,
  searchFailed: z.boolean(),
  noPlacesFound: z.array(z.unknown()).optional(),
});
export type PlacesResponse = z.infer<typeof PlacesResponseSchema>;

export const FallbackResponseSchema = z.object({
  plan: JsonObjectSchema,
  planType: PlanTypeSchema,
  message: z.string().optional(),
});
export type FallbackResponse = z.infer<typeof FallbackResponseSchema>;
