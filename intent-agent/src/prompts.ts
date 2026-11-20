import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { redactText } from "./redact";

export type StepName = "interpret_request" | "map_interest_to_category" | "build_userinput_diff";

const PROMPT_FILES: Record<StepName, string> = {
  interpret_request: "interpret_request.md",
  map_interest_to_category: "map_interest.md",
  build_userinput_diff: "build_diff.md",
};

const PROMPT_DIR = resolve(__dirname, "..", "prompts");
const cache = new Map<StepName, string>();

/** Loads the system prompt for a step from the prompts/ directory (cached after first read). */
export function loadPrompt(step: StepName): string {
  const hit = cache.get(step);
  if (hit !== undefined) return hit;
  const text = readFileSync(resolve(PROMPT_DIR, PROMPT_FILES[step]), "utf8");
  cache.set(step, text);
  return text;
}

/** Removes anything in the text that could close or forge a delimited data block. */
function neutraliseDelimiters(text: string): string {
  return text.replace(/<\/?\s*[A-Za-z_][\w-]*_data\s*>/g, "[tag removed]");
}

/**
 * Builds the user message: every value is redacted and wrapped inside its own `<name_data>` block so the
 * model receives request text strictly as data.
 */
export function buildDataMessage(blocks: Record<string, string>): string {
  return Object.entries(blocks)
    .map(([name, value]) => `<${name}_data>\n${neutraliseDelimiters(redactText(value))}\n</${name}_data>`)
    .join("\n\n");
}
