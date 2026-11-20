/**
 * In-process refine tools. Each function is a plain call that takes injectable
 * dependencies (the strict service functions) and a RefineContext. The pure
 * ones (normalizeUserInput, normalizePlan, checkFeasibility) make no external call.
 * Nothing here logs request contents, plans, places or coordinates.
 */
import {
  ExternalCallError,
  RefineError,
  legCacheKey,
  placeCacheKey,
  type Attempt,
  type LatLng,
  type PlaceRecord,
  type RefineContext,
  type RouteLeg
} from "./refineContext";

export const KNOWN_PREFERENCES = ["eating", "shopping", "peace", "games", "reading", "sightseeing"] as const;
export type Preference = (typeof KNOWN_PREFERENCES)[number];

export const PLAN_TYPES = ["generated", "repaired", "regenerated", "fallback"] as const;
export type PlanType = (typeof PLAN_TYPES)[number];

/** Time reserved around each activity by the plan generator. */
export const ACTIVITY_OVERHEAD_MINUTES = 30;
const DEFAULT_BUFFER_MINUTES = 30;
const DEFAULT_PREFERENCE: Preference = "peace";

export interface NormalizedUserInput {
  budget: number;
  location: LatLng;
  totalTime: number;
  bufferTime: number;
  preferences: Preference[];
  returnToHub: boolean;
}

export interface PlanStep {
  action: string;
  description: string;
  location: string;
  time: number;
  cost: number;
  preference?: string;
  placeName?: string;
  toPlaceName?: string;
  toHub?: boolean;
  lat?: number;
  lng?: number;
  [key: string]: unknown;
}

export interface NormalizedPlan {
  steps: PlanStep[];
  address: string;
  planType: PlanType;
  totalCost: string;
  totalTimeUsed: string;
  origin?: LatLng;
}

export interface Plan {
  steps: PlanStep[];
  totalTimeUsed: number;
  totalCost: number;
  origin?: LatLng;
  [key: string]: unknown;
}

export interface Feasibility {
  timeOk: boolean;
  budgetOk: boolean;
  returnLegOk: boolean;
  feasible: boolean;
}

export interface Hub {
  name: string;
  type: string;
  lat: number;
  lng: number;
}

export interface GenerateInput {
  lat: number;
  lng: number;
  totalTime: number;
  bufferTime: number;
  budget: { type: "ANY" | "LIMIT"; amount?: number };
  preferences: string[];
  returnToHub: boolean;
}

export interface GenerateResult {
  status: string;
  bestPlan?: Plan;
  error?: string;
}

export type PlacesByPreference = Record<string, PlaceRecord[]>;

export interface FullPlanDeps {
  getNearbyTransportHubs(args: { lat: number; lng: number }): Promise<Hub[]>;
  getTravelTimeAndDistance(args: { from: LatLng; to: LatLng }): Promise<RouteLeg>;
  placesByPreference: PlacesByPreference;
}

export interface RefineDeps {
  discoverPlacesStrict(args: {
    userLocation: LatLng;
    preference: string;
    tag?: string;
    timeoutMs?: number;
    signal?: AbortSignal;
  }): Promise<PlaceRecord[]>;
  getTravelTimeAndDistanceStrict(args: {
    from: LatLng;
    to: LatLng;
    timeoutMs?: number;
    signal?: AbortSignal;
  }): Promise<RouteLeg>;
  getNearbyTransportHubsStrict(args: {
    lat: number;
    lng: number;
    timeoutMs?: number;
    signal?: AbortSignal;
  }): Promise<Hub[]>;
  generateFullPlan(userInput: GenerateInput, deps: FullPlanDeps): Promise<{ result: GenerateResult }>;
}

/** The real services, loaded on first use so the pure tools import nothing heavy. */
export function createDefaultDeps(): RefineDeps {
  const placeDiscovery = require("../services/placeDiscovery") as Pick<RefineDeps, "discoverPlacesStrict">;
  const routing = require("../services/routingService") as Pick<RefineDeps, "getTravelTimeAndDistanceStrict">;
  const hubs = require("../services/transportHubService") as Pick<RefineDeps, "getNearbyTransportHubsStrict">;
  const planRoutes = require("../routes/planRoutes") as Pick<RefineDeps, "generateFullPlan">;
  return {
    discoverPlacesStrict: placeDiscovery.discoverPlacesStrict,
    getTravelTimeAndDistanceStrict: routing.getTravelTimeAndDistanceStrict,
    getNearbyTransportHubsStrict: hubs.getNearbyTransportHubsStrict,
    generateFullPlan: planRoutes.generateFullPlan
  };
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function badRequest(message: string): RefineError {
  return new RefineError(400, message);
}

function isKnownPreference(value: string): value is Preference {
  return (KNOWN_PREFERENCES as readonly string[]).includes(value);
}

function readLatLng(source: JsonRecord): LatLng | undefined {
  const lat = toFiniteNumber(source.lat);
  const lng = toFiniteNumber(source.lng);
  return lat !== undefined && lng !== undefined ? { lat, lng } : undefined;
}

function readBudget(value: unknown): number {
  if (value === undefined || value === null) return 0;

  if (isRecord(value)) {
    const amount = toFiniteNumber(value.amount);
    if (value.amount !== undefined && value.amount !== null && amount === undefined) {
      throw badRequest("The budget amount must be a number.");
    }
    if (amount !== undefined && amount < 0) throw badRequest("The budget must not be negative.");
    const type = typeof value.type === "string" ? value.type.trim().toUpperCase() : "";
    if (type === "" || type === "ANY") return 0;
    if (amount === undefined) throw badRequest("The budget amount must be a number.");
    return amount;
  }

  const budget = toFiniteNumber(value);
  if (budget === undefined) throw badRequest("The budget must be a number.");
  if (budget < 0) throw badRequest("The budget must not be negative.");
  return budget;
}

function readPreferences(raw: JsonRecord): Preference[] {
  let listed: unknown[] = [];
  if (Array.isArray(raw.preferences)) listed = raw.preferences;
  else if (raw.preference !== undefined && raw.preference !== null) listed = [raw.preference];

  const result: Preference[] = [];
  for (const item of listed) {
    const name = typeof item === "string" ? item.trim().toLowerCase() : "";
    if (!isKnownPreference(name)) {
      throw badRequest(`Each preference must be one of: ${KNOWN_PREFERENCES.join(", ")}.`);
    }
    if (!result.includes(name)) result.push(name);
  }
  return result.length > 0 ? result : [DEFAULT_PREFERENCE];
}

/** Maps the loose generate-style body or the typed shape to the typed user input. */
export function normalizeUserInput(input: unknown): NormalizedUserInput {
  if (!isRecord(input)) throw badRequest("The user input must be an object.");
  const raw = isRecord(input.userInput) ? input.userInput : input;

  const location = readLatLng(isRecord(raw.location) ? raw.location : raw);
  if (!location || Math.abs(location.lat) > 90 || Math.abs(location.lng) > 180) {
    throw badRequest("A numeric location (lat, lng) is required.");
  }

  const totalTime = toFiniteNumber(raw.totalTime);
  if (totalTime === undefined || totalTime <= 0) {
    throw badRequest("totalTime must be a positive number of minutes.");
  }

  let bufferTime = DEFAULT_BUFFER_MINUTES;
  if (raw.bufferTime !== undefined && raw.bufferTime !== null) {
    const parsedBuffer = toFiniteNumber(raw.bufferTime);
    if (parsedBuffer === undefined || parsedBuffer < 0) {
      throw badRequest("bufferTime must be a non-negative number of minutes.");
    }
    bufferTime = Math.round(parsedBuffer);
  }

  return {
    budget: readBudget(raw.budget),
    location,
    totalTime: Math.round(totalTime),
    bufferTime,
    preferences: readPreferences(raw),
    returnToHub: raw.returnToHub === true || raw.returnToHub === "true"
  };
}

/** Finds the object holding a steps array in a raw server plan or a plan-page plan. */
function extractPlanRecord(input: unknown): JsonRecord {
  if (!isRecord(input)) throw badRequest("The plan must be an object.");

  let current: JsonRecord = input;
  for (let depth = 0; depth < 4; depth += 1) {
    if (Array.isArray(current.steps)) return current;
    const next = [current.currentPlan, current.bestPlan, current.plan, current.activePlan].find(isRecord);
    if (!next) break;
    current = next;
  }
  throw badRequest("The plan needs a steps array.");
}

type StepKind = "TRAVEL" | "ACTIVITY" | "RETURN" | "OTHER";

function preferenceFromDescription(description: string): Preference | undefined {
  const match = /^\s*([A-Za-z]+)\s*:/.exec(description);
  const name = match?.[1]?.toLowerCase() ?? "";
  return isKnownPreference(name) ? name : undefined;
}

function classifyStep(action: string, description: string): StepKind {
  const upper = action.trim().toUpperCase();
  if (upper === "TRAVEL" || upper === "TRANSPORT") return "TRAVEL";
  if (upper === "RETURN" || upper === "END") return "RETURN";
  if (upper === "ACTIVITY") return "ACTIVITY";
  if (preferenceFromDescription(description) !== undefined) return "ACTIVITY";
  if (/^\s*head towards/i.test(description)) return "TRAVEL";
  return "OTHER";
}

function kindOf(step: PlanStep): StepKind {
  return classifyStep(step.action, step.description);
}

function normalizeStep(raw: JsonRecord): PlanStep {
  const rawAction = typeof raw.action === "string" ? raw.action : "";
  const description = typeof raw.description === "string" ? raw.description : "";
  const kind = classifyStep(rawAction, description);

  const step: PlanStep = {
    ...raw,
    action: kind === "OTHER" ? rawAction.trim().toUpperCase() || "UNKNOWN" : kind,
    description,
    location: typeof raw.location === "string" ? raw.location : "",
    time: toFiniteNumber(raw.time) ?? 0,
    cost: toFiniteNumber(raw.cost) ?? 0
  };

  const coords = readLatLng(raw);
  if (coords) {
    step.lat = coords.lat;
    step.lng = coords.lng;
  } else {
    delete step.lat;
    delete step.lng;
  }

  if (kind === "ACTIVITY") {
    const listed = typeof raw.preference === "string" ? raw.preference.trim().toLowerCase() : "";
    const preference = isKnownPreference(listed) ? listed : preferenceFromDescription(description);
    if (preference) step.preference = preference;
    else delete step.preference;

    if (typeof raw.placeName !== "string" && /^\s*[A-Za-z]+\s*:/.test(description)) {
      step.placeName = description.slice(description.indexOf(":") + 1).trim();
    }
  }
  return step;
}

/** Minimal coercion for reading steps: the steps themselves are never rewritten. */
function coerceSteps(rawSteps: unknown[]): PlanStep[] {
  return rawSteps.map((raw): PlanStep => {
    if (!isRecord(raw)) throw badRequest("Every plan step must be an object.");
    return {
      ...raw,
      action: typeof raw.action === "string" ? raw.action : "",
      description: typeof raw.description === "string" ? raw.description : "",
      location: typeof raw.location === "string" ? raw.location : "",
      time: toFiniteNumber(raw.time) ?? 0,
      cost: toFiniteNumber(raw.cost) ?? 0
    };
  });
}

function parseSteps(record: JsonRecord): PlanStep[] {
  const rawSteps: unknown = record.steps;
  if (!Array.isArray(rawSteps)) throw badRequest("The plan needs a steps array.");
  return rawSteps.map((raw: unknown) => {
    if (!isRecord(raw)) throw badRequest("Every plan step must be an object.");
    return normalizeStep(raw);
  });
}

function computeTotals(steps: PlanStep[]): { totalTimeUsed: number; totalCost: number } {
  let time = 0;
  let cost = 0;
  let activities = 0;
  for (const step of steps) {
    time += toFiniteNumber(step.time) ?? 0;
    cost += toFiniteNumber(step.cost) ?? 0;
    if (kindOf(step) === "ACTIVITY") activities += 1;
  }
  return { totalTimeUsed: time + ACTIVITY_OVERHEAD_MINUTES * activities, totalCost: Math.ceil(cost) };
}

/** Gives every ACTIVITY step a structured preference and returns the plan with string totals. */
export function normalizePlan(input: unknown): NormalizedPlan {
  const record = extractPlanRecord(input);
  const steps = parseSteps(record);
  if (!steps.some((step) => step.action === "ACTIVITY")) {
    throw badRequest("The plan needs at least one activity step.");
  }

  const totals = computeTotals(steps);
  const listedType = typeof record.planType === "string" ? record.planType.toLowerCase() : "";
  const planType = PLAN_TYPES.find((type) => type === listedType) ?? "generated";
  const origin = isRecord(record.origin) ? readLatLng(record.origin) : undefined;

  const normalized: NormalizedPlan = {
    steps,
    address: typeof record.address === "string" ? record.address : (steps[0]?.location ?? ""),
    planType,
    totalCost: String(toFiniteNumber(record.totalCost) ?? totals.totalCost),
    totalTimeUsed: String(toFiniteNumber(record.totalTimeUsed) ?? totals.totalTimeUsed)
  };
  if (origin) normalized.origin = origin;
  return normalized;
}

/** Fixed-code check of time, budget and return leg. A plan exactly at a limit is feasible. */
export function checkFeasibility(input: { plan: unknown; userInput: unknown }): Feasibility {
  const steps = parseSteps(extractPlanRecord(input.plan));
  const userInput = normalizeUserInput(input.userInput);
  const totals = computeTotals(steps);
  const rawCost = steps.reduce((sum, step) => sum + step.cost, 0);

  const timeOk = totals.totalTimeUsed <= userInput.totalTime - userInput.bufferTime;
  const budgetOk = userInput.budget === 0 || rawCost <= userInput.budget;
  const last = steps[steps.length - 1];
  const returnLegOk = !userInput.returnToHub || (last !== undefined && kindOf(last) === "RETURN" && last.toHub === true);

  return { timeOk, budgetOk, returnLegOk, feasible: timeOk && budgetOk && returnLegOk };
}

/** One routing leg through the leg cache and the retry-once runtime. */
function fetchLeg(deps: RefineDeps, ctx: RefineContext, from: LatLng, to: LatLng): Promise<RouteLeg> {
  return ctx.cached(ctx.caches.legs, legCacheKey(from, to), () =>
    ctx.call("routing", (attempt: Attempt) =>
      deps.getTravelTimeAndDistanceStrict({ from, to, timeoutMs: attempt.timeoutMs, signal: attempt.signal })
    )
  );
}

function readPlacesByPreference(value: unknown): PlacesByPreference {
  if (!isRecord(value)) throw badRequest("placesByPreference must be an object.");
  const result: PlacesByPreference = {};
  for (const [preference, places] of Object.entries(value)) {
    if (!Array.isArray(places)) throw badRequest("placesByPreference must map each preference to a list.");
    result[preference] = places.filter(isRecord).map((place) => place as PlaceRecord);
  }
  return result;
}

function toGenerateInput(userInput: NormalizedUserInput): GenerateInput {
  return {
    lat: userInput.location.lat,
    lng: userInput.location.lng,
    totalTime: userInput.totalTime,
    bufferTime: userInput.bufferTime,
    budget: userInput.budget > 0 ? { type: "LIMIT", amount: userInput.budget } : { type: "ANY" },
    preferences: userInput.preferences,
    returnToHub: userInput.returnToHub
  };
}

function asRefineError(error: unknown): RefineError {
  return error instanceof RefineError ? error : new ExternalCallError(error);
}

/**
 * Full regeneration through the extracted generate logic with the supplied places (no place search).
 * generatePlan swallows routing errors, so every failed leg is recorded here; after it returns, a
 * recorded failure becomes a 502 and a FAILED result without a recorded failure becomes a 422.
 */
export async function regeneratePlan(
  input: { userInput: unknown; placesByPreference: unknown },
  deps: RefineDeps,
  ctx: RefineContext
): Promise<{ plan: Plan; planType: "regenerated" }> {
  const userInput = normalizeUserInput(input.userInput);
  const placesByPreference = readPlacesByPreference(input.placesByPreference);
  const failures: unknown[] = [];

  const outcome = await deps.generateFullPlan(toGenerateInput(userInput), {
    placesByPreference,
    getNearbyTransportHubs: ({ lat, lng }) =>
      ctx.call("hubs", (attempt: Attempt) =>
        deps.getNearbyTransportHubsStrict({ lat, lng, timeoutMs: attempt.timeoutMs, signal: attempt.signal })
      ),
    getTravelTimeAndDistance: async ({ from, to }) => {
      const recorded = failures[0];
      if (recorded !== undefined) throw recorded;
      try {
        return await fetchLeg(deps, ctx, from, to);
      } catch (error) {
        failures.push(error);
        throw error;
      }
    }
  });

  const failure = failures[0];
  if (failure !== undefined) throw asRefineError(failure);

  const plan = outcome.result.bestPlan;
  if (outcome.result.status !== "SUCCESS" || !plan) {
    throw new RefineError(422, outcome.result.error ?? "No feasible plan could be built for these constraints.");
  }
  return { plan, planType: "regenerated" };
}

function distanceKm(a: LatLng, b: LatLng): number {
  const toRad = (degrees: number): number => (degrees * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

function readOrigin(record: JsonRecord): LatLng | undefined {
  return isRecord(record.origin) ? readLatLng(record.origin) : undefined;
}

function stepCoords(step: PlanStep): LatLng | undefined {
  return readLatLng(step);
}

/**
 * Adds the return leg to the nearest hub. With returnToHub false the plan is returned unchanged
 * and no external call is made.
 */
export async function addReturnLeg(
  input: { plan: unknown; returnToHub: unknown },
  deps: RefineDeps,
  ctx: RefineContext
): Promise<{ plan: Plan; hubName?: string }> {
  if (typeof input.returnToHub !== "boolean") throw badRequest("returnToHub must be true or false.");
  const record = extractPlanRecord(input.plan);
  const rawSteps = record.steps as unknown[];
  const steps = coerceSteps(rawSteps);
  const unchanged = { ...record, steps: rawSteps } as Plan;
  if (!input.returnToHub) return { plan: unchanged };

  const origin = readOrigin(record);
  if (!origin) throw badRequest("The plan needs an origin (lat, lng) to find a hub.");

  const hubs = await ctx.call("hubs", (attempt: Attempt) =>
    deps.getNearbyTransportHubsStrict({
      lat: origin.lat,
      lng: origin.lng,
      timeoutMs: attempt.timeoutMs,
      signal: attempt.signal
    })
  );
  const candidates = hubs.filter((hub) => Number.isFinite(hub.lat) && Number.isFinite(hub.lng));
  const nearest = candidates.reduce<Hub | undefined>(
    (best, hub) => (best === undefined || distanceKm(origin, hub) < distanceKm(origin, best) ? hub : best),
    undefined
  );
  if (!nearest) return { plan: unchanged };

  const lastActivity = nearestActivity(steps, steps.length - 1, -1);
  const from = (lastActivity ? stepCoords(lastActivity) : undefined) ?? origin;
  const hubPoint: LatLng = { lat: nearest.lat, lng: nearest.lng };
  const leg = await fetchLeg(deps, ctx, from, hubPoint);

  const returnStep: PlanStep = {
    action: "RETURN",
    description: `Complete your journey and travel to ${nearest.name}`,
    location: nearest.name,
    time: leg.travelTimeMinutes,
    cost: leg.travelCost,
    toHub: true,
    lat: hubPoint.lat,
    lng: hubPoint.lng
  };
  const lastStep = steps[steps.length - 1];
  const kept = lastStep !== undefined && kindOf(lastStep) === "RETURN" ? rawSteps.slice(0, -1) : rawSteps.slice();
  const updated: unknown[] = [...kept, returnStep];
  return { plan: { ...record, steps: updated, ...computeTotals(coerceSteps(updated)) } as Plan, hubName: nearest.name };
}

/** Searches only the listed preferences, in parallel, answering from the place cache when possible. */
export async function searchPlaces(
  input: { location: LatLng; preferences: Preference[]; searchTags: Record<string, string | undefined> },
  deps: RefineDeps,
  ctx: RefineContext
): Promise<PlacesByPreference> {
  const entries = await Promise.all(
    input.preferences.map(async (preference): Promise<[string, PlaceRecord[]]> => {
      const tag = input.searchTags[preference];
      const places = await ctx.cached(ctx.caches.places, placeCacheKey(preference, tag, input.location), () =>
        ctx.call("places", (attempt: Attempt) =>
          deps.discoverPlacesStrict({
            userLocation: input.location,
            preference,
            tag,
            timeoutMs: attempt.timeoutMs,
            signal: attempt.signal
          })
        )
      );
      return [preference, places];
    })
  );
  return Object.fromEntries(entries);
}

function readAffectedIndexes(value: unknown, stepCount: number): number[] {
  if (!Array.isArray(value)) throw badRequest("affectedSteps must be a list of step positions.");
  return value.map((item: unknown) => {
    const position = toFiniteNumber(isRecord(item) ? item.index : item);
    if (position === undefined || !Number.isInteger(position) || position < 0 || position >= stepCount) {
      throw badRequest("affectedSteps must hold positions of existing steps.");
    }
    return position;
  });
}

interface LegTarget {
  stepIndex: number;
  from: LatLng;
  to: LatLng;
}

function nearestActivity(steps: PlanStep[], start: number, direction: 1 | -1): PlanStep | undefined {
  for (let i = start; i >= 0 && i < steps.length; i += direction) {
    const step = steps[i];
    if (step !== undefined && kindOf(step) === "ACTIVITY") return step;
  }
  return undefined;
}

function resolveLegTarget(steps: PlanStep[], stepIndex: number, origin: LatLng | undefined): LegTarget | undefined {
  const step = steps[stepIndex];
  if (step === undefined) return undefined;

  const before = nearestActivity(steps, stepIndex - 1, -1);
  const from = before ? stepCoords(before) : origin;

  let to: LatLng | undefined;
  if (kindOf(step) === "TRAVEL") {
    const next = nearestActivity(steps, stepIndex + 1, 1);
    to = next ? stepCoords(next) : undefined;
  } else {
    to = step.toHub === true ? stepCoords(step) : origin;
  }
  return from && to ? { stepIndex, from, to } : undefined;
}

/**
 * Recomputes only the TRAVEL steps before and after each affected step (and the RETURN step when it
 * neighbours one), in parallel. Every other step is left untouched; steps without coordinates keep
 * their time and cost.
 */
export async function recomputeLegs(
  input: { plan: unknown; affectedSteps: unknown },
  deps: RefineDeps,
  ctx: RefineContext
): Promise<{ plan: Plan; routingCalls: number }> {
  const record = extractPlanRecord(input.plan);
  const rawSteps = record.steps as unknown[];
  const steps = coerceSteps(rawSteps);
  const affected = readAffectedIndexes(input.affectedSteps, steps.length);
  const origin = readOrigin(record);

  const neighbours = new Set<number>();
  for (const index of affected) {
    for (const candidate of [index - 1, index + 1]) {
      const step = steps[candidate];
      if (step !== undefined && (kindOf(step) === "TRAVEL" || kindOf(step) === "RETURN")) neighbours.add(candidate);
    }
  }

  const targets: LegTarget[] = [];
  for (const stepIndex of [...neighbours].sort((a, b) => a - b)) {
    const target = resolveLegTarget(steps, stepIndex, origin);
    if (target) targets.push(target);
  }

  const callsBefore = ctx.counters.routing;
  const legs = await Promise.all(targets.map((target) => fetchLeg(deps, ctx, target.from, target.to)));
  const routingCalls = ctx.counters.routing - callsBefore;

  const updated = rawSteps.map((raw, index): unknown => {
    const position = targets.findIndex((target) => target.stepIndex === index);
    const leg = legs[position];
    const current = steps[index];
    if (position < 0 || leg === undefined || current === undefined || !isRecord(raw)) return raw;

    const changed: JsonRecord = { ...raw, time: leg.travelTimeMinutes, cost: leg.travelCost };
    if (kindOf(current) === "TRAVEL") {
      const next = nearestActivity(steps, index + 1, 1);
      const placeName = typeof next?.placeName === "string" ? next.placeName : undefined;
      if (placeName) {
        changed.description = `Head towards ${placeName}`;
        changed.toPlaceName = placeName;
        if (next && next.location) changed.location = next.location;
      }
    }
    return changed;
  });

  const nextSteps = coerceSteps(updated);
  const totals = computeTotals(nextSteps);
  return { plan: { ...record, steps: nextSteps, ...totals }, routingCalls };
}

export interface SearchQuery {
  location: LatLng;
  preferences: Preference[];
  searchTags: Record<string, string>;
}

function parseJson(raw: string, message: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw badRequest(message);
  }
}

function readQueryList(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap((item: unknown) => readQueryList(item));
  if (typeof value !== "string") return [];
  const trimmed = value.trim();
  if (trimmed.startsWith("[")) {
    const parsed = parseJson(trimmed, "preferencesAdded must be a comma-separated list or a JSON array.");
    if (!Array.isArray(parsed)) throw badRequest("preferencesAdded must be a comma-separated list or a JSON array.");
    return parsed.map((item: unknown) => (typeof item === "string" ? item : ""));
  }
  return trimmed.split(",");
}

/** Parses the query string of GET /places/search (lists and tags arrive as strings in Express 5). */
export function parseSearchQuery(query: Record<string, unknown>): SearchQuery {
  const lat = toFiniteNumber(query.lat);
  const lng = toFiniteNumber(query.lng);
  if (lat === undefined || lng === undefined || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw badRequest("lat and lng are required numbers.");
  }

  const preferences: Preference[] = [];
  for (const item of readQueryList(query.preferencesAdded)) {
    const name = item.trim().toLowerCase();
    if (!isKnownPreference(name)) {
      throw badRequest(`Each preference must be one of: ${KNOWN_PREFERENCES.join(", ")}.`);
    }
    if (!preferences.includes(name)) preferences.push(name);
  }
  if (preferences.length === 0) throw badRequest("preferencesAdded needs at least one preference.");

  const searchTags: Record<string, string> = {};
  if (typeof query.searchTags === "string" && query.searchTags.trim() !== "") {
    const parsed = parseJson(query.searchTags, "searchTags must be a JSON object of preference to tag.");
    if (!isRecord(parsed)) throw badRequest("searchTags must be a JSON object of preference to tag.");
    for (const [preference, tag] of Object.entries(parsed)) {
      if (typeof tag !== "string") throw badRequest("Each search tag must be text.");
      searchTags[preference.trim().toLowerCase()] = tag;
    }
  }
  return { location: { lat, lng }, preferences, searchTags };
}
