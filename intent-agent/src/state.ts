import { Annotation } from "@langchain/langgraph";
import type { InterestMapping } from "./diffLogic";
import type {
  InterpretOutput,
  NormalizedPlan,
  NormalizedUserInput,
  RefinementRequested,
  UserInputDiff,
} from "./schemas";

/** State carried through the interpret -> map -> diff graph. */
export const GraphState = Annotation.Root({
  refinement: Annotation<RefinementRequested>(),
  normalizedInput: Annotation<NormalizedUserInput>(),
  normalizedPlan: Annotation<NormalizedPlan>(),
  interpretation: Annotation<InterpretOutput | null>(),
  mappings: Annotation<InterestMapping[]>(),
  problems: Annotation<string[]>(),
  diff: Annotation<UserInputDiff | null>(),
});

export type GraphStateType = typeof GraphState.State;
export type GraphUpdate = typeof GraphState.Update;
