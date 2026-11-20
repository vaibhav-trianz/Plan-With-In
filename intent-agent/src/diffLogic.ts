import { redactText } from "./redact";
import {
  CATEGORIES,
  type AffectedStep,
  type Category,
  type InterpretOutput,
  type NormalizedPlan,
  type NormalizedUserInput,
  type UserInputDiff,
} from "./schemas";

export const MODEL_FAILURE_PROBLEM = "I could not reliably understand the request.";
export const DEFAULT_OPTIONS = ["Keep my plan as it is", "Let me rephrase my request"];
export const MAX_TOTAL_TIME_MINUTES = 1440;
export const MIN_MINUTES_PER_PREFERENCE = 60;
export const MIN_USABLE_MINUTES = 60;

/** One interest and the category the mapping step chose for it. */
export interface InterestMapping {
  interest: string;
  category: Category | null;
  searchTag: string | null;
}

/** Returns the canonical category for a preference label (case-insensitive), or null when it is not a category. */
export function canonicalCategory(value: unknown): Category | null {
  if (typeof value !== "string") return null;
  const lowered = value.trim().toLowerCase();
  return CATEGORIES.find((c) => c.toLowerCase() === lowered) ?? null;
}

/** Reads the preference label out of a normalised user-input preference entry. */
export function preferenceLabel(entry: unknown): string | null {
  if (typeof entry === "string") return canonicalCategory(entry) ?? entry.trim();
  if (typeof entry === "object" && entry !== null) {
    const record = entry as Record<string, unknown>;
    for (const key of ["category", "name", "preference"]) {
      const value = record[key];
      if (typeof value === "string") return canonicalCategory(value) ?? value.trim();
    }
  }
  return null;
}

export function currentPreferences(input: NormalizedUserInput): string[] {
  const out: string[] = [];
  for (const entry of input.preferences) {
    const label = preferenceLabel(entry);
    if (label && !out.includes(label)) out.push(label);
  }
  return out;
}

/** Reads the preference a plan step was created for, when the step carries one. */
export function stepPreference(step: unknown): string | null {
  if (typeof step !== "object" || step === null) return null;
  const record = step as Record<string, unknown>;
  for (const key of ["preference", "category", "type"]) {
    const value = record[key];
    if (typeof value === "string") return canonicalCategory(value) ?? value.trim();
  }
  return null;
}

export interface ComputeDiffInput {
  refinementId: string;
  interpretation: InterpretOutput | null;
  mappings: InterestMapping[];
  current: NormalizedUserInput;
  plan: NormalizedPlan;
  confidenceThreshold: number;
  upstreamProblems: string[];
}

export interface ComputedDiff {
  diff: UserInputDiff;
  problems: string[];
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

/** Builds the diff from validated interpretation and mapping output, collecting every problem into one list. */
export function computeDiff(input: ComputeDiffInput): ComputedDiff {
  const { interpretation, current, plan } = input;
  const problems = [...input.upstreamProblems];
  const currentPrefs = currentPreferences(current);
  const currentReturn = current.returnToHub ?? false;
  const buffer = current.bufferTime ?? 0;

  const byInterest = new Map(input.mappings.map((m) => [m.interest.trim().toLowerCase(), m]));
  const resolve = (interests: string[]): { cats: Category[]; tags: Record<string, string> } => {
    const cats: Category[] = [];
    const tags: Record<string, string> = {};
    for (const interest of interests) {
      const hit = byInterest.get(interest.trim().toLowerCase());
      if (!hit || hit.category === null) {
        problems.push(
          `I could not match "${redactText(interest)}" to one of the place categories (${CATEGORIES.join(", ")}).`,
        );
        continue;
      }
      cats.push(hit.category);
      if (hit.searchTag) tags[hit.category] = hit.searchTag;
    }
    return { cats: unique(cats), tags };
  };

  let addCats: Category[] = [];
  let removeCats: Category[] = [];
  let tags: Record<string, string> = {};
  let totalTime = current.totalTime;
  let budget = current.budget;
  let returnToHub = currentReturn;

  if (interpretation) {
    if (interpretation.status !== "clear") {
      problems.push(
        ...(interpretation.problems.length > 0
          ? interpretation.problems
          : [
              interpretation.status === "ambiguous"
                ? "The request is ambiguous."
                : "The request contains conflicting changes.",
            ]),
      );
    }
    if (interpretation.confidence < input.confidenceThreshold) {
      problems.push("I am not confident I understood the request.");
    }
    const added = resolve(interpretation.addInterests);
    const removed = resolve(interpretation.removeInterests);
    addCats = added.cats;
    removeCats = removed.cats;
    tags = added.tags;
    for (const cat of addCats.filter((c) => removeCats.includes(c))) {
      problems.push(`The request both adds and removes ${cat}.`);
    }
    totalTime = interpretation.totalTime ?? current.totalTime;
    budget = interpretation.budget ?? current.budget;
    returnToHub = interpretation.returnToHub ?? currentReturn;

    const hasChange =
      interpretation.addInterests.length +
        interpretation.removeInterests.length +
        (interpretation.totalTime !== null ? 1 : 0) +
        (interpretation.budget !== null ? 1 : 0) +
        (interpretation.returnToHub !== null ? 1 : 0) >
      0;
    if (!hasChange && interpretation.status === "clear") problems.push("The request does not describe a change to the plan.");
  }

  const effectiveAdded = addCats.filter((c) => !currentPrefs.includes(c) || tags[c] !== undefined);
  const effectiveRemoved = removeCats.filter((c) => currentPrefs.includes(c));
  const newPrefs = unique([
    ...currentPrefs.filter((p) => !effectiveRemoved.includes(p as Category)),
    ...effectiveAdded,
  ]);

  const timeChanged = totalTime !== current.totalTime;
  if (totalTime > MAX_TOTAL_TIME_MINUTES) {
    problems.push(`The requested time of ${totalTime} minutes is longer than a day.`);
  } else if (totalTime - buffer < MIN_USABLE_MINUTES) {
    problems.push(`The requested time of ${totalTime} minutes is too short to plan any stop.`);
  } else if (
    (effectiveAdded.length > 0 || timeChanged) &&
    newPrefs.length * MIN_MINUTES_PER_PREFERENCE > totalTime - buffer
  ) {
    problems.push(
      `${newPrefs.length} preferences need about ${newPrefs.length * MIN_MINUTES_PER_PREFERENCE} minutes but only ${totalTime - buffer} are available.`,
    );
  }

  const needsClarification = problems.length > 0;
  const confidence = interpretation?.confidence ?? 0;
  const base = {
    refinementId: input.refinementId,
    confidence,
    clarifyingQuestion: "",
    suggestedOptions: [] as string[],
  };

  if (needsClarification) {
    return {
      problems: unique(problems),
      diff: {
        ...base,
        needsClarification: true,
        preferencesAdded: [],
        preferencesRemoved: [],
        affectedSteps: [],
        searchTags: {},
        totalTime: current.totalTime,
        budget: current.budget,
        returnToHub: currentReturn,
      },
    };
  }

  const affectedSteps: AffectedStep[] = [];
  plan.steps.forEach((step, index) => {
    const pref = stepPreference(step);
    if (pref !== null && effectiveRemoved.includes(pref as Category)) {
      affectedSteps.push({ stepIndex: index, preference: pref, change: "remove" });
    }
  });
  effectiveAdded.forEach((cat, k) => {
    affectedSteps.push({ stepIndex: plan.steps.length + k, preference: cat, change: "add" });
  });
  const addedTags: Record<string, string> = {};
  for (const cat of effectiveAdded) if (tags[cat]) addedTags[cat] = tags[cat];

  return {
    problems: [],
    diff: {
      ...base,
      needsClarification: false,
      preferencesAdded: effectiveAdded,
      preferencesRemoved: effectiveRemoved,
      affectedSteps,
      searchTags: addedTags,
      totalTime,
      budget,
      returnToHub,
    },
  };
}
