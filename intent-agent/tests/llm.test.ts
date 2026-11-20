const mockInvoke = jest.fn();
const mockCtor = jest.fn();

jest.mock("@langchain/aws", () => ({
  ChatBedrockConverse: class {
    constructor(fields: Record<string, unknown>) {
      mockCtor(fields);
    }
    invoke(messages: unknown): Promise<unknown> {
      return mockInvoke(messages);
    }
  },
}));

import { z } from "zod";
import { DryRunChatModel } from "../src/dryRunModel";
import {
  createChatModel,
  FallbackChatModel,
  invokeStructured,
  resolveModelSettings,
} from "../src/llm";
import { testConfig, ScriptedModel } from "./helpers";

beforeEach(() => {
  mockInvoke.mockReset();
  mockCtor.mockReset();
});

describe("model settings", () => {
  it("reads the pinned model id and region from configuration", () => {
    const config = testConfig({
      DRY_RUN: "false",
      AGENTIFY_LLM_PROVIDER: "bedrock",
      AGENTIFY_LLM_MODEL: "pinned-model-id-from-config",
      AGENTIFY_LLM_REGION: "eu-west-1",
    });
    expect(resolveModelSettings(config)).toEqual({
      provider: "bedrock",
      model: "pinned-model-id-from-config",
      region: "eu-west-1",
    });
  });

  it("falls back to the Bedrock default when provider or model is blank", () => {
    const config = testConfig({ DRY_RUN: "false" });
    expect(resolveModelSettings(config)).toEqual({
      provider: "bedrock",
      model: "anthropic.claude-sonnet-5",
      region: "us-east-1",
    });
  });
});

describe("createChatModel", () => {
  it("returns the deterministic model under DRY_RUN without constructing a client", () => {
    const model = createChatModel(testConfig({ DRY_RUN: "true" }));
    expect(model).toBeInstanceOf(DryRunChatModel);
    expect(mockCtor).not.toHaveBeenCalled();
  });

  it("calls the Bedrock client with the configured model when DRY_RUN=false", async () => {
    mockInvoke.mockResolvedValue({ content: [{ type: "text", text: '{"ok":true}' }] });
    const config = testConfig({
      DRY_RUN: "false",
      AGENTIFY_LLM_PROVIDER: "bedrock",
      AGENTIFY_LLM_MODEL: "pinned-model-id-from-config",
      LLM_MAX_TOKENS: "512",
    });
    const model = createChatModel(config);
    const out = await model.invoke({ system: "sys", user: "usr" });
    expect(out).toBe('{"ok":true}');
    expect(mockCtor).toHaveBeenCalledWith(
      expect.objectContaining({ model: "pinned-model-id-from-config", maxTokens: 512, temperature: 0 }),
    );
    const messages = mockInvoke.mock.calls[0][0] as { content: string }[];
    expect(messages.map((m) => m.content)).toEqual(["sys", "usr"]);
  });

  it("uses the default Bedrock model when the configured one fails", async () => {
    mockInvoke.mockRejectedValueOnce(new Error("no access")).mockResolvedValueOnce({ content: "fallback text" });
    const config = testConfig({
      DRY_RUN: "false",
      AGENTIFY_LLM_PROVIDER: "bedrock",
      AGENTIFY_LLM_MODEL: "pinned-model-id-from-config",
    });
    const model = createChatModel(config);
    expect(await model.invoke({ system: "s", user: "u" })).toBe("fallback text");
    expect(mockCtor).toHaveBeenCalledTimes(2);
    expect(mockCtor).toHaveBeenLastCalledWith(
      expect.objectContaining({ model: "anthropic.claude-sonnet-5", region: "us-east-1" }),
    );
  });

  it("wraps a primary and fallback model", async () => {
    const failing = new ScriptedModel(() => {
      throw new Error("boom");
    });
    const ok = new ScriptedModel(() => "fine");
    expect(await new FallbackChatModel(failing, ok).invoke({ system: "s", user: "u" })).toBe("fine");
  });
});

describe("invokeStructured", () => {
  const schema = z.object({ value: z.number() }).strict();
  const request = { system: "s", user: "u" };

  it("accepts valid JSON, including fenced output", async () => {
    const config = testConfig({ DRY_RUN: "true" });
    const model = new ScriptedModel(() => '```json\n{"value": 3}\n```');
    expect(await invokeStructured(model, config, schema, request)).toEqual({ ok: true, data: { value: 3 } });
  });

  it("retries invalid output and succeeds on a later attempt", async () => {
    const config = testConfig({ DRY_RUN: "true" });
    let n = 0;
    const model = new ScriptedModel(() => (++n < 3 ? '{"value": "bad"}' : '{"value": 1}'));
    expect(await invokeStructured(model, config, schema, request)).toEqual({ ok: true, data: { value: 1 } });
    expect(model.requests).toHaveLength(3);
  });

  it("gives up after three invalid attempts", async () => {
    const config = testConfig({ DRY_RUN: "true" });
    const model = new ScriptedModel(() => "no json here");
    expect(await invokeStructured(model, config, schema, request)).toEqual({ ok: false });
    expect(model.requests).toHaveLength(3);
  });

  it("treats provider errors as failed attempts", async () => {
    const config = testConfig({ DRY_RUN: "true", LLM_MAX_ATTEMPTS: "2" });
    const model = new ScriptedModel(() => {
      throw new Error("throttled");
    });
    expect(await invokeStructured(model, config, schema, request)).toEqual({ ok: false });
    expect(model.requests).toHaveLength(2);
  });

  it("stops at the overall time limit", async () => {
    const config = testConfig({ DRY_RUN: "true", LLM_TIMEOUT_MS: "20" });
    const slow: { invoke: () => Promise<string> } = { invoke: () => new Promise(() => undefined) };
    expect(await invokeStructured(slow, config, schema, request)).toEqual({ ok: false });
  });
});
