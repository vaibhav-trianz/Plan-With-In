import { consoleLogger } from "./logger";
import type { Logger } from "./logger";
import { Deadline } from "./deadline";
import { ProviderClients } from "./clients";
import type { AppConfig } from "./config";
import { ProviderHttp } from "./http";
import type { FetchFn } from "./http";
import { createChatModel } from "./llm";
import type { ChatModel } from "./llm";
import { RefinementStore } from "./store";
import { createTransport } from "./transport";

/** Everything the graph nodes and HTTP handlers share. */
export interface Runtime {
  config: AppConfig;
  clients: ProviderClients;
  store: RefinementStore;
  model: ChatModel;
  logger: Logger;
  newDeadline(): Deadline;
}

export interface RuntimeOverrides {
  fetchFn?: FetchFn;
  model?: ChatModel;
  logger?: Logger;
}

export function createRuntime(config: AppConfig, overrides: RuntimeOverrides = {}): Runtime {
  const logger = overrides.logger ?? consoleLogger;
  const http = new ProviderHttp({
    fetchFn: overrides.fetchFn ?? createTransport(config),
    signingSecret: config.signingSecret,
    serviceName: config.serviceName,
    timeoutMs: config.providerTimeoutMs,
    retryDelayMs: config.providerRetryDelayMs,
    logger,
  });
  return {
    config,
    clients: new ProviderClients(http, config),
    store: new RefinementStore(config.cacheTtlMs),
    model: overrides.model ?? createChatModel(config),
    logger,
    newDeadline: () => new Deadline(config.refinementDeadlineMs),
  };
}
