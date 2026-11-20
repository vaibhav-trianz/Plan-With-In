import { Deadline } from "../src/deadline";
import { TtlCache } from "../src/cache";
import { ConfigError, DRY_RUN_SIGNING_SECRET, loadConfig } from "../src/config";
import { BEDROCK_FALLBACK, DryRunChatModel, createChatModel } from "../src/llm";
import type { BedrockSettings, ChatMessage } from "../src/llm";
import { consoleLogger } from "../src/logger";
import { testConfig } from "./helpers";

const base = {
  SERVICE_TOKEN_SIGNING_SECRET: "s3cret-for-tests",
  PLANWITHIN_BACKEND_URL: "http://planwithin-backend.test/",
  PLACE_DISCOVERY_AGENT_URL: "http://place-discovery-agent.test",
  INTENT_AGENT_URL: "http://intent-agent.test",
  REFINEMENT_ORCHESTRATOR_URL: "http://refinement-orchestrator.test",
};

describe("configuration", () => {
  it("reads typed settings and defaults the deadline to 10 seconds", () => {
    const cfg = loadConfig({ ...base });
    expect(cfg.dryRun).toBe(false);
    expect(cfg.refinementDeadlineMs).toBe(10000);
    expect(cfg.port).toBe(8080);
    expect(cfg.planwithinBackendUrl).toBe("http://planwithin-backend.test");
    expect(cfg.promptsDir).toBe("prompts");
  });

  it("fails fast with a clear error when the signing secret is missing", () => {
    const rest: Record<string, string> = { ...base };
    delete rest["SERVICE_TOKEN_SIGNING_SECRET"];
    expect(() => loadConfig(rest)).toThrow(ConfigError);
    expect(() => loadConfig(rest)).toThrow(/SERVICE_TOKEN_SIGNING_SECRET/);
  });

  it("fails fast when a provider base URL is missing outside dry run", () => {
    const rest: Record<string, string> = { ...base };
    delete rest["INTENT_AGENT_URL"];
    expect(() => loadConfig(rest)).toThrow(/INTENT_AGENT_URL/);
  });

  it("boots in dry run without credentials or provider URLs", () => {
    const cfg = loadConfig({ DRY_RUN: "true" });
    expect(cfg.dryRun).toBe(true);
    expect(cfg.signingSecret).toBe(DRY_RUN_SIGNING_SECRET);
  });

  it("does not use the dry-run secret when DRY_RUN is off", () => {
    expect(() => loadConfig({ DRY_RUN: "false" })).toThrow(ConfigError);
  });

  it("rejects a malformed number", () => {
    expect(() => loadConfig({ ...base, PORT: "not-a-number" })).toThrow(ConfigError);
  });

  it("treats blank values as unset and reads the model settings", () => {
    const cfg = loadConfig({ ...base, AGENTIFY_LLM_PROVIDER: "  ", AGENTIFY_LLM_MODEL: "m1", AGENTIFY_LLM_REGION: "eu-west-1" });
    expect(cfg.llm.provider).toBeUndefined();
    expect(cfg.llm.model).toBe("m1");
    expect(cfg.llm.region).toBe("eu-west-1");
  });
});

describe("chat model factory", () => {
  const messages: ChatMessage[] = [{ role: "user", content: "rank" }];

  it("returns the canned responder in dry run and contacts nothing", async () => {
    const model = createChatModel(loadConfig({ DRY_RUN: "true" }), async () => {
      throw new Error("must not be built");
    });
    expect(model).toBeInstanceOf(DryRunChatModel);
    await expect(model.invoke(messages)).resolves.toContain("ranking");
  });

  it("builds nothing until the first invoke", async () => {
    const built: BedrockSettings[] = [];
    const model = createChatModel(testConfig(), async (s) => {
      built.push(s);
      return { invoke: async () => "ok" };
    });
    expect(built).toHaveLength(0);
    await model.invoke(messages);
    expect(built).toEqual([BEDROCK_FALLBACK]);
  });

  it("uses Bedrock us-east-1 and anthropic.claude-sonnet-5 when the provider is blank", () => {
    expect(BEDROCK_FALLBACK).toEqual({ model: "anthropic.claude-sonnet-5", region: "us-east-1" });
  });

  it("uses the configured Bedrock model and region when they are set", async () => {
    const built: BedrockSettings[] = [];
    const cfg = testConfig({ AGENTIFY_LLM_PROVIDER: "bedrock", AGENTIFY_LLM_MODEL: "custom-model", AGENTIFY_LLM_REGION: "eu-west-1" });
    const model = createChatModel(cfg, async (s) => {
      built.push(s);
      return { invoke: async () => "configured answer" };
    });
    await expect(model.invoke(messages)).resolves.toBe("configured answer");
    expect(built).toEqual([{ model: "custom-model", region: "eu-west-1" }]);
  });

  it("falls back to the Bedrock default when the configured model fails", async () => {
    const built: BedrockSettings[] = [];
    const cfg = testConfig({ AGENTIFY_LLM_PROVIDER: "bedrock", AGENTIFY_LLM_MODEL: "custom-model" });
    const model = createChatModel(cfg, async (s) => {
      built.push(s);
      if (s.model === "custom-model") throw new Error("no credentials");
      return { invoke: async () => "fallback answer" };
    });
    await expect(model.invoke(messages)).resolves.toBe("fallback answer");
    expect(built.map((b) => b.model)).toEqual(["custom-model", BEDROCK_FALLBACK.model]);
    expect(built[0].region).toBe("us-east-1");
  });

  it("falls back when the provider is not supported", async () => {
    const built: BedrockSettings[] = [];
    const cfg = testConfig({ AGENTIFY_LLM_PROVIDER: "other-vendor", AGENTIFY_LLM_MODEL: "x" });
    const model = createChatModel(cfg, async (s) => {
      built.push(s);
      return { invoke: async () => "ok" };
    });
    await model.invoke(messages);
    expect(built).toEqual([BEDROCK_FALLBACK]);
  });

  it("rejects when even the Bedrock default fails so the advisor can use the fixed ranking", async () => {
    const model = createChatModel(testConfig(), async () => {
      throw new Error("down");
    });
    await expect(model.invoke(messages)).rejects.toThrow("down");
  });
});

describe("support types", () => {
  it("expires cache entries after their lifetime", () => {
    let now = 1000;
    const cache = new TtlCache<string>(50, () => now);
    cache.set("a", "x");
    expect(cache.get("a")).toBe("x");
    expect(cache.size()).toBe(1);
    now += 50;
    expect(cache.get("a")).toBeUndefined();
    expect(cache.size()).toBe(0);
    cache.set("b", "y");
    cache.delete("b");
    expect(cache.get("b")).toBeUndefined();
  });

  it("reports the time left of the shared deadline", () => {
    let now = 0;
    const deadline = new Deadline(100, () => now);
    expect(deadline.remainingMs()).toBe(100);
    expect(deadline.expired()).toBe(false);
    now = 150;
    expect(deadline.remainingMs()).toBe(0);
    expect(deadline.expired()).toBe(true);
  });

  it("writes structured log lines to stdout and errors to stderr", () => {
    const out = jest.spyOn(process.stdout, "write").mockImplementation(() => true);
    const err = jest.spyOn(process.stderr, "write").mockImplementation(() => true);
    consoleLogger.info("hello", { refinementId: "r1" });
    consoleLogger.warn("careful");
    consoleLogger.error("broken", { reason: "x" });
    const lines = out.mock.calls.map((c) => JSON.parse(String(c[0])) as { level: string; event: string });
    expect(lines.map((l) => l.level)).toEqual(["info", "warn"]);
    expect(JSON.parse(String(err.mock.calls[0][0])).event).toBe("broken");
    out.mockRestore();
    err.mockRestore();
  });
});
