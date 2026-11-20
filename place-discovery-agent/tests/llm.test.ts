import { AIMessage, HumanMessage } from '@langchain/core/messages';
import { DryRunScopeModel, FALLBACK_BEDROCK_MODEL, FALLBACK_BEDROCK_REGION, ScopeModel, createChatModel } from '../src/llm';
import { loadConfig } from '../src/config';
import { recordingLogger, silentLogger, testConfig, testEnv } from './helpers';

describe('createChatModel', () => {
  it('returns the deterministic stand-in under DRY_RUN', async () => {
    const config = loadConfig(testEnv({ DRY_RUN: 'true' }));
    const model = createChatModel(config, silentLogger);
    expect(model).toBeInstanceOf(DryRunScopeModel);

    const context = {
      previous: [{ preference: 'Eating' }, { preference: 'Peace' }, 'junk'],
      candidates: [{ preference: 'Games', searchTag: 'board games' }, { preference: 5 }, 'junk'],
    };
    const first = await model.invoke([new HumanMessage(JSON.stringify(context))]);
    const second = await model.invoke([new HumanMessage(JSON.stringify(context))]);
    expect(first.content).toBe(second.content);
    expect(JSON.parse(String(first.content))).toEqual({
      actions: [
        { tool: 'search_places', preference: 'Games', searchTag: 'board games' },
        { tool: 'reuse_places', preference: 'Eating' },
        { tool: 'reuse_places', preference: 'Peace' },
      ],
    });
  });

  it('answers with no actions when the context is not JSON', async () => {
    const reply = await new DryRunScopeModel().invoke([new HumanMessage('not json')]);
    expect(JSON.parse(String(reply.content))).toEqual({ actions: [] });
  });

  it('uses the configured provider when DRY_RUN=false and the call works', async () => {
    const config = testConfig({ AGENTIFY_LLM_PROVIDER: 'bedrock', AGENTIFY_LLM_MODEL: 'global.anthropic.claude-sonnet-5-5' });
    const seen: string[] = [];
    const configured: ScopeModel = {
      invoke: async () => new AIMessage({ content: '{"actions":[]}' }),
    };
    const model = createChatModel(config, silentLogger, {
      configured: (cfg) => {
        seen.push(`${cfg.llm.provider}/${cfg.llm.model}`);
        return configured;
      },
      fallback: () => {
        throw new Error('fallback must not be used');
      },
    });
    const reply = await model.invoke([new HumanMessage('{}')]);
    expect(reply.content).toBe('{"actions":[]}');
    expect(seen).toEqual(['bedrock/global.anthropic.claude-sonnet-5-5']);
  });

  it('falls back to Bedrock when the configured provider fails', async () => {
    const { logger, records } = recordingLogger();
    const config = testConfig({ AGENTIFY_LLM_PROVIDER: 'openai', AGENTIFY_LLM_MODEL: 'some-model' });
    const model = createChatModel(config, logger, {
      configured: () => ({
        invoke: async () => {
          throw new Error('credentials missing');
        },
      }),
      fallback: () => ({ invoke: async () => new AIMessage({ content: 'from fallback' }) }),
    });
    const reply = await model.invoke([new HumanMessage('{}')]);
    expect(reply.content).toBe('from fallback');
    expect(records.some((record) => record.message.includes('Bedrock fallback'))).toBe(true);
  });

  it('falls back when no provider is configured, without building any client at creation', async () => {
    const config = testConfig();
    const model = createChatModel(config, silentLogger, {
      fallback: () => ({ invoke: async () => ({ content: 'fallback ok' }) }),
    });
    await expect(model.invoke([new HumanMessage('{}')])).resolves.toEqual({ content: 'fallback ok' });
  });

  it('pins the Bedrock fallback region and model', () => {
    expect(FALLBACK_BEDROCK_REGION).toBe('us-east-1');
    expect(FALLBACK_BEDROCK_MODEL).toBe('anthropic.claude-sonnet-5');
  });

  it('rejects an unsupported provider and then uses the fallback', async () => {
    const config = testConfig({ AGENTIFY_LLM_PROVIDER: 'mystery', AGENTIFY_LLM_MODEL: 'm' });
    const model = createChatModel(config, silentLogger, {
      fallback: () => ({ invoke: async () => ({ content: 'fallback ok' }) }),
    });
    await expect(model.invoke([new HumanMessage('{}')])).resolves.toEqual({ content: 'fallback ok' });
  });
});
