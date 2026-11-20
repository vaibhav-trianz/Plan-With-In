import type { EventContext, GraphStateType } from "../state";

/** Returns the event context or throws; the graph only reaches event nodes with a loaded context. */
export function requireContext(state: GraphStateType): EventContext {
  if (!state.ctx) throw new Error("event context is missing from the graph state");
  return state.ctx;
}
