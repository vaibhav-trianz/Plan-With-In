import { END, START, StateGraph } from '@langchain/langgraph';
import type { RefinementClients } from './clients';
import { Deadline, RunAbortedError } from './deadline';
import type { EventBus } from './eventBus';
import { DependencyFailure } from './http';
import { log } from './logger';
import {
  buildResult,
  keptUnchanged,
  MSG_NO_FALLBACK,
  MSG_REQUEST_FAILED,
} from './outcome';
import type { RunStore } from './runStore';
import { RefineState, type RefineStateType, type RefineStateUpdate } from './state';
import type { RefinementRequestedPayload } from './types';

export interface GraphDeps {
  clients: RefinementClients;
  bus: EventBus;
  store: RunStore;
  deadline: Deadline;
}

/** The plan check rejected the current plan; the route answers 400. */
export class InvalidPlanError extends Error {
  constructor() {
    super('invalid plan');
    this.name = 'InvalidPlanError';
  }
}

export const NODE = {
  start: 'start',
  checkPlan: 'check_plan',
  awaitDiff: 'await_diff',
  diffGate: 'diff_gate',
  readDiff: 'read_diff',
  awaitPlaces: 'await_places',
  placesGate: 'places_gate',
  readPlaces: 'read_places',
  awaitOutcome: 'await_outcome',
  constraints: 'decision_002_constraints_break_after_repair',
  fallback: 'fallback',
  end: 'end',
} as const;

/** Where the decision "Constraints break after repair?" sends the run. */
export function routeConstraints(state: RefineStateType): 'fallback' | 'end' {
  const event = state.outcomeEvent;
  if (event?.name === 'PlanRepairChecked' && !event.payload.feasible) return 'fallback';
  return 'end';
}

/** After both parallel reads: stop for clarification, a failed search or an earlier halt, else read the places. */
export function routeAfterPlacesGate(state: RefineStateType): 'read_places' | 'end' {
  if (state.result) return 'end';
  if (state.diffEvent?.needsClarification) return 'end';
  if (state.placesEvent?.searchFailed) return 'end';
  return 'read_places';
}

/** After reading the places: a failed search or an earlier halt ends the run, else wait for the repair outcome. */
export function routeAfterReadPlaces(state: RefineStateType): 'await_outcome' | 'end' {
  if (state.result || state.places?.searchFailed) return 'end';
  return 'await_outcome';
}

/** A regenerated plan goes straight to the end; a repair check goes to the constraints decision. */
export function routeAfterOutcome(
  state: RefineStateType,
): 'decision_002_constraints_break_after_repair' | 'end' {
  if (state.result || state.outcomeEvent?.name === 'PlanRegenerated') return 'end';
  return 'decision_002_constraints_break_after_repair';
}

/** Compiles the refinement run graph for one run. The graph contains no model node. */
export function buildRefineGraph(deps: GraphDeps) {
  const { clients, bus, store, deadline } = deps;

  /** Records the step, then runs it unless an earlier node already decided the outcome. */
  const step =
    (name: string, body: (state: RefineStateType) => Promise<RefineStateUpdate>) =>
    async (state: RefineStateType): Promise<RefineStateUpdate> => {
      if (state.result) return {};
      await store.setStep(state.refinementId, name);
      log('info', 'step started', { refinementId: state.refinementId, step: name });
      try {
        return await body(state);
      } catch (error) {
        if (error instanceof RunAbortedError) return {};
        throw error;
      }
    };

  /** Keeps the current plan and stops every sibling wait. */
  const halt = (state: RefineStateType, message: string): RefineStateUpdate => {
    deadline.abort();
    return { result: keptUnchanged(state.request, message) };
  };

  const startNode = step(NODE.start, async (state) => {
    const { request } = state;
    const payload: RefinementRequestedPayload = {
      refinementId: state.refinementId,
      userInput: request.userInput,
      currentPlan: request.currentPlan,
      requestText: request.requestText,
      placesByPreference: request.placesByPreference,
      clarificationAnswer: request.clarificationAnswer,
    };
    try {
      await clients.publishRefinementRequested(payload, deadline);
      return {};
    } catch (error) {
      if (error instanceof DependencyFailure) return halt(state, MSG_REQUEST_FAILED);
      throw error;
    }
  });

  const checkPlanNode = step(NODE.checkPlan, async (state) => {
    try {
      return { planCheck: await clients.normalizePlan(state.refinementId, state.request.currentPlan, deadline) };
    } catch (error) {
      if (error instanceof DependencyFailure) {
        if (error.kind === 'bad_request') {
          deadline.abort();
          throw new InvalidPlanError();
        }
        return halt(state, MSG_REQUEST_FAILED);
      }
      throw error;
    }
  });

  const awaitDiffNode = step(NODE.awaitDiff, async (state) => ({
    diffEvent: await bus.awaitEvent(state.refinementId, 'UserInputDiffReady', deadline),
  }));

  const diffGateNode = step(NODE.diffGate, async () => ({}));

  const readDiffNode = step(NODE.readDiff, async (state) => {
    try {
      return { diff: await clients.getDiff(state.refinementId, deadline) };
    } catch (error) {
      if (error instanceof DependencyFailure) return halt(state, MSG_REQUEST_FAILED);
      throw error;
    }
  });

  const awaitPlacesNode = step(NODE.awaitPlaces, async (state) => {
    if (state.diffEvent?.needsClarification) return {};
    return { placesEvent: await bus.awaitEvent(state.refinementId, 'PlacesReady', deadline) };
  });

  const placesGateNode = step(NODE.placesGate, async () => ({}));

  const readPlacesNode = step(NODE.readPlaces, async (state) => {
    try {
      return { places: await clients.getPlaces(state.refinementId, deadline) };
    } catch (error) {
      if (error instanceof DependencyFailure) return halt(state, MSG_REQUEST_FAILED);
      throw error;
    }
  });

  const awaitOutcomeNode = step(NODE.awaitOutcome, async (state) => ({
    outcomeEvent: await bus.awaitAny(state.refinementId, ['PlanRegenerated', 'PlanRepairChecked'], deadline),
  }));

  const constraintsNode = step(NODE.constraints, async () => ({}));

  const fallbackNode = step(NODE.fallback, async (state) => {
    const userInput = state.diffEvent?.userInput ?? state.request.userInput;
    try {
      return { fallbackResult: await clients.fallback(state.refinementId, userInput, deadline) };
    } catch (error) {
      if (error instanceof DependencyFailure) {
        return halt(state, error.kind === 'unprocessable' ? MSG_NO_FALLBACK : MSG_REQUEST_FAILED);
      }
      throw error;
    }
  });

  const endNode = async (state: RefineStateType): Promise<RefineStateUpdate> => {
    await store.setStep(state.refinementId, NODE.end);
    return { result: buildResult(state) };
  };

  return new StateGraph(RefineState)
    .addNode(NODE.start, startNode)
    .addNode(NODE.checkPlan, checkPlanNode)
    .addNode(NODE.awaitDiff, awaitDiffNode)
    .addNode(NODE.diffGate, diffGateNode)
    .addNode(NODE.readDiff, readDiffNode)
    .addNode(NODE.awaitPlaces, awaitPlacesNode)
    .addNode(NODE.placesGate, placesGateNode)
    .addNode(NODE.readPlaces, readPlacesNode)
    .addNode(NODE.awaitOutcome, awaitOutcomeNode)
    .addNode(NODE.constraints, constraintsNode)
    .addNode(NODE.fallback, fallbackNode)
    .addNode(NODE.end, endNode)
    .addEdge(START, NODE.start)
    .addEdge(NODE.start, NODE.checkPlan)
    .addEdge(NODE.start, NODE.awaitDiff)
    .addEdge([NODE.checkPlan, NODE.awaitDiff], NODE.diffGate)
    .addEdge(NODE.diffGate, NODE.readDiff)
    .addEdge(NODE.diffGate, NODE.awaitPlaces)
    .addEdge([NODE.readDiff, NODE.awaitPlaces], NODE.placesGate)
    .addConditionalEdges(NODE.placesGate, routeAfterPlacesGate, {
      read_places: NODE.readPlaces,
      end: NODE.end,
    })
    .addConditionalEdges(NODE.readPlaces, routeAfterReadPlaces, {
      await_outcome: NODE.awaitOutcome,
      end: NODE.end,
    })
    .addConditionalEdges(NODE.awaitOutcome, routeAfterOutcome, {
      decision_002_constraints_break_after_repair: NODE.constraints,
      end: NODE.end,
    })
    .addConditionalEdges(NODE.constraints, routeConstraints, {
      fallback: NODE.fallback,
      end: NODE.end,
    })
    .addEdge(NODE.fallback, NODE.end)
    .addEdge(NODE.end, END)
    .compile();
}
