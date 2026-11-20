import type { GraphStateType, GraphUpdate } from "../state";
import { requireContext } from "./common";

export const STAGE_008 = "stage_008_keep_unaffected_plan_steps";

/** Starts the repair from a copy of the current plan; every step stays as it is until stage 009 replaces affected ones. */
export async function stage008(state: GraphStateType): Promise<GraphUpdate> {
  const ctx = requireContext(state);
  return {
    working: { plan: ctx.plan, steps: [...ctx.plan.steps], changedActivities: [], noPlaces: [], addedNames: [] },
  };
}
