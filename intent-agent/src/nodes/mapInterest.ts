import { MODEL_FAILURE_PROBLEM, type InterestMapping } from "../diffLogic";
import { invokeStructured } from "../llm";
import { buildDataMessage, loadPrompt } from "../prompts";
import { MapOutputSchema } from "../schemas";
import type { GraphStateType, GraphUpdate } from "../state";
import type { NodeDeps } from "./deps";

/** stage_002: maps free-text interests to a fixed category plus optional search tag. */
export function makeMapNode(deps: NodeDeps) {
  return async (state: GraphStateType): Promise<GraphUpdate> => {
    const interpretation = state.interpretation;
    if (!interpretation) return { mappings: [] };
    const interests = [...new Set([...interpretation.addInterests, ...interpretation.removeInterests])];
    if (interests.length === 0) return { mappings: [] };

    const result = await invokeStructured(deps.model, deps.config, MapOutputSchema, {
      system: loadPrompt("map_interest_to_category"),
      user: buildDataMessage({ interests: JSON.stringify(interests) }),
    });
    if (!result.ok) {
      return { mappings: [], interpretation: null, problems: [...state.problems, MODEL_FAILURE_PROBLEM] };
    }
    const mappings: InterestMapping[] = result.data.mappings.map((m) => ({
      interest: m.interest,
      category: m.category,
      searchTag: m.category === null ? null : m.searchTag,
    }));
    return { mappings };
  };
}
