import { runFallback } from "../fallback";
import type { Runtime } from "../runtime";
import type { GraphStateType, GraphUpdate } from "../state";

export const STAGE_012 = "stage_012_fall_back_to_closest_feasible_plan";

/** Fallback node: the advisor model ranks the steps to drop and fixed code validates every proposal. */
export function makeStage012(rt: Runtime) {
  return async (state: GraphStateType): Promise<GraphUpdate> => {
    if (!state.fallbackInput) throw new Error("fallback input is missing from the graph state");
    return { outcome: await runFallback(rt, state.fallbackInput, state.deadline) };
  };
}
