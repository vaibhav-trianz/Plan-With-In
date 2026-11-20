import type { Diff, Place, Plan, Step } from "./types";

export const DEFAULT_MODE = "driving-car";

export const isActivity = (step: Step): boolean => (step.action ?? "").toUpperCase() === "ACTIVITY";
export const isTravel = (step: Step): boolean => (step.action ?? "").toUpperCase() === "TRAVEL";
export const isReturn = (step: Step): boolean => (step.action ?? "").toUpperCase() === "RETURN";
export const isLeg = (step: Step): boolean => isTravel(step) || isReturn(step);

/** The interest a step serves: an explicit field, else the "PREFERENCE: place" prefix of the description. */
export function stepPreference(step: Step): string | undefined {
  const explicit = step.preference ?? step.category;
  if (explicit && explicit.trim() !== "") return explicit.trim().toLowerCase();
  const description = step.description ?? "";
  const colon = description.indexOf(":");
  return colon > 0 ? description.slice(0, colon).trim().toLowerCase() : undefined;
}

export function stepPlaceName(step: Step): string {
  const description = step.description ?? "";
  const colon = description.indexOf(":");
  return (colon > 0 ? description.slice(colon + 1) : description).trim();
}

export function activityIndices(steps: Step[]): number[] {
  const out: number[] = [];
  steps.forEach((s, i) => {
    if (isActivity(s)) out.push(i);
  });
  return out;
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

export interface Coord {
  lat: number;
  lng: number;
}

function coordOf(lat: unknown, lng: unknown): Coord | undefined {
  const a = toNumber(lat);
  const b = toNumber(lng);
  return a !== undefined && b !== undefined ? { lat: a, lng: b } : undefined;
}

function distanceKm(a: Coord, b: Coord): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type PlacesMap = Record<string, Place[]>;

function placesForPreference(places: PlacesMap, preference: string): Place[] {
  const wanted = preference.toLowerCase();
  for (const [key, list] of Object.entries(places)) {
    if (key.toLowerCase() === wanted) return list;
  }
  return [];
}

function stepCoord(step: Step, places: PlacesMap): Coord | undefined {
  const direct = coordOf(step.lat, step.lng);
  if (direct) return direct;
  const name = stepPlaceName(step).toLowerCase();
  for (const list of Object.values(places)) {
    const hit = list.find((p) => p.name.toLowerCase() === name);
    if (hit) return coordOf(hit.lat, hit.lng);
  }
  return undefined;
}

export interface AffectedSummary {
  /** Indices of the activity steps whose interest was removed or that the diff lists as affected. */
  replaceIndices: number[];
  /** Interests the user added; each one is a new slot. */
  addedPreferences: string[];
  activityCount: number;
  affectedCount: number;
}

function resolveListedStep(entry: unknown, steps: Step[]): number | undefined {
  const asIndex = (n: number): number | undefined => (Number.isInteger(n) && n >= 0 && n < steps.length ? n : undefined);
  if (typeof entry === "number") return asIndex(entry);
  if (typeof entry === "string") {
    if (entry.trim() !== "" && Number.isFinite(Number(entry))) return asIndex(Number(entry));
    const byId = steps.findIndex((s) => String(s["id"] ?? "") === entry);
    return byId >= 0 ? byId : undefined;
  }
  if (entry && typeof entry === "object") {
    const record = entry as Record<string, unknown>;
    if (record["index"] !== undefined) return resolveListedStep(record["index"], steps);
    if (record["id"] !== undefined) return resolveListedStep(String(record["id"]), steps);
    if (record["stepId"] !== undefined) return resolveListedStep(String(record["stepId"]), steps);
  }
  return undefined;
}

/** Counts the activity steps the diff touches: steps of removed interests plus one slot per added interest. */
export function computeAffected(plan: Plan, diff: Diff): AffectedSummary {
  const removed = new Set((diff.preferencesRemoved ?? []).map((p) => p.trim().toLowerCase()));
  const replace = new Set<number>();
  plan.steps.forEach((step, i) => {
    if (!isActivity(step)) return;
    const pref = stepPreference(step);
    if (pref !== undefined && removed.has(pref)) replace.add(i);
  });
  for (const entry of diff.affectedSteps ?? []) {
    const idx = resolveListedStep(entry, plan.steps);
    if (idx !== undefined && isActivity(plan.steps[idx])) replace.add(idx);
  }
  const added = [...new Set((diff.preferencesAdded ?? []).map((p) => p.trim().toLowerCase()).filter((p) => p !== ""))];
  const replaceIndices = [...replace].sort((a, b) => a - b);
  return {
    replaceIndices,
    addedPreferences: added,
    activityCount: activityIndices(plan.steps).length,
    affectedCount: replaceIndices.length + added.length,
  };
}

/** Strictly more than half of the activity steps affected means full regeneration. */
export function exceedsHalf(summary: AffectedSummary): boolean {
  return summary.affectedCount * 2 > summary.activityCount;
}

export interface ReplaceResult {
  steps: Step[];
  /** Positions in `steps` of activity steps that were replaced or inserted. */
  changedActivities: number[];
  /** Interests for which no unused candidate place existed. */
  noPlaces: string[];
  /** Lower-cased names of the places newly put into the plan. */
  addedNames: string[];
}

function activityFromPlace(place: Place, preference: string): Step {
  const step: Step = {
    action: "ACTIVITY",
    description: `${preference.toUpperCase()}: ${place.name}`,
    location: place.fullAddress ?? place.address ?? "",
    time: place.averageTime ?? 60,
    cost: place.averageSpend ?? 0,
    preference,
  };
  if (place.lat !== undefined) step.lat = place.lat;
  if (place.lng !== undefined) step.lng = place.lng;
  return step;
}

function travelToPlace(place: Place, base?: Step): Step {
  return {
    ...(base ?? { action: "TRAVEL", time: 0, cost: 0 }),
    description: `Head towards ${place.name}`,
    location: place.fullAddress ?? place.address ?? "Route to destination",
  };
}

function pickCandidate(candidates: Place[], used: Set<string>, neighbours: Coord[]): Place | undefined {
  const free = candidates.filter((p) => !used.has(p.name.toLowerCase()));
  if (free.length === 0) return undefined;
  const score = (p: Place): number => {
    const at = coordOf(p.lat, p.lng);
    if (!at || neighbours.length === 0) return 0;
    return neighbours.reduce((sum, n) => sum + distanceKm(at, n), 0) / neighbours.length;
  };
  return [...free].sort((a, b) => score(a) - score(b) || (b.rating ?? 0) - (a.rating ?? 0) || a.name.localeCompare(b.name))[0];
}

function neighbourCoords(steps: Step[], index: number, places: PlacesMap): Coord[] {
  const out: Coord[] = [];
  for (let i = index - 1; i >= 0; i -= 1) {
    if (isActivity(steps[i])) {
      const c = stepCoord(steps[i], places);
      if (c) out.push(c);
      break;
    }
  }
  for (let i = index + 1; i < steps.length; i += 1) {
    if (isActivity(steps[i])) {
      const c = stepCoord(steps[i], places);
      if (c) out.push(c);
      break;
    }
  }
  return out;
}

/** Replaces the affected activity steps in place and fills new slots; unaffected steps are carried over untouched. */
export function replaceAffected(steps: Step[], summary: AffectedSummary, wantedPreferences: string[], places: PlacesMap): ReplaceResult {
  const next = [...steps];
  const used = new Set<string>(next.filter(isActivity).map((s) => stepPlaceName(s).toLowerCase()));
  const noPlaces: string[] = [];
  const addedNames: string[] = [];
  const changed = new Set<Step>();
  const removedPrefs = new Set(summary.replaceIndices.map((i) => stepPreference(steps[i])).filter((p): p is string => p !== undefined));
  const fallbackPrefs = wantedPreferences.map((p) => p.toLowerCase()).filter((p) => !removedPrefs.has(p));

  summary.replaceIndices.forEach((index, order) => {
    const preference = summary.addedPreferences[order] ?? (fallbackPrefs.length > 0 ? fallbackPrefs[(order - summary.addedPreferences.length) % fallbackPrefs.length] : undefined);
    if (preference === undefined) return;
    const place = pickCandidate(placesForPreference(places, preference), used, neighbourCoords(next, index, places));
    if (!place) {
      noPlaces.push(preference);
      return;
    }
    used.add(place.name.toLowerCase());
    addedNames.push(place.name.toLowerCase());
    const replacement = activityFromPlace(place, preference);
    next[index] = replacement;
    changed.add(replacement);
    if (index > 0 && isTravel(next[index - 1])) next[index - 1] = travelToPlace(place, next[index - 1]);
  });

  summary.addedPreferences.slice(summary.replaceIndices.length).forEach((preference) => {
    const returnAt = next.findIndex(isReturn);
    const insertAt = returnAt >= 0 ? returnAt : next.length;
    const place = pickCandidate(placesForPreference(places, preference), used, neighbourCoords(next, insertAt, places));
    if (!place) {
      noPlaces.push(preference);
      return;
    }
    used.add(place.name.toLowerCase());
    addedNames.push(place.name.toLowerCase());
    const activity = activityFromPlace(place, preference);
    next.splice(insertAt, 0, travelToPlace(place), activity);
    changed.add(activity);
  });

  const changedActivities: number[] = [];
  next.forEach((s, i) => {
    if (changed.has(s)) changedActivities.push(i);
  });
  return { steps: next, changedActivities, noPlaces: [...new Set(noPlaces)], addedNames };
}

/** Indices of the travel legs directly before and after each given activity position. */
export function neighbouringLegs(steps: Step[], activityPositions: number[]): number[] {
  const legs = new Set<number>();
  for (const pos of activityPositions) {
    if (pos - 1 >= 0 && isTravel(steps[pos - 1])) legs.add(pos - 1);
    if (pos + 1 < steps.length && isLeg(steps[pos + 1])) legs.add(pos + 1);
  }
  return [...legs].sort((a, b) => a - b);
}

function label(step: Step | undefined, fallback: string): string {
  if (!step) return fallback.toLowerCase();
  return `${stepPlaceName(step)}@${step.location ?? ""}`.toLowerCase();
}

/** Cache key of a leg: its two end places and the travel mode. */
export function legKey(steps: Step[], legIndex: number, startAddress: string | undefined): string {
  const start = startAddress ?? "start";
  let from: Step | undefined;
  for (let i = legIndex - 1; i >= 0; i -= 1) {
    if (isActivity(steps[i])) {
      from = steps[i];
      break;
    }
  }
  let to: Step | undefined;
  if (isTravel(steps[legIndex])) {
    for (let i = legIndex + 1; i < steps.length; i += 1) {
      if (isActivity(steps[i])) {
        to = steps[i];
        break;
      }
    }
  }
  return `${label(from, start)}->${label(to, start)}|${steps[legIndex].mode ?? DEFAULT_MODE}`;
}

/** Groups leg indices that share a changed step into segments that can be recomputed independently. */
export function groupSegments(legIndices: number[]): number[][] {
  const sorted = [...legIndices].sort((a, b) => a - b);
  const segments: number[][] = [];
  for (const idx of sorted) {
    const last = segments[segments.length - 1];
    if (last && idx - last[last.length - 1] <= 2) last.push(idx);
    else segments.push([idx]);
  }
  return segments;
}

export function withTotals(plan: Plan): Plan {
  const time = plan.steps.reduce((sum, s) => sum + (s.time ?? 0), 0);
  const cost = plan.steps.reduce((sum, s) => sum + (s.cost ?? 0), 0);
  return { ...plan, totalTimeUsed: time, totalCost: cost };
}

export interface DropResult {
  steps: Step[];
  /** Indices in `steps` of the legs whose end places changed because a step was dropped. */
  legIndices: number[];
}

/** Removes the dropped activity steps with the leg that led to each; the leg that followed is marked for recomputation. */
export function dropActivities(steps: Step[], dropped: Set<number>): DropResult {
  const out: Step[] = [];
  const legIndices: number[] = [];
  let pending = false;
  steps.forEach((step, i) => {
    if (dropped.has(i)) {
      pending = true;
      return;
    }
    if (isTravel(step)) {
      const following = steps[i + 1];
      if (following !== undefined && isActivity(following) && dropped.has(i + 1)) return;
    }
    if (isLeg(step) && pending) {
      legIndices.push(out.length);
      pending = false;
    }
    out.push(step);
  });
  return { steps: out, legIndices };
}
