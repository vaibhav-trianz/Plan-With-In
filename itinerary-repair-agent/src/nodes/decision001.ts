import { computeAffected, exceedsHalf } from "../plan";
import type { GraphStateType, GraphUpdate, Route } from "../state";
import { requireContext } from "./common";

export const DECISION_001 = "decision_001_more_than_half_of_plan_affected";

/** Fixed-code threshold check: strictly more than half of the activity steps affected means regeneration. */
export async function decision001(state: GraphStateType): Promise<GraphUpdate> {
  const ctx = requireContext(state);
  const summary = computeAffected(ctx.plan, ctx.diff);
  const route: Route = exceedsHalf(summary) ? "regenerate" : "repair";
  return { summary, route };
}

/** Conditional edge: half or fewer goes to repair (yes), more than half to regeneration (no). */
export function routeAfterDecision001(state: GraphStateType): Route {
  return state.route ?? "repair";
}
