import { replaceAffected } from "../plan";
import type { GraphStateType, GraphUpdate } from "../state";
import { requireContext } from "./common";

export const STAGE_009 = "stage_009_replace_affected_activity_steps";

/** Replaces only the affected activity steps with unused candidate places; new interests fill new slots. */
export async function stage009(state: GraphStateType): Promise<GraphUpdate> {
  const ctx = requireContext(state);
  const working = state.working;
  const summary = state.summary;
  if (!working || !summary) throw new Error("repair state is missing before stage 009");
  const result = replaceAffected(working.steps, summary, ctx.normalized.preferences, ctx.places.placesByPreference);
  return {
    working: {
      ...working,
      steps: result.steps,
      changedActivities: result.changedActivities,
      noPlaces: result.noPlaces,
      addedNames: result.addedNames,
    },
  };
}
