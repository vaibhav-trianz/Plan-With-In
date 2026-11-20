import { Pool } from 'pg';
import { PlaceCache } from './cache';
import { IntentDiffClient, PlacesReadyPublisher } from './clients';
import { Config } from './config';
import { dryRunFetch } from './dryRun';
import { buildDiscoveryGraph } from './graph';
import { FetchLike } from './http';
import { ScopeModel, createChatModel } from './llm';
import { consoleLogger } from './logger';
import { PgStore, wrapPgPool } from './pgStore';
import { PlaceSearchTool } from './searchTool';
import { DiscoveryService } from './service';
import { MemoryStore, RefinementStore } from './store';
import { signServiceToken } from './token';
import { Logger } from './types';

export const SERVICE_NAME = 'place-discovery-agent';

export interface RuntimeOverrides {
  fetchFn?: FetchLike;
  store?: RefinementStore;
  model?: ScopeModel;
  logger?: Logger;
  cache?: PlaceCache;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/** Wires the config, transports, storage, graph and service together. */
export function buildRuntime(config: Config, overrides: RuntimeOverrides = {}): DiscoveryService {
  const logger = overrides.logger ?? consoleLogger;
  const fetchFn: FetchLike = overrides.fetchFn ?? (config.dryRun ? dryRunFetch : (url, init) => fetch(url, init));
  const tokenProvider = (): string | undefined =>
    config.signingSecret ? signServiceToken(config.signingSecret, { subject: SERVICE_NAME }) : undefined;

  let store = overrides.store;
  if (!store) {
    store = config.databaseUrl ? new PgStore(wrapPgPool(new Pool({ connectionString: config.databaseUrl }))) : new MemoryStore();
  }

  const searchTool = new PlaceSearchTool({
    fetchFn,
    baseUrl: config.planwithinBackendUrl,
    searchTimeoutMs: config.searchTimeoutMs,
    tokenProvider,
    logger,
    now: overrides.now,
  });
  const graph = buildDiscoveryGraph({
    model: overrides.model ?? createChatModel(config, logger),
    searchTool,
    cache: overrides.cache ?? new PlaceCache(),
    logger,
  });

  return new DiscoveryService({
    config,
    store,
    graph,
    intentClient: new IntentDiffClient({
      fetchFn,
      baseUrl: config.intentAgentUrl,
      timeoutMs: config.infraTimeoutMs,
      tokenProvider,
    }),
    publisher: new PlacesReadyPublisher({
      fetchFn,
      targets: [config.refinementOrchestratorUrl, config.itineraryRepairAgentUrl].filter((url) => url !== ''),
      timeoutMs: config.infraTimeoutMs,
      tokenProvider,
    }),
    logger,
    sleep: overrides.sleep,
  });
}
