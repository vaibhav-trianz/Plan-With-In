import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_BEDROCK_MODEL, DEFAULT_BEDROCK_REGION, loadConfig } from "../src/config";
import { DryRunChatModel } from "../src/dryRunModel";
import { testConfig } from "./helpers";

describe("config", () => {
  it("applies defaults for limits and leaves the signing secret and service URLs empty", () => {
    const config = loadConfig({});
    expect(config.DRY_RUN).toBe(false);
    expect(config.SERVICE_TOKEN_SECRET).toBe("");
    expect(config.PLANWITHIN_BACKEND_URL).toBe("");
    expect(config.DATABASE_URL).toBe("");
    expect(config.LLM_MAX_ATTEMPTS).toBe(3);
    expect(config.LLM_TIMEOUT_MS).toBe(120000);
    expect(config.BACKEND_RETRIES).toBe(1);
    expect(config.BACKEND_TIMEOUT_MS).toBe(3000);
    expect(config.MAX_AGENT_STEPS).toBe(3);
    expect(DEFAULT_BEDROCK_MODEL).toBe("anthropic.claude-sonnet-5");
    expect(DEFAULT_BEDROCK_REGION).toBe("us-east-1");
  });

  it("reads the pinned model id and service URLs from the environment", () => {
    const config = testConfig({ DRY_RUN: "true", AGENTIFY_LLM_MODEL: "pinned-model", AGENTIFY_LLM_PROVIDER: "bedrock" });
    expect(config.DRY_RUN).toBe(true);
    expect(config.AGENTIFY_LLM_MODEL).toBe("pinned-model");
    expect(config.PLACE_DISCOVERY_AGENT_URL).not.toBe("");
    expect(config.REFINEMENT_ORCHESTRATOR_URL).not.toBe("");
  });

  it("rejects invalid numeric settings", () => {
    expect(() => loadConfig({ LLM_MAX_ATTEMPTS: "0" })).toThrow();
    expect(() => loadConfig({ CONFIDENCE_THRESHOLD: "2" })).toThrow();
  });

  it("ships an example configuration with no secret and no live service URL", () => {
    const example = readFileSync(resolve(__dirname, "..", ".env.example"), "utf8");
    expect(example).toMatch(/^SERVICE_TOKEN_SECRET=\s*$/m);
    expect(example).toMatch(/^AGENTIFY_LLM_MODEL=/m);
    expect(example).not.toMatch(/https?:\/\//);
  });
});

describe("dry-run chat model", () => {
  it("rejects a request that names no known step", async () => {
    await expect(new DryRunChatModel().invoke({ system: "no step", user: "" })).rejects.toThrow("unknown step");
  });

  it("answers the map step with one mapping per interest", async () => {
    const out = await new DryRunChatModel().invoke({
      system: "STEP: map_interest_to_category",
      user: '<interests_data>\n["historical","chess club"]\n</interests_data>',
    });
    expect(JSON.parse(out)).toEqual({
      mappings: [
        { interest: "historical", category: "Sightseeing", searchTag: "historic-sites" },
        { interest: "chess club", category: null, searchTag: null },
      ],
    });
  });

  it("words the clarifying question from the problems it is given", async () => {
    const out = await new DryRunChatModel().invoke({
      system: "STEP: build_userinput_diff",
      user: '<problems_data>\n["The request both adds and removes Games."]\n</problems_data>',
    });
    const parsed = JSON.parse(out) as { clarifyingQuestion: string; suggestedOptions: string[] };
    expect(parsed.clarifyingQuestion).toContain("both adds and removes Games.");
    expect(parsed.suggestedOptions).toContain("Apply only the addition");
  });
});
