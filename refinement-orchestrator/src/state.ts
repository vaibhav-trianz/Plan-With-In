import { Annotation } from '@langchain/langgraph';
import type {
  DiffResponse,
  FallbackResponse,
  NormalizedPlan,
  PlacesReady,
  PlacesResponse,
  RefineRequest,
  RefineResult,
  UserInputDiffReady,
  BusEvent,
} from './types';

/**
 * State carried through one refinement run. Parallel branches write disjoint keys,
 * so every channel keeps the plain last-value behaviour.
 */
export const RefineState = Annotation.Root({
  refinementId: Annotation<string>(),
  request: Annotation<RefineRequest>(),
  planCheck: Annotation<NormalizedPlan | undefined>(),
  diffEvent: Annotation<UserInputDiffReady | undefined>(),
  diff: Annotation<DiffResponse | undefined>(),
  placesEvent: Annotation<PlacesReady | undefined>(),
  places: Annotation<PlacesResponse | undefined>(),
  outcomeEvent: Annotation<BusEvent | undefined>(),
  fallbackResult: Annotation<FallbackResponse | undefined>(),
  result: Annotation<RefineResult | undefined>(),
});

export type RefineStateType = typeof RefineState.State;
export type RefineStateUpdate = typeof RefineState.Update;
