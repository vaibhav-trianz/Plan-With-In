import { ChatBedrockConverse } from "@langchain/aws";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { z } from "zod";
import { DEFAULT_BEDROCK_MODEL, DEFAULT_BEDROCK_REGION, type Config } from "./config";
import { DryRunChatModel } from "./dryRunModel";
import { logger } from "./logger";

export interface ChatRequest {
  system: string;
  user: string;
}

/** The only model surface the graph nodes use. No tools can be bound to it. */
export interface ChatModel {
  invoke(request: ChatRequest): Promise<string>;
}

export interface ModelSettings {
  provider: string;
  model: string;
  region: string;
}

/** Resolves the pinned model settings from configuration; blank values select the Bedrock default. */
export function resolveModelSettings(config: Config): ModelSettings {
  const provider = config.AGENTIFY_LLM_PROVIDER.toLowerCase();
  const configured = (provider === "bedrock" || provider === "aws") && config.AGENTIFY_LLM_MODEL !== "";
  if (!configured) {
    return { provider: "bedrock", model: DEFAULT_BEDROCK_MODEL, region: DEFAULT_BEDROCK_REGION };
  }
  return {
    provider: "bedrock",
    model: config.AGENTIFY_LLM_MODEL,
    region: config.AGENTIFY_LLM_REGION || DEFAULT_BEDROCK_REGION,
  };
}

function contentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (typeof part === "object" && part !== null && "text" in part && typeof part.text === "string") {
          return part.text;
        }
        return "";
      })
      .join("");
  }
  return "";
}

class BedrockChatModel implements ChatModel {
  private readonly client: ChatBedrockConverse;

  constructor(settings: ModelSettings, maxTokens: number) {
    this.client = new ChatBedrockConverse({
      model: settings.model,
      region: settings.region,
      maxTokens,
      temperature: 0,
    });
  }

  async invoke(request: ChatRequest): Promise<string> {
    const result = await this.client.invoke([new SystemMessage(request.system), new HumanMessage(request.user)]);
    return contentToText(result.content);
  }
}

/** Tries the configured model first and the Bedrock default when it fails for any reason. */
export class FallbackChatModel implements ChatModel {
  constructor(
    private readonly primary: ChatModel,
    private readonly fallback: ChatModel,
  ) {}

  async invoke(request: ChatRequest): Promise<string> {
    try {
      return await this.primary.invoke(request);
    } catch {
      logger.warn("llm_primary_failed_using_default");
      return this.fallback.invoke(request);
    }
  }
}

/** Lazily builds the chat model. Nothing is constructed at import time; no tools are ever bound. */
export function createChatModel(config: Config): ChatModel {
  if (config.DRY_RUN) return new DryRunChatModel();
  const settings = resolveModelSettings(config);
  const defaults: ModelSettings = {
    provider: "bedrock",
    model: DEFAULT_BEDROCK_MODEL,
    region: DEFAULT_BEDROCK_REGION,
  };
  const primary = new BedrockChatModel(settings, config.LLM_MAX_TOKENS);
  if (settings.model === defaults.model && settings.region === defaults.region) return primary;
  return new FallbackChatModel(primary, new BedrockChatModel(defaults, config.LLM_MAX_TOKENS));
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const body = (fenced ? fenced[1] : text).trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in model output");
  return JSON.parse(body.slice(start, end + 1));
}

export type StructuredResult<T> = { ok: true; data: T } | { ok: false };

/**
 * Calls the model and validates its output against a strict schema. Invalid output or a provider error is
 * retried with exponential backoff up to LLM_MAX_ATTEMPTS, within the overall LLM_TIMEOUT_MS limit.
 */
export async function invokeStructured<T>(
  model: ChatModel,
  config: Config,
  schema: z.ZodType<T>,
  request: ChatRequest,
): Promise<StructuredResult<T>> {
  const deadline = Date.now() + config.LLM_TIMEOUT_MS;
  for (let attempt = 1; attempt <= config.LLM_MAX_ATTEMPTS; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    let timer: NodeJS.Timeout | undefined;
    try {
      const raw = await Promise.race([
        model.invoke(request),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("model call timed out")), remaining);
        }),
      ]);
      const parsed = schema.safeParse(extractJson(raw));
      if (parsed.success) return { ok: true, data: parsed.data };
      logger.warn("llm_output_invalid", { attempt });
    } catch {
      logger.warn("llm_call_failed", { attempt });
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (attempt < config.LLM_MAX_ATTEMPTS) {
      await sleep(Math.min(config.LLM_BACKOFF_BASE_MS * 2 ** (attempt - 1), Math.max(0, deadline - Date.now())));
    }
  }
  return { ok: false };
}
