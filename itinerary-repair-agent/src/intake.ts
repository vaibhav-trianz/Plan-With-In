import type { CompiledGraph } from "./graph";
import { isKeepPlanError } from "./errors";
import { describeFailure } from "./messages";
import type { Runtime } from "./runtime";
import type { EventContext, Outcome } from "./state";
import { PlanSchema } from "./types";
import type { Plan, PlacesReadyEvent } from "./types";

export type EventResult =
  | { status: "ignored"; reason: "needs_clarification" }
  | { status: "published"; event: "PlanRegenerated" | "PlanRepairChecked"; outcome: Outcome };

function planFromRaw(raw: Record<string, unknown>): Plan {
  const parsed = PlanSchema.safeParse(raw);
  return parsed.success ? parsed.data : { steps: [] };
}

/** Handles PlacesReady events: loads the context concurrently, runs the graph and publishes the result. */
export class EventProcessor {
  private readonly pending = new Set<Promise<unknown>>();

  constructor(private readonly rt: Runtime, private readonly graph: CompiledGraph) {}

  /** Starts handling in the background so the publisher gets its acknowledgement at once. */
  submit(event: PlacesReadyEvent): void {
    const run = this.handle(event).catch((err: unknown) => {
      this.rt.logger.error("event_processing_failed", { refinementId: event.refinementId, reason: err instanceof Error ? err.name : "unknown" });
    });
    this.pending.add(run);
    void run.finally(() => this.pending.delete(run));
  }

  /** Resolves when every submitted event has been processed. */
  async settled(): Promise<void> {
    await Promise.all([...this.pending]);
  }

  async handle(event: PlacesReadyEvent): Promise<EventResult> {
    const { rt } = this;
    const deadline = rt.newDeadline();
    const kept = (plan: Plan, message: string): Outcome => ({ kind: "kept", path: "repair", plan, message });

    let ctx: EventContext;
    try {
      const [diff, places, plan, normalized] = await Promise.all([
        rt.clients.getDiff(event.refinementId, deadline),
        rt.clients.getPlaces(event.refinementId, deadline),
        rt.clients.readCurrentPlan(event.currentPlan, deadline),
        rt.clients.normalizeUserInput(event.userInput, deadline),
      ]);
      ctx = { refinementId: event.refinementId, userInput: event.userInput, diff, places, plan, normalized };
    } catch (err) {
      if (!isKeepPlanError(err)) throw err;
      rt.logger.warn("context_load_failed", { refinementId: event.refinementId, reason: err.name });
      return this.publish(event.refinementId, kept(planFromRaw(event.currentPlan), `Your current plan was kept because ${describeFailure(err)}.`));
    }

    if (ctx.diff.needsClarification) {
      rt.logger.info("refinement_needs_clarification", { refinementId: ctx.refinementId });
      return { status: "ignored", reason: "needs_clarification" };
    }

    rt.store.save({ refinementId: ctx.refinementId, currentPlan: ctx.plan, addedNames: [], noPlacesFound: ctx.places.noPlacesFound ?? [] });

    if (event.searchFailed || ctx.places.searchFailed) {
      return this.publish(ctx.refinementId, kept(ctx.plan, "The place search failed, so your current plan was kept. Please try again."));
    }

    const result = await this.graph.invoke({ mode: "event", deadline, ctx });
    if (!result.outcome) throw new Error("graph finished without an outcome");
    if (result.outcome.kind === "repaired") {
      rt.store.save({
        refinementId: ctx.refinementId,
        currentPlan: ctx.plan,
        repairedPlan: result.outcome.plan,
        addedNames: result.outcome.addedNames,
        noPlacesFound: ctx.places.noPlacesFound ?? [],
      });
    }
    return this.publish(ctx.refinementId, result.outcome);
  }

  private async publish(refinementId: string, outcome: Outcome): Promise<EventResult> {
    const { clients, logger } = this.rt;
    try {
      if (outcome.kind === "regenerated") {
        await clients.publishPlanRegenerated({ refinementId, plan: outcome.plan, planType: "regenerated", message: outcome.message });
        return { status: "published", event: "PlanRegenerated", outcome };
      }
      if (outcome.kind === "kept" && outcome.path === "regenerate") {
        await clients.publishPlanRegenerated({ refinementId, plan: outcome.plan, planType: outcome.plan.planType ?? "generated", message: outcome.message });
        return { status: "published", event: "PlanRegenerated", outcome };
      }
      if (outcome.kind === "repaired") {
        await clients.publishPlanRepairChecked({ refinementId, plan: outcome.plan, planType: "repaired", feasible: outcome.feasible, message: outcome.message });
        return { status: "published", event: "PlanRepairChecked", outcome };
      }
      if (outcome.kind === "kept") {
        await clients.publishPlanRepairChecked({ refinementId, plan: outcome.plan, planType: outcome.plan.planType ?? "generated", feasible: true, message: outcome.message });
        return { status: "published", event: "PlanRepairChecked", outcome };
      }
    } catch (err) {
      logger.error("event_publish_failed", { refinementId, reason: err instanceof Error ? err.name : "unknown" });
      throw err;
    }
    throw new Error(`outcome ${outcome.kind} is not publishable as a refinement event`);
  }
}
