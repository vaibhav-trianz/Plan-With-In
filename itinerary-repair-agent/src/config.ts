import { z } from "zod";

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/** Signing secret used only when DRY_RUN=true and no secret is supplied, so credential-free boot works. */
export const DRY_RUN_SIGNING_SECRET = "dry-run-signing-secret";

const EnvSchema = z.object({
  DRY_RUN: z.string().optional(),
  PORT: z.coerce.number().int().positive().default(8080),
  SERVICE_NAME: z.string().default("itinerary-repair-agent"),
  SERVICE_TOKEN_SIGNING_SECRET: z.string().optional(),
  PLANWITHIN_BACKEND_URL: z.string().optional(),
  PLACE_DISCOVERY_AGENT_URL: z.string().optional(),
  INTENT_AGENT_URL: z.string().optional(),
  REFINEMENT_ORCHESTRATOR_URL: z.string().optional(),
  REFINEMENT_DEADLINE_MS: z.coerce.number().int().positive().default(10000),
  PROVIDER_TIMEOUT_MS: z.coerce.number().int().positive().default(3000),
  PROVIDER_RETRY_DELAY_MS: z.coerce.number().int().min(0).default(100),
  CACHE_TTL_MS: z.coerce.number().int().positive().default(120000),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  PROMPTS_DIR: z.string().optional(),
  AGENTIFY_LLM_PROVIDER: z.string().optional(),
  AGENTIFY_LLM_MODEL: z.string().optional(),
  AGENTIFY_LLM_REGION: z.string().optional(),
  AGENTIFY_LLM_RESOURCE_NAME: z.string().optional(),
  AGENTIFY_LLM_BASE_URL: z.string().optional(),
  AGENTIFY_LLM_DEPLOYMENT: z.string().optional(),
});

export interface LlmSettings {
  provider?: string;
  model?: string;
  region?: string;
  resourceName?: string;
  baseUrl?: string;
  deployment?: string;
}

export interface AppConfig {
  dryRun: boolean;
  port: number;
  serviceName: string;
  signingSecret: string;
  planwithinBackendUrl: string;
  placeDiscoveryAgentUrl: string;
  intentAgentUrl: string;
  refinementOrchestratorUrl: string;
  refinementDeadlineMs: number;
  providerTimeoutMs: number;
  providerRetryDelayMs: number;
  cacheTtlMs: number;
  llmTimeoutMs: number;
  promptsDir: string;
  llm: LlmSettings;
}

function stripSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

/** Reads the typed configuration from an environment map; throws ConfigError on a missing required setting. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === "string" && value.trim() !== "") cleaned[key] = value.trim();
  }
  const parsed = EnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    throw new ConfigError(`Invalid configuration: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  const e = parsed.data;
  const dryRun = (e.DRY_RUN ?? "").toLowerCase() === "true";

  const signingSecret = e.SERVICE_TOKEN_SIGNING_SECRET ?? (dryRun ? DRY_RUN_SIGNING_SECRET : undefined);
  if (!signingSecret) {
    throw new ConfigError("SERVICE_TOKEN_SIGNING_SECRET is required: set the shared service token signing secret from the managed secret store");
  }

  const urls = {
    PLANWITHIN_BACKEND_URL: e.PLANWITHIN_BACKEND_URL,
    PLACE_DISCOVERY_AGENT_URL: e.PLACE_DISCOVERY_AGENT_URL,
    INTENT_AGENT_URL: e.INTENT_AGENT_URL,
    REFINEMENT_ORCHESTRATOR_URL: e.REFINEMENT_ORCHESTRATOR_URL,
  };
  if (!dryRun) {
    const missing = Object.entries(urls).filter(([, v]) => !v).map(([k]) => k);
    if (missing.length > 0) {
      throw new ConfigError(`Missing provider base URL setting(s): ${missing.join(", ")}`);
    }
  }

  return {
    dryRun,
    port: e.PORT,
    serviceName: e.SERVICE_NAME,
    signingSecret,
    planwithinBackendUrl: stripSlash(urls.PLANWITHIN_BACKEND_URL ?? ""),
    placeDiscoveryAgentUrl: stripSlash(urls.PLACE_DISCOVERY_AGENT_URL ?? ""),
    intentAgentUrl: stripSlash(urls.INTENT_AGENT_URL ?? ""),
    refinementOrchestratorUrl: stripSlash(urls.REFINEMENT_ORCHESTRATOR_URL ?? ""),
    refinementDeadlineMs: e.REFINEMENT_DEADLINE_MS,
    providerTimeoutMs: e.PROVIDER_TIMEOUT_MS,
    providerRetryDelayMs: e.PROVIDER_RETRY_DELAY_MS,
    cacheTtlMs: e.CACHE_TTL_MS,
    llmTimeoutMs: e.LLM_TIMEOUT_MS,
    promptsDir: e.PROMPTS_DIR ?? "prompts",
    llm: {
      provider: e.AGENTIFY_LLM_PROVIDER,
      model: e.AGENTIFY_LLM_MODEL,
      region: e.AGENTIFY_LLM_REGION,
      resourceName: e.AGENTIFY_LLM_RESOURCE_NAME,
      baseUrl: e.AGENTIFY_LLM_BASE_URL,
      deployment: e.AGENTIFY_LLM_DEPLOYMENT,
    },
  };
}
