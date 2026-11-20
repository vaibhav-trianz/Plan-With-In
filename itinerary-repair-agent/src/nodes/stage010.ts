import { isKeepPlanError } from "../errors";
import { recomputeLegsCached } from "../legs";
import { describeFailure } from "../messages";
import { neighbouringLegs } from "../plan";
import type { Runtime } from "../runtime";
import type { GraphStateType, GraphUpdate } from "../state";
import { requireContext } from "./common";

export const STAGE_010 = "stage_010_recompute_travel_for_neighbouring_legs";

/** Recomputes only the legs next to changed steps; a routing failure keeps the current plan unchanged. */
export function makeStage010(rt: Runtime) {
  return async (state: GraphStateType): Promise<GraphUpdate> => {
    const ctx = requireContext(state);
    const working = state.working;
    if (!working) throw new Error("repair state is missing before stage 010");
    const candidate = { ...working.plan, steps: working.steps };
    const legs = neighbouringLegs(working.steps, working.changedActivities);
    if (legs.length === 0) return { working: { ...working, plan: candidate } };
    try {
      const plan = await recomputeLegsCached(rt.clients, candidate, legs, state.deadline);
      return { working: { ...working, plan, steps: plan.steps } };
    } catch (err) {
      if (!isKeepPlanError(err)) throw err;
      rt.logger.warn("leg_recompute_failed", { refinementId: ctx.refinementId, reason: err.name });
      return {
        outcome: {
          kind: "kept",
          path: "repair",
          plan: ctx.plan,
          message: `Your current plan was kept because ${describeFailure(err)} while updating travel times.`,
        },
      };
    }
  };
}
