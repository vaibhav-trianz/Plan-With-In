import { END, START, StateGraph } from "@langchain/langgraph";
import type { Runtime } from "./runtime";
import { GraphState } from "./state";
import type { GraphStateType } from "./state";
import { DECISION_001, decision001, routeAfterDecision001 } from "./nodes/decision001";
import { STAGE_007, makeStage007 } from "./nodes/stage007";
import { STAGE_008, stage008 } from "./nodes/stage008";
import { STAGE_009, stage009 } from "./nodes/stage009";
import { STAGE_010, makeStage010 } from "./nodes/stage010";
import { STAGE_011, makeStage011 } from "./nodes/stage011";
import { STAGE_012, makeStage012 } from "./nodes/stage012";

/** Entry router: the PlacesReady flow starts at the threshold decision, the fallback operation at stage 012. */
export function routeAtStart(state: GraphStateType): "event" | "fallback" {
  return state.mode === "fallback" ? "fallback" : "event";
}

/** Compiles the owned process graph: threshold decision, regeneration, repair chain and fallback. */
export function buildGraph(rt: Runtime) {
  const builder = new StateGraph(GraphState)
    .addNode(DECISION_001, decision001)
    .addNode(STAGE_007, makeStage007(rt))
    .addNode(STAGE_008, stage008)
    .addNode(STAGE_009, stage009)
    .addNode(STAGE_010, makeStage010(rt))
    .addNode(STAGE_011, makeStage011(rt))
    .addNode(STAGE_012, makeStage012(rt));

  builder.addConditionalEdges(START, routeAtStart, { event: DECISION_001, fallback: STAGE_012 });
  builder.addConditionalEdges(DECISION_001, routeAfterDecision001, { repair: STAGE_008, regenerate: STAGE_007 });
  builder.addEdge(STAGE_008, STAGE_009);
  builder.addEdge(STAGE_009, STAGE_010);
  builder.addEdge(STAGE_010, STAGE_011);
  builder.addEdge(STAGE_007, END);
  builder.addEdge(STAGE_011, END);
  builder.addEdge(STAGE_012, END);
  return builder.compile();
}

export type CompiledGraph = ReturnType<typeof buildGraph>;
