import { currentPreferences, MODEL_FAILURE_PROBLEM, stepPreference } from "../diffLogic";
import { invokeStructured } from "../llm";
import { buildDataMessage, loadPrompt } from "../prompts";
import { InterpretOutputSchema } from "../schemas";
import type { GraphStateType, GraphUpdate } from "../state";
import type { NodeDeps } from "./deps";

/** stage_001: interprets the request (and any clarification answer) as data against the current plan and constraints. */
export function makeInterpretNode(deps: NodeDeps) {
  return async (state: GraphStateType): Promise<GraphUpdate> => {
    const { refinement, normalizedInput, normalizedPlan } = state;
    const blocks: Record<string, string> = { request: refinement.requestText };
    if (refinement.clarificationAnswer) blocks.clarification = refinement.clarificationAnswer;
    blocks.constraints = JSON.stringify({
      preferences: currentPreferences(normalizedInput),
      totalTimeMinutes: normalizedInput.totalTime,
      bufferTimeMinutes: normalizedInput.bufferTime ?? 0,
      budget: normalizedInput.budget,
      returnToHub: normalizedInput.returnToHub ?? false,
    });
    blocks.plan = JSON.stringify(
      normalizedPlan.steps.map((step, index) => ({ step: index, preference: stepPreference(step) })),
    );

    const result = await invokeStructured(deps.model, deps.config, InterpretOutputSchema, {
      system: loadPrompt("interpret_request"),
      user: buildDataMessage(blocks),
    });
    if (!result.ok) return { interpretation: null, problems: [MODEL_FAILURE_PROBLEM] };
    return { interpretation: result.data, problems: [] };
  };
}
