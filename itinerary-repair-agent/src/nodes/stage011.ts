import { isKeepPlanError } from "../errors";
import { checkPlan } from "../legs";
import { describeFailure, joinMessages, noPlacesMessage } from "../messages";
import type { Runtime } from "../runtime";
import type { GraphStateType, GraphUpdate } from "../state";
import { requireContext } from "./common";

export const STAGE_011 = "stage_011_re_check_time_budget_and_return_leg";

/** Adds the return leg when return-to-hub is on, then takes the feasibility verdict from the check operation. */
export function makeStage011(rt: Runtime) {
  return async (state: GraphStateType): Promise<GraphUpdate> => {
    if (state.outcome) return {};
    const ctx = requireContext(state);
    const working = state.working;
    if (!working) throw new Error("repair state is missing before stage 011");
    try {
      const check = await checkPlan(rt.clients, working.plan, ctx.normalized, state.deadline);
      const limits = check.feasible
        ? undefined
        : `The repaired plan does not fit your limits (${[!check.timeOk && "time", !check.budgetOk && "budget", !check.returnLegOk && "return trip"].filter(Boolean).join(", ")}).`;
      return {
        outcome: {
          kind: "repaired",
          plan: { ...check.plan, planType: "repaired" },
          feasible: check.feasible,
          message: joinMessages(noPlacesMessage([...working.noPlaces, ...(ctx.places.noPlacesFound ?? [])]), limits),
          addedNames: working.addedNames,
        },
      };
    } catch (err) {
      if (!isKeepPlanError(err)) throw err;
      rt.logger.warn("recheck_failed", { refinementId: ctx.refinementId, reason: err.name });
      return {
        outcome: {
          kind: "kept",
          path: "repair",
          plan: ctx.plan,
          message: `Your current plan was kept because ${describeFailure(err)} while checking time, budget and the return trip.`,
        },
      };
    }
  };
}
