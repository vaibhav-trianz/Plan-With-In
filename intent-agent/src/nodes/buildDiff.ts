import { computeDiff, DEFAULT_OPTIONS, currentPreferences } from "../diffLogic";
import { invokeStructured } from "../llm";
import { buildDataMessage, loadPrompt } from "../prompts";
import { BuildDiffOutputSchema } from "../schemas";
import type { GraphStateType, GraphUpdate } from "../state";
import type { NodeDeps } from "./deps";

/** stage_003: builds the structured diff and, when problems were found, one combined clarifying question. */
export function makeBuildDiffNode(deps: NodeDeps) {
  return async (state: GraphStateType): Promise<GraphUpdate> => {
    const { diff, problems } = computeDiff({
      refinementId: state.refinement.refinementId,
      interpretation: state.interpretation,
      mappings: state.mappings,
      current: state.normalizedInput,
      plan: state.normalizedPlan,
      confidenceThreshold: deps.config.CONFIDENCE_THRESHOLD,
      upstreamProblems: state.problems,
    });
    if (!diff.needsClarification) return { diff, problems: [] };

    const fallbackQuestion = `Before I change your plan: ${problems.join(" ")} How would you like to proceed?`;
    const result = await invokeStructured(deps.model, deps.config, BuildDiffOutputSchema, {
      system: loadPrompt("build_userinput_diff"),
      user: buildDataMessage({
        problems: JSON.stringify(problems),
        constraints: JSON.stringify({
          preferences: currentPreferences(state.normalizedInput),
          totalTimeMinutes: state.normalizedInput.totalTime,
          budget: state.normalizedInput.budget,
          returnToHub: state.normalizedInput.returnToHub ?? false,
        }),
      }),
    });
    const wording = result.ok && result.data.clarifyingQuestion.trim() !== "" ? result.data : null;
    return {
      problems,
      diff: {
        ...diff,
        clarifyingQuestion: wording ? wording.clarifyingQuestion : fallbackQuestion,
        suggestedOptions: wording && wording.suggestedOptions.length > 0 ? wording.suggestedOptions : DEFAULT_OPTIONS,
      },
    };
  };
}
