import { END, START, StateGraph } from "@langchain/langgraph";
import { makeBuildDiffNode } from "./nodes/buildDiff";
import type { NodeDeps } from "./nodes/deps";
import { makeInterpretNode } from "./nodes/interpret";
import { makeMapNode } from "./nodes/mapInterest";
import { GraphState } from "./state";

export const NODE_INTERPRET = "stage_001_interpret_natural_language_refinement_re";
export const NODE_MAP = "stage_002_map_free_text_interest_to_category";
export const NODE_DIFF = "stage_003_output_structured_userinput_diff";

/** Builds the single agent graph: interpret -> map interests -> build the diff. */
export function buildGraph(deps: NodeDeps) {
  return new StateGraph(GraphState)
    .addNode(NODE_INTERPRET, makeInterpretNode(deps))
    .addNode(NODE_MAP, makeMapNode(deps))
    .addNode(NODE_DIFF, makeBuildDiffNode(deps))
    .addEdge(START, NODE_INTERPRET)
    .addEdge(NODE_INTERPRET, NODE_MAP)
    .addEdge(NODE_MAP, NODE_DIFF)
    .addEdge(NODE_DIFF, END)
    .compile();
}

export type IntentGraph = ReturnType<typeof buildGraph>;
