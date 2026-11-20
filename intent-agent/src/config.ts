import { z } from "zod";

const boolish = z
  .string()
  .optional()
  .transform((v) => (v ?? "").trim().toLowerCase() === "true");

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v ?? "").trim());

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(8080),
  DRY_RUN: boolish,
  SERVICE_TOKEN_SECRET: optionalString,
  PLANWITHIN_BACKEND_URL: optionalString,
  PLACE_DISCOVERY_AGENT_URL: optionalString,
  REFINEMENT_ORCHESTRATOR_URL: optionalString,
  DATABASE_URL: optionalString,
  AGENTIFY_LLM_PROVIDER: optionalString,
  AGENTIFY_LLM_MODEL: optionalString,
  AGENTIFY_LLM_REGION: optionalString,
  AGENTIFY_LLM_RESOURCE_NAME: optionalString,
  AGENTIFY_LLM_BASE_URL: optionalString,
  AGENTIFY_LLM_DEPLOYMENT: optionalString,
  LLM_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  LLM_MAX_TOKENS: z.coerce.number().int().min(64).default(1024),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1).default(120000),
  LLM_BACKOFF_BASE_MS: z.coerce.number().int().min(0).default(500),
  BACKEND_TIMEOUT_MS: z.coerce.number().int().min(1).default(3000),
  BACKEND_RETRIES: z.coerce.number().int().min(0).max(5).default(1),
  CONFIDENCE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.6),
  MAX_AGENT_STEPS: z.coerce.number().int().min(1).default(3),
});

export type Config = z.infer<typeof EnvSchema>;

/** Reads and validates settings from the given environment (defaults to process.env). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return EnvSchema.parse(env);
}

export const DEFAULT_BEDROCK_MODEL = "anthropic.claude-sonnet-5";
export const DEFAULT_BEDROCK_REGION = "us-east-1";
