import { z } from "zod";

/** The only place categories the agent may emit. */
export const CATEGORIES = ["Eating", "Shopping", "Peace", "Games", "Reading", "Sightseeing"] as const;
export type Category = (typeof CATEGORIES)[number];
export const CategorySchema = z.enum(CATEGORIES);

/** Normalised user input as returned by POST /api/refine/user-input/normalize. */
export const NormalizedUserInputSchema = z.object({
  budget: z.number(),
  location: z.record(z.unknown()),
  totalTime: z.number().int(),
  bufferTime: z.number().int().optional(),
  preferences: z.array(z.unknown()),
  returnToHub: z.boolean().optional(),
});
export type NormalizedUserInput = z.infer<typeof NormalizedUserInputSchema>;

/** Normalised plan as returned by POST /api/refine/plan/normalize. */
export const NormalizedPlanSchema = z.object({
  steps: z.array(z.unknown()),
  address: z.string().optional(),
  planType: z.enum(["generated", "repaired", "regenerated", "fallback"]).optional(),
  totalCost: z.string().optional(),
  totalTimeUsed: z.string().optional(),
});
export type NormalizedPlan = z.infer<typeof NormalizedPlanSchema>;

/** Payload of the RefinementRequested event. */
export const RefinementRequestedSchema = z.object({
  refinementId: z.string().trim().min(1),
  requestText: z.string(),
  clarificationAnswer: z.string().optional(),
  userInput: z.record(z.unknown()),
  currentPlan: z.record(z.unknown()),
  placesByPreference: z.record(z.unknown()).optional(),
});
export type RefinementRequested = z.infer<typeof RefinementRequestedSchema>;

/** Output of the interpret_request step. */
export const InterpretOutputSchema = z
  .object({
    status: z.enum(["clear", "ambiguous", "conflicting"]),
    confidence: z.number().min(0).max(1),
    addInterests: z.array(z.string().min(1).max(80)).max(10),
    removeInterests: z.array(z.string().min(1).max(80)).max(10),
    totalTime: z.number().int().positive().nullable(),
    budget: z.number().nonnegative().nullable(),
    returnToHub: z.boolean().nullable(),
    problems: z.array(z.string().max(300)).max(10),
  })
  .strict();
export type InterpretOutput = z.infer<typeof InterpretOutputSchema>;

/** Output of the map_interest_to_category step. */
export const MapOutputSchema = z
  .object({
    mappings: z
      .array(
        z
          .object({
            interest: z.string().min(1).max(80),
            category: CategorySchema.nullable(),
            searchTag: z.string().max(60).nullable(),
          })
          .strict(),
      )
      .max(20),
  })
  .strict();
export type MapOutput = z.infer<typeof MapOutputSchema>;

/** Output of the build_userinput_diff step (wording of the combined question only; the diff itself is computed). */
export const BuildDiffOutputSchema = z
  .object({
    clarifyingQuestion: z.string().max(600),
    suggestedOptions: z.array(z.string().min(1).max(160)).max(6),
  })
  .strict();
export type BuildDiffOutput = z.infer<typeof BuildDiffOutputSchema>;

export interface AffectedStep {
  stepIndex: number;
  preference: string;
  change: "remove" | "add";
}

/** The stored and served UserInputDiff. */
export interface UserInputDiff {
  refinementId: string;
  affectedSteps: AffectedStep[];
  budget: number;
  clarifyingQuestion: string;
  confidence: number;
  needsClarification: boolean;
  preferencesAdded: string[];
  preferencesRemoved: string[];
  returnToHub: boolean;
  searchTags: Record<string, string>;
  suggestedOptions: string[];
  totalTime: number;
}

/** Payload of the UserInputDiffReady event. */
export interface UserInputDiffReady {
  refinementId: string;
  userInput: Record<string, unknown>;
  currentPlan: Record<string, unknown>;
  lat: number;
  lng: number;
  needsClarification: boolean;
  preferencesAdded: string[];
  preferencesRemoved: string[];
  searchTags: Record<string, string>;
  placesByPreference?: Record<string, unknown>;
}
