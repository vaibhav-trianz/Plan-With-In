import { z } from 'zod';

/** Thrown when required settings are absent or malformed; the process refuses to start. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

const boolish = z
  .string()
  .optional()
  .transform((v) => (v ?? '').trim().toLowerCase() === 'true');

const positiveInt = (fallback: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === '' ? fallback : Number(v)))
    .pipe(z.number().int().positive());

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? undefined : v.trim()));

const EnvSchema = z.object({
  DRY_RUN: boolish,
  PORT: positiveInt(8080),
  SERVICE_TOKEN_SIGNING_KEY: optionalString,
  REDIS_URL: optionalString,
  REFINEMENT_TIME_LIMIT_MS: positiveInt(9000),
  PER_CALL_TIMEOUT_MS: positiveInt(2500),
  RUN_TTL_SECONDS: positiveInt(300),
  INTENT_AGENT_URL: optionalString,
  ITINERARY_REPAIR_AGENT_URL: optionalString,
  PLACE_DISCOVERY_AGENT_URL: optionalString,
  PLANWITHIN_BACKEND_URL: optionalString,
});

export interface DependencyUrls {
  intentAgent: string;
  itineraryRepairAgent: string;
  placeDiscoveryAgent: string;
  planwithinBackend: string;
}

export interface Config {
  dryRun: boolean;
  port: number;
  signingKey: string | undefined;
  redisUrl: string | undefined;
  timeLimitMs: number;
  perCallTimeoutMs: number;
  runTtlSeconds: number;
  urls: DependencyUrls;
}

const stripTrailingSlash = (url: string): string => url.replace(/\/+$/, '');

/**
 * Reads and validates settings from the environment. Outside DRY_RUN the shared
 * signing setting and every dependency base URL are mandatory, so a misconfigured
 * deployment fails at startup instead of on the first outbound call.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new ConfigError(`invalid settings: ${detail}`);
  }
  const e = parsed.data;
  const dryRun = e.DRY_RUN;

  const missing: string[] = [];
  if (!dryRun) {
    if (!e.SERVICE_TOKEN_SIGNING_KEY) missing.push('SERVICE_TOKEN_SIGNING_KEY');
    if (!e.INTENT_AGENT_URL) missing.push('INTENT_AGENT_URL');
    if (!e.ITINERARY_REPAIR_AGENT_URL) missing.push('ITINERARY_REPAIR_AGENT_URL');
    if (!e.PLACE_DISCOVERY_AGENT_URL) missing.push('PLACE_DISCOVERY_AGENT_URL');
    if (!e.PLANWITHIN_BACKEND_URL) missing.push('PLANWITHIN_BACKEND_URL');
  }
  if (missing.length > 0) {
    throw new ConfigError(`missing required settings: ${missing.join(', ')}`);
  }
  if (e.PER_CALL_TIMEOUT_MS > e.REFINEMENT_TIME_LIMIT_MS) {
    throw new ConfigError('PER_CALL_TIMEOUT_MS must not exceed REFINEMENT_TIME_LIMIT_MS');
  }

  return {
    dryRun,
    port: e.PORT,
    signingKey: e.SERVICE_TOKEN_SIGNING_KEY,
    redisUrl: e.REDIS_URL,
    timeLimitMs: e.REFINEMENT_TIME_LIMIT_MS,
    perCallTimeoutMs: e.PER_CALL_TIMEOUT_MS,
    runTtlSeconds: e.RUN_TTL_SECONDS,
    urls: {
      intentAgent: stripTrailingSlash(e.INTENT_AGENT_URL ?? ''),
      itineraryRepairAgent: stripTrailingSlash(e.ITINERARY_REPAIR_AGENT_URL ?? ''),
      placeDiscoveryAgent: stripTrailingSlash(e.PLACE_DISCOVERY_AGENT_URL ?? ''),
      planwithinBackend: stripTrailingSlash(e.PLANWITHIN_BACKEND_URL ?? ''),
    },
  };
}
