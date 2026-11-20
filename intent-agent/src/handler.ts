import { createHash } from "node:crypto";
import type { Config } from "./config";
import { BackendError, type BackendClient } from "./backendClient";
import { currentPreferences } from "./diffLogic";
import type { EventPublisher } from "./events";
import type { IntentGraph } from "./graph";
import { logger } from "./logger";
import type { DiffRepository } from "./repository";
import type {
  NormalizedPlan,
  NormalizedUserInput,
  RefinementRequested,
  UserInputDiff,
  UserInputDiffReady,
} from "./schemas";

export type HandlerOutcome =
  | { status: "processed"; diff: UserInputDiff }
  | { status: "duplicate" }
  | { status: "failed"; reason: "backend_rejected" | "backend_unavailable" | "run_failed" };

export interface HandlerDeps {
  config: Config;
  repo: DiffRepository;
  backend: BackendClient;
  graph: IntentGraph;
  publisher: EventPublisher;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Reads lat/lng from a location object (normalised location first, then the raw user input). */
function coordinates(location: Record<string, unknown>, raw: Record<string, unknown>): { lat: number; lng: number } {
  const rawLocation = record(raw.location);
  const lat = num(location.lat) ?? num(location.latitude) ?? num(rawLocation.lat) ?? num(raw.lat) ?? 0;
  const lng = num(location.lng) ?? num(location.longitude) ?? num(rawLocation.lng) ?? num(raw.lng) ?? 0;
  return { lat, lng };
}

function unchangedDiff(
  refinementId: string,
  current: { totalTime: number; budget: number; returnToHub: boolean },
): UserInputDiff {
  return {
    refinementId,
    affectedSteps: [],
    budget: current.budget,
    clarifyingQuestion: "",
    confidence: 0,
    needsClarification: false,
    preferencesAdded: [],
    preferencesRemoved: [],
    returnToHub: current.returnToHub,
    searchTags: {},
    suggestedOptions: [],
    totalTime: current.totalTime,
  };
}

function rawCurrent(userInput: Record<string, unknown>): { totalTime: number; budget: number; returnToHub: boolean } {
  const budget = record(userInput.budget);
  return {
    totalTime: Math.round(num(userInput.totalTime) ?? 0),
    budget: num(userInput.budget) ?? num(budget.amount) ?? 0,
    returnToHub: userInput.returnToHub === true,
  };
}

export function clarificationKey(answer: string | undefined): string {
  return answer ? createHash("sha256").update(answer).digest("hex") : "";
}

/** Runs the refinement graph once per (refinementId, clarification answer) and publishes UserInputDiffReady. */
export function createRefinementHandler(deps: HandlerDeps) {
  const inFlight = new Set<string>();

  async function publish(event: RefinementRequested, diff: UserInputDiff, lat: number, lng: number): Promise<void> {
    const payload: UserInputDiffReady = {
      refinementId: event.refinementId,
      userInput: event.userInput,
      currentPlan: event.currentPlan,
      lat,
      lng,
      needsClarification: diff.needsClarification,
      preferencesAdded: diff.preferencesAdded,
      preferencesRemoved: diff.preferencesRemoved,
      searchTags: diff.searchTags,
    };
    if (event.placesByPreference !== undefined) payload.placesByPreference = event.placesByPreference;
    await deps.publisher.publishDiffReady(payload);
    await deps.repo.markPublished(event.refinementId);
  }

  async function finishWithoutChanges(
    event: RefinementRequested,
    key: string,
    current: { totalTime: number; budget: number; returnToHub: boolean },
    coords: { lat: number; lng: number },
    reason: "backend_rejected" | "backend_unavailable" | "run_failed",
  ): Promise<HandlerOutcome> {
    const diff = unchangedDiff(event.refinementId, current);
    await deps.repo.save(diff, key);
    logger.error("refinement_failed_plan_unchanged", { refinementId: event.refinementId, reason });
    try {
      await publish(event, diff, coords.lat, coords.lng);
    } catch {
      logger.error("event_publish_failed_final", { refinementId: event.refinementId });
    }
    return { status: "failed", reason };
  }

  return async function handle(event: RefinementRequested): Promise<HandlerOutcome> {
    const key = clarificationKey(event.clarificationAnswer);
    const flightKey = `${event.refinementId}|${key}`;
    if (inFlight.has(flightKey)) return { status: "duplicate" };
    inFlight.add(flightKey);
    try {
      const existing = await deps.repo.get(event.refinementId);
      if (existing && existing.clarificationKey === key && existing.eventPublished) return { status: "duplicate" };

      let input: NormalizedUserInput;
      let plan: NormalizedPlan;
      try {
        [input, plan] = await Promise.all([
          deps.backend.normalizeUserInput(event.userInput),
          deps.backend.normalizePlan(event.currentPlan),
        ]);
      } catch (err) {
        const reason = err instanceof BackendError && err.kind === "invalid" ? "backend_rejected" : "backend_unavailable";
        return await finishWithoutChanges(
          event,
          key,
          rawCurrent(event.userInput),
          coordinates({}, event.userInput),
          reason,
        );
      }

      const coords = coordinates(input.location, event.userInput);
      const current = { totalTime: input.totalTime, budget: input.budget, returnToHub: input.returnToHub ?? false };
      let diff: UserInputDiff | null = null;
      try {
        const result = await deps.graph.invoke(
          {
            refinement: event,
            normalizedInput: input,
            normalizedPlan: plan,
            interpretation: null,
            mappings: [],
            problems: [],
            diff: null,
          },
          { recursionLimit: deps.config.MAX_AGENT_STEPS + 2 },
        );
        diff = result.diff;
      } catch {
        diff = null;
      }
      if (!diff) return await finishWithoutChanges(event, key, current, coords, "run_failed");

      await deps.repo.save(diff, key);
      logger.info("diff_stored", {
        refinementId: event.refinementId,
        needsClarification: diff.needsClarification,
        preferenceCount: currentPreferences(input).length,
      });
      try {
        await publish(event, diff, coords.lat, coords.lng);
      } catch {
        logger.error("event_publish_failed_final", { refinementId: event.refinementId });
      }
      return { status: "processed", diff };
    } finally {
      inFlight.delete(flightKey);
    }
  };
}

export type RefinementHandler = ReturnType<typeof createRefinementHandler>;
