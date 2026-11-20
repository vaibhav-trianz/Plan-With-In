import type { AppConfig } from "./config";

export interface ChatMessage {
  role: "system" | "user";
  content: string;
}

/** Minimal chat interface the advisor needs; returns the model's text. */
export interface ChatModel {
  invoke(messages: ChatMessage[]): Promise<string>;
}

export interface BedrockSettings {
  model: string;
  region: string;
}

export type BedrockFactory = (settings: BedrockSettings) => Promise<ChatModel>;

/** Bedrock settings used when the configured provider is blank, unsupported or fails. */
export const BEDROCK_FALLBACK: BedrockSettings = { model: "anthropic.claude-sonnet-5", region: "us-east-1" };

function contentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string") return (part as { text: string }).text;
        return "";
      })
      .join("");
  }
  return "";
}

/** Bedrock chat model loaded on first use; credentials come from the instance role. */
export const defaultBedrockFactory: BedrockFactory = async (settings) => {
  const { ChatBedrockConverse } = await import("@langchain/aws");
  const { HumanMessage, SystemMessage } = await import("@langchain/core/messages");
  const model = new ChatBedrockConverse({ model: settings.model, region: settings.region, temperature: 0, maxTokens: 600 });
  return {
    invoke: async (messages) => {
      const result = await model.invoke(messages.map((m) => (m.role === "system" ? new SystemMessage(m.content) : new HumanMessage(m.content))));
      return contentToText(result.content);
    },
  };
};

/** Deterministic responder: keeps the removable steps in the order they were listed. */
export class DryRunChatModel implements ChatModel {
  async invoke(messages: ChatMessage[]): Promise<string> {
    const user = messages.find((m) => m.role === "user")?.content ?? "";
    const block = /<data>([\s\S]*?)<\/data>/.exec(user);
    let ids: string[] = [];
    if (block) {
      try {
        const data = JSON.parse(block[1]) as { removableSteps?: Array<{ id?: unknown }> };
        ids = (data.removableSteps ?? []).map((s) => String(s.id));
      } catch {
        ids = [];
      }
    }
    return JSON.stringify({ ranking: ids, message: "I dropped the steps that fit your new limits least." });
  }
}

class ConfiguredChatModel implements ChatModel {
  constructor(private readonly config: AppConfig, private readonly factory: BedrockFactory) {}

  async invoke(messages: ChatMessage[]): Promise<string> {
    const { provider, model, region } = this.config.llm;
    if (provider && provider.toLowerCase() === "bedrock" && model) {
      try {
        const primary = await this.factory({ model, region: region ?? BEDROCK_FALLBACK.region });
        return await primary.invoke(messages);
      } catch {
        // The configured model failed; the Bedrock default below answers instead.
      }
    }
    const fallback = await this.factory(BEDROCK_FALLBACK);
    return fallback.invoke(messages);
  }
}

/** Lazy factory: nothing is built or contacted until the first invoke. DRY_RUN returns the canned responder. */
export function createChatModel(config: AppConfig, factory: BedrockFactory = defaultBedrockFactory): ChatModel {
  if (config.dryRun) return new DryRunChatModel();
  return new ConfiguredChatModel(config, factory);
}
