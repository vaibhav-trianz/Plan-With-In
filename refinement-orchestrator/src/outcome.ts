import type { RefineStateType } from './state';
import type { RefineRequest, RefineResult } from './types';

export const MSG_REQUEST_FAILED =
  'We could not apply that change right now, so your current plan was kept unchanged.';
export const MSG_SEARCH_FAILED =
  'The place search failed, so your current plan was kept unchanged.';
export const MSG_NO_FALLBACK =
  'No feasible plan was found for that change, so your current plan was kept unchanged.';
export const MSG_NO_PLAN_RETURNED =
  'The updated plan was not returned, so your current plan was kept unchanged.';
export const MSG_TIME_LIMIT =
  'The refinement took too long, so your current plan was kept unchanged.';
export const MSG_CLARIFY_DEFAULT = 'Could you clarify what you would like to change?';

/** The current plan, user input and places handed back untouched. */
export function keptUnchanged(request: RefineRequest, message: string): RefineResult {
  return {
    status: 'kept_unchanged',
    plan: request.currentPlan,
    userInput: request.userInput,
    placesByPreference: request.placesByPreference,
    message,
  };
}

function noPlacesNote(state: RefineStateType): string | undefined {
  const missing = state.places?.noPlacesFound ?? [];
  if (missing.length === 0) return undefined;
  const names = missing.filter((m): m is string => typeof m === 'string');
  return names.length > 0
    ? `No places were found for: ${names.join(', ')}.`
    : 'No places were found for some of your interests.';
}

function joinMessages(...parts: Array<string | undefined>): string | undefined {
  const present = parts.filter((p): p is string => typeof p === 'string' && p.length > 0);
  return present.length > 0 ? present.join(' ') : undefined;
}

/**
 * Maps the finished graph state to the response body. A result already set by an
 * earlier node (a keep-current-plan decision) is returned as is.
 */
export function buildResult(state: RefineStateType): RefineResult {
  if (state.result) return state.result;
  const { request } = state;

  if (state.diffEvent?.needsClarification) {
    const question = state.diff?.clarifyingQuestion ?? MSG_CLARIFY_DEFAULT;
    return {
      status: 'needs_clarification',
      plan: request.currentPlan,
      userInput: request.userInput,
      placesByPreference: request.placesByPreference,
      clarifyingQuestion: question,
      suggestedOptions: state.diff?.suggestedOptions ?? [],
      message: question,
    };
  }

  if (state.placesEvent?.searchFailed || state.places?.searchFailed) {
    return keptUnchanged(request, MSG_SEARCH_FAILED);
  }

  const shared = {
    userInput: state.diffEvent?.userInput ?? request.userInput,
    placesByPreference:
      state.places?.placesByPreference ?? state.diffEvent?.placesByPreference ?? request.placesByPreference,
  };
  const note = noPlacesNote(state);
  const event = state.outcomeEvent;

  if (event?.name === 'PlanRegenerated') {
    return {
      status: 'applied',
      plan: event.payload.plan,
      planType: 'regenerated',
      ...shared,
      message: joinMessages(event.payload.message, note),
    };
  }

  if (event?.name === 'PlanRepairChecked' && event.payload.feasible) {
    if (!event.payload.plan) return keptUnchanged(request, MSG_NO_PLAN_RETURNED);
    return {
      status: 'applied',
      plan: event.payload.plan,
      planType: 'repaired',
      ...shared,
      message: joinMessages(event.payload.message, note),
    };
  }

  if (state.fallbackResult) {
    return {
      status: 'fallback',
      plan: state.fallbackResult.plan,
      planType: 'fallback',
      ...shared,
      message: joinMessages(state.fallbackResult.message, note),
    };
  }

  return keptUnchanged(request, MSG_REQUEST_FAILED);
}
