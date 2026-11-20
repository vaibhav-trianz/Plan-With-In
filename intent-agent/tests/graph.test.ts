import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DryRunChatModel } from "../src/dryRunModel";
import { buildGraph, NODE_DIFF, NODE_INTERPRET, NODE_MAP } from "../src/graph";
import type { NormalizedPlan, NormalizedUserInput, RefinementRequested } from "../src/schemas";
import { currentPlan, ScriptedModel, testConfig, userInput } from "./helpers";

const normalizedInput: NormalizedUserInput = {
  budget: 1000,
  location: { lat: 12.97, lng: 77.59 },
  totalTime: 480,
  bufferTime: 30,
  preferences: ["Eating", "Shopping"],
  returnToHub: false,
};
const normalizedPlan: NormalizedPlan = { steps: currentPlan.steps };

function initial(requestText: string, clarificationAnswer?: string) {
  const refinement: RefinementRequested = { refinementId: "g-1", requestText, userInput, currentPlan };
  if (clarificationAnswer !== undefined) refinement.clarificationAnswer = clarificationAnswer;
  return { refinement, normalizedInput, normalizedPlan, interpretation: null, mappings: [], problems: [], diff: null };
}

describe("agent graph", () => {
  const config = testConfig({ DRY_RUN: "true" });

  it("contains exactly the three process steps wired in order", () => {
    const drawn = buildGraph({ model: new DryRunChatModel(), config }).getGraph();
    const names = Object.keys(drawn.nodes).filter((n) => !n.startsWith("__"));
    expect(names.sort()).toEqual([NODE_DIFF, NODE_INTERPRET, NODE_MAP].sort());
    const edges = drawn.edges.map((e) => `${e.source}->${e.target}`);
    expect(edges).toContain(`__start__->${NODE_INTERPRET}`);
    expect(edges).toContain(`${NODE_INTERPRET}->${NODE_MAP}`);
    expect(edges).toContain(`${NODE_MAP}->${NODE_DIFF}`);
    expect(edges).toContain(`${NODE_DIFF}->__end__`);
    expect(edges).toHaveLength(4);
  });

  it("is the only agent graph the service defines", () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = resolve(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".ts")) files.push(full);
      }
    };
    walk(resolve(__dirname, "..", "src"));
    const definitions = files.filter((f) => /new StateGraph\(/.test(readFileSync(f, "utf8")));
    expect(definitions).toHaveLength(1);
    expect(definitions[0].endsWith("graph.ts")).toBe(true);
  });

  it("runs all three LLM steps under DRY_RUN and passes the request only inside data blocks", async () => {
    const dry = new DryRunChatModel();
    const seen: { system: string; user: string }[] = [];
    const recording = {
      invoke: async (request: { system: string; user: string }) => {
        seen.push(request);
        return dry.invoke(request);
      },
    };
    const graph = buildGraph({ model: recording, config });
    const result = await graph.invoke(initial("add underwater basket weaving"));
    expect(result.diff?.needsClarification).toBe(true);
    const steps = seen.map((r) => /^STEP:\s*(\w+)/m.exec(r.system)?.[1]);
    expect(steps).toEqual(["interpret_request", "map_interest_to_category", "build_userinput_diff"]);
    expect(seen[0].user).toContain("<request_data>\nadd underwater basket weaving\n</request_data>");
    expect(seen[0].system).not.toContain("underwater basket weaving");
  });

  it("skips the mapping call when no interest is named and the diff step needs no wording", async () => {
    const dry = new DryRunChatModel();
    const steps: string[] = [];
    const recording = {
      invoke: async (request: { system: string; user: string }) => {
        steps.push(/^STEP:\s*(\w+)/m.exec(request.system)?.[1] ?? "");
        return dry.invoke(request);
      },
    };
    const result = await buildGraph({ model: recording, config }).invoke(initial("I only have 5 hours"));
    expect(steps).toEqual(["interpret_request"]);
    expect(result.diff).toMatchObject({ needsClarification: false, totalTime: 300, affectedSteps: [] });
  });

  it("falls back to a default question when the wording step returns invalid output", async () => {
    const dry = new DryRunChatModel();
    const model = new ScriptedModel((request) =>
      request.system.includes("STEP: build_userinput_diff") ? "garbage" : "{}",
    );
    const mixed = {
      invoke: async (request: { system: string; user: string }) =>
        request.system.includes("STEP: build_userinput_diff") ? model.invoke(request) : dry.invoke(request),
    };
    const result = await buildGraph({ model: mixed, config }).invoke(initial("make it better"));
    expect(result.diff?.needsClarification).toBe(true);
    expect(result.diff?.clarifyingQuestion).toContain("How would you like to proceed?");
    expect(result.diff?.suggestedOptions.length).toBeGreaterThanOrEqual(2);
  });

  it("forces clarification when confidence is below the configured threshold", async () => {
    const low = testConfig({ DRY_RUN: "true", CONFIDENCE_THRESHOLD: "0.95" });
    const result = await buildGraph({ model: new DryRunChatModel(), config: low }).invoke(initial("add games"));
    expect(result.diff?.needsClarification).toBe(true);
    expect(result.diff?.preferencesAdded).toEqual([]);
  });

  it("combines a clarification answer with the original request", async () => {
    const result = await buildGraph({ model: new DryRunChatModel(), config }).invoke(
      initial("make it better", "add historical places"),
    );
    expect(result.diff).toMatchObject({
      needsClarification: false,
      preferencesAdded: ["Sightseeing"],
      searchTags: { Sightseeing: "historic-sites" },
    });
  });
});
