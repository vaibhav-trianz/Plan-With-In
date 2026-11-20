import { adviseFallback, loadPrompt } from "./advisor";
import type { RemovableStep } from "./advisor";
import { isKeepPlanError } from "./errors";
import { checkPlan, recomputeLegsCached } from "./legs";
import { describeFailure, joinMessages, noPlacesMessage } from "./messages";
import { activityIndices, dropActivities, isTravel, stepPlaceName } from "./plan";
import type { Deadline } from "./deadline";
import type { Runtime } from "./runtime";
import type { FallbackInput, Outcome } from "./state";

/**
 * Finds the closest feasible plan. The advisor ranks the steps to drop; fixed code drops them one at a time in that
 * order, recomputes the neighbouring legs and re-checks until the plan is feasible. If none is, the original plan is
 * tried under the new limits.
 */
export async function runFallback(rt: Runtime, input: FallbackInput, deadline: Deadline): Promise<Outcome> {
  const record = rt.store.get(input.refinementId);
  if (!record) {
    return { kind: "fallback_failed", message: "No stored refinement was found for this request, so no fallback plan can be built." };
  }
  try {
    const normalized = await rt.clients.normalizeUserInput(input.userInput, deadline);
    const base = record.repairedPlan ?? record.currentPlan;
    const activities = activityIndices(base.steps);
    const removable: RemovableStep[] = activities.map((index) => {
      const step = base.steps[index];
      const leadIn = index > 0 && isTravel(base.steps[index - 1]) ? base.steps[index - 1].time ?? 0 : 0;
      const name = stepPlaceName(step);
      return {
        id: `s${index}`,
        kind: record.addedNames.includes(name.toLowerCase()) ? "new" : "original",
        name,
        time: (step.time ?? 0) + leadIn,
        cost: step.cost ?? 0,
      };
    });
    const prompt = loadPrompt(rt.config.promptsDir, "fallback_advisor.md");
    const advice = await adviseFallback(rt.model, prompt, removable, record.noPlacesFound, rt.config.llmTimeoutMs);

    const dropped = new Set<number>();
    const maxDrops = Math.max(0, activities.length - 1);
    for (const id of advice.ranking.slice(0, maxDrops)) {
      dropped.add(Number(id.slice(1)));
      const reduced = dropActivities(base.steps, dropped);
      const recomputed = await recomputeLegsCached(rt.clients, { ...base, steps: reduced.steps }, reduced.legIndices, deadline);
      const check = await checkPlan(rt.clients, recomputed, normalized, deadline);
      if (check.feasible) {
        return {
          kind: "fallback",
          plan: { ...check.plan, planType: "fallback" },
          message: joinMessages(advice.message ?? `I removed ${dropped.size} step(s) so the plan fits your new limits.`, noPlacesMessage(record.noPlacesFound)) ?? "",
        };
      }
    }

    const original = await checkPlan(rt.clients, record.currentPlan, normalized, deadline);
    if (original.feasible) {
      return {
        kind: "fallback",
        plan: { ...original.plan, planType: "fallback" },
        message: joinMessages("I kept your original plan, which fits your new limits.", noPlacesMessage(record.noPlacesFound)) ?? "",
      };
    }
    return { kind: "fallback_failed", message: "No feasible plan was found, not even the original plan under the new limits." };
  } catch (err) {
    if (!isKeepPlanError(err)) throw err;
    rt.logger.warn("fallback_failed", { refinementId: input.refinementId, reason: err.name });
    return { kind: "fallback_failed", message: `No feasible plan could be built because ${describeFailure(err)}.` };
  }
}
