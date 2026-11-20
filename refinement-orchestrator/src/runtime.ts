import { RefinementClients } from './clients';
import type { Config } from './config';
import { EventBus } from './eventBus';
import { createFetchTransport, dryRunTransport, ServiceCaller, type Transport } from './http';
import { createIoRedisClient, type RedisClient } from './redis';
import { RefinementRunner } from './runner';
import { InMemoryRunStore, RedisRunStore, type RunStore } from './runStore';
import { createTokenSigner } from './token';

export interface RuntimeOverrides {
  transport?: Transport;
  redis?: RedisClient;
}

/** Everything the HTTP layer needs, wired from configuration. */
export interface Runtime {
  config: Config;
  bus: EventBus;
  store: RunStore;
  clients: RefinementClients;
  runner: RefinementRunner;
  /** Resolves once the event relay (if any) is subscribed. */
  ready: Promise<void>;
}

/**
 * Wires the store, event bus, clients and runner. Redis backs run state and the
 * event relay unless DRY_RUN is set or no Redis URL is configured; DRY_RUN also
 * swaps the outbound transport for the local one.
 */
export function createRuntime(config: Config, overrides: RuntimeOverrides = {}): Runtime {
  const redis =
    overrides.redis ?? (!config.dryRun && config.redisUrl ? createIoRedisClient(config.redisUrl) : undefined);

  const store: RunStore = redis
    ? new RedisRunStore(redis, config.runTtlSeconds)
    : new InMemoryRunStore(config.runTtlSeconds);
  const bus = new EventBus(redis);
  const transport = overrides.transport ?? (config.dryRun ? dryRunTransport : createFetchTransport());
  const signer = config.signingKey ? createTokenSigner(config.signingKey) : undefined;
  const caller = new ServiceCaller(transport, signer, config.perCallTimeoutMs);
  const clients = new RefinementClients(caller, config.urls);
  const runner = new RefinementRunner(clients, bus, store, { timeLimitMs: config.timeLimitMs });

  return { config, bus, store, clients, runner, ready: bus.start() };
}
