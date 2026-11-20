import { z } from 'zod';
import { ConfigError } from './errors';

const optionalText = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().optional(),
);

const positiveInt = (fallback: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.coerce.number().int().positive().default(fallback),
  );

const EnvSchema = z.object({
  DRY_RUN: optionalText,
  PORT: positiveInt(8080),
  DATABASE_URL: optionalText,
  SERVICE_SIGNING_SECRET: optionalText,
  PLANWITHIN_BACKEND_URL: optionalText,
  INTENT_AGENT_URL: optionalText,
  REFINEMENT_ORCHESTRATOR_URL: optionalText,
  ITINERARY_REPAIR_AGENT_URL: optionalText,
  SEARCH_TIMEOUT_MS: positiveInt(4000),
  REFINEMENT_DEADLINE_MS: positiveInt(10000),
  INFRA_TIMEOUT_MS: positiveInt(30000),
  RETRY_BASE_MS: positiveInt(500),
  MAX_MODEL_TOKENS: positiveInt(1024),
  AGENTIFY_LLM_PROVIDER: optionalText,
  AGENTIFY_LLM_MODEL: optionalText,
  AGENTIFY_LLM_REGION: optionalText,
  AGENTIFY_LLM_BASE_URL: optionalText,
});

export interface LlmSettings {
  provider?: string;
  model?: string;
  region?: string;
  baseUrl?: string;
}

export interface Config {
  dryRun: boolean;
  port: number;
  databaseUrl?: string;
  signingSecret?: string;
  planwithinBackendUrl: string;
  intentAgentUrl: string;
  refinementOrchestratorUrl: string;
  itineraryRepairAgentUrl: string;
  searchTimeoutMs: number;
  refinementDeadlineMs: number;
  infraTimeoutMs: number;
  retryBaseMs: number;
  maxModelTokens: number;
  llm: LlmSettings;
}

function stripTrailingSlash(url: string | undefined): string {
  return (url ?? '').replace(/\/+$/, '');
}

/**
 * Reads and validates the environment. Outside DRY_RUN the signing secret and the
 * dependency URLs are mandatory, so a misconfigured deployment fails at start-up.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(`invalid configuration: ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  }
  const values = parsed.data;
  const dryRun = (values.DRY_RUN ?? '').toLowerCase() === 'true';

  if (!dryRun) {
    const missing: string[] = [];
    if (!values.SERVICE_SIGNING_SECRET) missing.push('SERVICE_SIGNING_SECRET');
    if (!values.PLANWITHIN_BACKEND_URL) missing.push('PLANWITHIN_BACKEND_URL');
    if (!values.INTENT_AGENT_URL) missing.push('INTENT_AGENT_URL');
    if (!values.REFINEMENT_ORCHESTRATOR_URL) missing.push('REFINEMENT_ORCHESTRATOR_URL');
    if (!values.ITINERARY_REPAIR_AGENT_URL) missing.push('ITINERARY_REPAIR_AGENT_URL');
    if (missing.length > 0) {
      throw new ConfigError(`missing required settings: ${missing.join(', ')}`);
    }
  }

  return {
    dryRun,
    port: values.PORT,
    databaseUrl: values.DATABASE_URL,
    signingSecret: values.SERVICE_SIGNING_SECRET,
    planwithinBackendUrl: stripTrailingSlash(values.PLANWITHIN_BACKEND_URL),
    intentAgentUrl: stripTrailingSlash(values.INTENT_AGENT_URL),
    refinementOrchestratorUrl: stripTrailingSlash(values.REFINEMENT_ORCHESTRATOR_URL),
    itineraryRepairAgentUrl: stripTrailingSlash(values.ITINERARY_REPAIR_AGENT_URL),
    searchTimeoutMs: values.SEARCH_TIMEOUT_MS,
    refinementDeadlineMs: values.REFINEMENT_DEADLINE_MS,
    infraTimeoutMs: values.INFRA_TIMEOUT_MS,
    retryBaseMs: values.RETRY_BASE_MS,
    maxModelTokens: values.MAX_MODEL_TOKENS,
    llm: {
      provider: values.AGENTIFY_LLM_PROVIDER,
      model: values.AGENTIFY_LLM_MODEL,
      region: values.AGENTIFY_LLM_REGION,
      baseUrl: values.AGENTIFY_LLM_BASE_URL,
    },
  };
}
