import { isKeepPlanError } from "../errors";
import { describeFailure, joinMessages, noPlacesMessage } from "../messages";
import type { Runtime } from "../runtime";
import type { GraphStateType, GraphUpdate } from "../state";
import { requireContext } from "./common";

export const STAGE_007 = "stage_007_fully_regenerate_the_plan";

/** Regenerates the whole plan from the normalized user input and the places per preference. */
export function makeStage007(rt: Runtime) {
  return async (state: GraphStateType): Promise<GraphUpdate> => {
    const ctx = requireContext(state);
    try {
      const result = await rt.clients.regenerate(ctx.normalized, ctx.places.placesByPreference, state.deadline);
      return {
        outcome: {
          kind: "regenerated",
          plan: { ...result.plan, planType: "regenerated" },
          message: joinMessages("Your plan was fully regenerated.", noPlacesMessage(ctx.places.noPlacesFound ?? [])),
        },
      };
    } catch (err) {
      if (!isKeepPlanError(err)) throw err;
      rt.logger.warn("regeneration_failed", { refinementId: ctx.refinementId, reason: err.name });
      return {
        outcome: {
          kind: "kept",
          path: "regenerate",
          plan: ctx.plan,
          message: `Your current plan was kept because ${describeFailure(err)}.`,
        },
      };
    }
  };
}
