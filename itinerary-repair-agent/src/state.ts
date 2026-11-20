import { Annotation } from "@langchain/langgraph";
import type { Deadline } from "./deadline";
import type { AffectedSummary } from "./plan";
import type { Diff, NormalizedUserInput, PlacesResponse, Plan, Step } from "./types";

/** Context loaded for one PlacesReady event before the graph runs. */
export interface EventContext {
  refinementId: string;
  userInput: Record<string, unknown>;
  diff: Diff;
  places: PlacesResponse;
  /** Current plan as read through the normalize operation. */
  plan: Plan;
  normalized: NormalizedUserInput;
}

export interface FallbackInput {
  refinementId: string;
  userInput: Record<string, unknown>;
}

/** Plan being built by the repair path. */
export interface RepairWorking {
  plan: Plan;
  steps: Step[];
  changedActivities: number[];
  noPlaces: string[];
  addedNames: string[];
}

export type Outcome =
  | { kind: "regenerated"; plan: Plan; message?: string }
  | { kind: "repaired"; plan: Plan; feasible: boolean; message?: string; addedNames: string[] }
  | { kind: "kept"; path: "repair" | "regenerate"; plan: Plan; message: string }
  | { kind: "fallback"; plan: Plan; message: string }
  | { kind: "fallback_failed"; message: string };

export type Route = "repair" | "regenerate";

export const GraphState = Annotation.Root({
  mode: Annotation<"event" | "fallback">(),
  deadline: Annotation<Deadline>(),
  ctx: Annotation<EventContext | undefined>(),
  fallbackInput: Annotation<FallbackInput | undefined>(),
  summary: Annotation<AffectedSummary | undefined>(),
  route: Annotation<Route | undefined>(),
  working: Annotation<RepairWorking | undefined>(),
  outcome: Annotation<Outcome | undefined>(),
});

export type GraphStateType = typeof GraphState.State;
export type GraphUpdate = typeof GraphState.Update;
