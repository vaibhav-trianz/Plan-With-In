import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { PlaceCache } from './cache';
import { ScopeModel } from './llm';
import { PlaceSearchTool } from './searchTool';
import {
  GuardedPlan,
  ScopeProposal,
  SearchScope,
  computeScope,
  guardProposal,
  normalizeTag,
  proposeScope,
} from './scope';
import {
  DiscoveryInput,
  DiscoveryResult,
  Logger,
  PREFERENCES,
  PlacesByPreference,
  Preference,
  PreferenceResult,
} from './types';

export const NODE_PLAN_SCOPE = 'plan_search_scope';
export const NODE_GUARD = 'scope_guard';
export const NODE_SEARCH = 'stage_004_search_new_or_changed_interests';
export const NODE_REUSE = 'stage_005_reuse_fetched_placesbypreference_for_unc';
export const NODE_RETURN = 'stage_006_return_normalized_places';

interface SearchOutcome {
  results: PreferenceResult[];
  failed: Preference[];
}

const DiscoveryState = Annotation.Root({
  input: Annotation<DiscoveryInput>(),
  deadlineAt: Annotation<number>(),
  scope: Annotation<SearchScope | null>(),
  proposal: Annotation<ScopeProposal | null>(),
  guarded: Annotation<GuardedPlan | null>(),
  searched: Annotation<SearchOutcome | null>(),
  reused: Annotation<PreferenceResult[]>(),
  result: Annotation<DiscoveryResult | null>(),
});

type State = typeof DiscoveryState.State;

export interface GraphDeps {
  model: ScopeModel;
  searchTool: PlaceSearchTool;
  cache: PlaceCache;
  logger: Logger;
}

function requireValue<T>(value: T | null | undefined, name: string): T {
  if (value === null || value === undefined) throw new Error(`graph state is missing ${name}`);
  return value;
}

/** Builds the compiled discovery graph: plan scope, guard, search, reuse, merge and normalize. */
export function buildDiscoveryGraph(deps: GraphDeps) {
  const planSearchScope = async (state: State): Promise<Partial<State>> => {
    const scope = computeScope(state.input);
    const proposal = await proposeScope(deps.model, scope, state.input, deps.logger);
    return { scope, proposal };
  };

  const scopeGuard = async (state: State): Promise<Partial<State>> => {
    const guarded = guardProposal(state.proposal, requireValue(state.scope, 'scope'), deps.logger);
    return { guarded };
  };

  const searchNewOrChanged = async (state: State): Promise<Partial<State>> => {
    const guarded = requireValue(state.guarded, 'guarded plan');
    const { lat, lng } = state.input;
    const outcomes = await Promise.all(
      guarded.searches.map(async (assignment): Promise<PreferenceResult | null> => {
        const key = PlaceCache.key(lat, lng, assignment.preference, assignment.searchTag);
        const cached = deps.cache.get(key);
        if (cached) {
          return {
            preference: assignment.preference,
            places: cached,
            reused: true,
            searchTag: assignment.searchTag,
            noPlacesFound: cached.length === 0,
          };
        }
        try {
          const places = await deps.searchTool.search(
            { lat, lng, preference: assignment.preference, searchTag: assignment.searchTag },
            state.deadlineAt,
          );
          deps.cache.set(key, places);
          return {
            preference: assignment.preference,
            places,
            reused: false,
            searchTag: assignment.searchTag,
            noPlacesFound: places.length === 0,
          };
        } catch (error) {
          deps.logger.warn('place search failed', {
            preference: assignment.preference,
            reason: error instanceof Error ? error.message : 'unknown',
          });
          return null;
        }
      }),
    );
    const results: PreferenceResult[] = [];
    const failed: Preference[] = [];
    outcomes.forEach((outcome, index) => {
      if (outcome) results.push(outcome);
      else failed.push(guarded.searches[index].preference);
    });
    return { searched: { results, failed } };
  };

  const reuseFetched = async (state: State): Promise<Partial<State>> => {
    const guarded = requireValue(state.guarded, 'guarded plan');
    const reused: PreferenceResult[] = [];
    for (const [preference, entry] of guarded.reuse) {
      reused.push({
        preference,
        places: entry.places,
        reused: true,
        searchTag: entry.searchTag ?? normalizeTag(state.input.searchTags[preference]) ?? preference,
        noPlacesFound: entry.places.length === 0,
      });
    }
    return { reused };
  };

  const returnNormalized = async (state: State): Promise<Partial<State>> => {
    const searched = requireValue(state.searched, 'search outcome');
    const merged = new Map<Preference, PreferenceResult>();
    for (const entry of [...state.reused, ...searched.results]) merged.set(entry.preference, entry);

    const placesByPreference: PlacesByPreference = {};
    const noPlacesFound: Preference[] = [];
    for (const preference of PREFERENCES) {
      const entry = merged.get(preference);
      if (!entry) continue;
      placesByPreference[preference] = entry;
      if (entry.noPlacesFound) noPlacesFound.push(preference);
    }
    return { result: { placesByPreference, noPlacesFound, searchFailed: searched.failed.length > 0 } };
  };

  return new StateGraph(DiscoveryState)
    .addNode(NODE_PLAN_SCOPE, planSearchScope)
    .addNode(NODE_GUARD, scopeGuard)
    .addNode(NODE_SEARCH, searchNewOrChanged)
    .addNode(NODE_REUSE, reuseFetched)
    .addNode(NODE_RETURN, returnNormalized)
    .addEdge(START, NODE_PLAN_SCOPE)
    .addEdge(NODE_PLAN_SCOPE, NODE_GUARD)
    .addEdge(NODE_GUARD, NODE_SEARCH)
    .addEdge(NODE_SEARCH, NODE_REUSE)
    .addEdge(NODE_REUSE, NODE_RETURN)
    .addEdge(NODE_RETURN, END)
    .compile();
}

export type DiscoveryGraph = ReturnType<typeof buildDiscoveryGraph>;

/** Runs the graph for one refinement under the whole-refinement deadline. */
export async function runDiscovery(
  graph: DiscoveryGraph,
  input: DiscoveryInput,
  deadlineMs: number,
  now: () => number = Date.now,
): Promise<DiscoveryResult> {
  const final = await graph.invoke({ input, deadlineAt: now() + deadlineMs, reused: [] });
  return requireValue(final.result, 'result');
}
