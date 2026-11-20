import type { ProviderClients } from "./clients";
import type { Deadline } from "./deadline";
import { groupSegments, legKey, withTotals } from "./plan";
import type { NormalizedUserInput, Plan, Step } from "./types";

/**
 * Recomputes the given legs. Legs already in the leg cache are filled from it and not sent; the remaining legs are
 * grouped into independent segments that are recomputed concurrently.
 */
export async function recomputeLegsCached(clients: ProviderClients, plan: Plan, legIndices: number[], deadline: Deadline): Promise<Plan> {
  const steps: Step[] = [...plan.steps];
  const toSend: number[] = [];
  const keys = new Map<number, string>();

  for (const idx of legIndices) {
    const key = legKey(plan.steps, idx, plan.address);
    const cached = clients.legCache.get(key);
    if (cached) {
      steps[idx] = { ...steps[idx], time: cached.time ?? steps[idx].time, cost: cached.cost ?? steps[idx].cost };
    } else {
      toSend.push(idx);
      keys.set(idx, key);
    }
  }
  if (toSend.length === 0) return withTotals({ ...plan, steps });

  const outgoing: Plan = { ...plan, steps };
  const segments = groupSegments(toSend);
  const responses = await Promise.all(segments.map((segment) => clients.recomputeLegs(outgoing, segment, deadline)));

  responses.forEach((response, i) => {
    for (const idx of segments[i]) {
      const recomputed = response.plan.steps[idx];
      if (!recomputed) continue;
      steps[idx] = { ...steps[idx], time: recomputed.time ?? steps[idx].time, cost: recomputed.cost ?? steps[idx].cost };
      const key = keys.get(idx);
      if (key) clients.legCache.set(key, { time: recomputed.time, cost: recomputed.cost });
    }
  });
  return withTotals({ ...plan, steps });
}

export interface PlanCheck {
  plan: Plan;
  feasible: boolean;
  timeOk: boolean;
  budgetOk: boolean;
  returnLegOk: boolean;
}

/**
 * Adds the return leg when return-to-hub is on, then asks the feasibility check for the verdict.
 * The return leg is considered only when return-to-hub is true.
 */
export async function checkPlan(clients: ProviderClients, plan: Plan, userInput: NormalizedUserInput, deadline: Deadline): Promise<PlanCheck> {
  const returnToHub = userInput.returnToHub === true;
  let working = plan;
  if (returnToHub) {
    const withLeg = await clients.addReturnLeg(working, deadline);
    working = withLeg.hubName ? { ...withLeg.plan, hubName: withLeg.hubName } : withLeg.plan;
  }
  const verdict = await clients.checkFeasibility(working, userInput, deadline);
  const feasible = returnToHub
    ? verdict.feasible && verdict.timeOk && verdict.budgetOk && verdict.returnLegOk
    : verdict.timeOk && verdict.budgetOk;
  return { plan: working, feasible, timeOk: verdict.timeOk, budgetOk: verdict.budgetOk, returnLegOk: returnToHub ? verdict.returnLegOk : true };
}
