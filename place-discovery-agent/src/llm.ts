import { ChatBedrockConverse } from '@langchain/aws';
import { AIMessage, BaseMessage } from '@langchain/core/messages';
import { ChatOpenAI } from '@langchain/openai';
import { Config } from './config';
import { Logger } from './types';

/** The one capability the scope planner needs from a chat model. */
export interface ScopeModel {
  invoke(messages: BaseMessage[]): Promise<{ content: unknown }>;
}

export const FALLBACK_BEDROCK_REGION = 'us-east-1';
export const FALLBACK_BEDROCK_MODEL = 'anthropic.claude-sonnet-5';

/**
 * Deterministic stand-in used under DRY_RUN: reads the planner's JSON context from the last
 * message and proposes a search for every candidate interest and a reuse for every other previous one.
 */
export class DryRunScopeModel implements ScopeModel {
  async invoke(messages: BaseMessage[]): Promise<{ content: unknown }> {
    const last = messages[messages.length - 1];
    const text = typeof last?.content === 'string' ? last.content : '';
    let context: { candidates?: unknown; previous?: unknown } = {};
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === 'object' && parsed !== null) context = parsed as typeof context;
    } catch {
      context = {};
    }
    const actions: Array<{ tool: string; preference: string; searchTag?: string }> = [];
    const searched = new Set<string>();
    if (Array.isArray(context.candidates)) {
      for (const candidate of context.candidates) {
        if (typeof candidate === 'object' && candidate !== null) {
          const entry = candidate as { preference?: unknown; searchTag?: unknown };
          if (typeof entry.preference === 'string') {
            searched.add(entry.preference);
            actions.push({
              tool: 'search_places',
              preference: entry.preference,
              searchTag: typeof entry.searchTag === 'string' ? entry.searchTag : undefined,
            });
          }
        }
      }
    }
    if (Array.isArray(context.previous)) {
      for (const item of context.previous) {
        if (typeof item === 'object' && item !== null) {
          const entry = item as { preference?: unknown };
          if (typeof entry.preference === 'string' && !searched.has(entry.preference)) {
            actions.push({ tool: 'reuse_places', preference: entry.preference });
          }
        }
      }
    }
    return new AIMessage({ content: JSON.stringify({ actions }) });
  }
}

function buildBedrockModel(model: string, region: string, maxTokens: number): ScopeModel {
  const chat = new ChatBedrockConverse({ model, region, maxTokens, temperature: 0 });
  return { invoke: (messages) => chat.invoke(messages) };
}

function buildConfiguredModel(config: Config): ScopeModel {
  const { provider, model, region, baseUrl } = config.llm;
  if (!provider || !model) {
    throw new Error('no runtime LLM configured');
  }
  const kind = provider.toLowerCase();
  if (kind === 'bedrock') {
    return buildBedrockModel(model, region ?? FALLBACK_BEDROCK_REGION, config.maxModelTokens);
  }
  if (kind === 'openai') {
    const chat = new ChatOpenAI({
      model,
      maxTokens: config.maxModelTokens,
      temperature: 0,
      configuration: baseUrl ? { baseURL: baseUrl } : undefined,
    });
    return { invoke: (messages) => chat.invoke(messages) };
  }
  throw new Error(`unsupported LLM provider: ${kind}`);
}

export interface ModelFactories {
  configured?: (config: Config) => ScopeModel;
  fallback?: (config: Config) => ScopeModel;
}

/** Uses the configured provider and, on any failure, the Bedrock instance-role fallback. */
class FallbackScopeModel implements ScopeModel {
  constructor(
    private readonly config: Config,
    private readonly logger: Logger,
    private readonly factories: ModelFactories,
  ) {}

  async invoke(messages: BaseMessage[]): Promise<{ content: unknown }> {
    const configured = this.factories.configured ?? buildConfiguredModel;
    try {
      return await configured(this.config).invoke(messages);
    } catch (error) {
      this.logger.warn('configured LLM failed, using Bedrock fallback', {
        reason: error instanceof Error ? error.message : 'unknown',
      });
    }
    const fallback =
      this.factories.fallback ??
      ((config: Config) => buildBedrockModel(FALLBACK_BEDROCK_MODEL, FALLBACK_BEDROCK_REGION, config.maxModelTokens));
    return fallback(this.config).invoke(messages);
  }
}

/** Lazy factory: no chat client is built until the first invoke, and DRY_RUN never builds one. */
export function createChatModel(config: Config, logger: Logger, factories: ModelFactories = {}): ScopeModel {
  if (config.dryRun) return new DryRunScopeModel();
  return new FallbackScopeModel(config, logger, factories);
}
