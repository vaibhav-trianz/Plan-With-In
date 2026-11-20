import { z } from 'zod';
import { IntentDiffClient, PlacesReadyPublisher } from './clients';
import { Config } from './config';
import { DiffRejectedError, InvalidEventError } from './errors';
import { DiscoveryGraph, runDiscovery } from './graph';
import { withRetry } from './retry';
import { RefinementStore } from './store';
import { DiscoveryResult, Logger, Preference, PlacesByPreference } from './types';

export const DiffReadyEventSchema = z.object({
  refinementId: z.string().min(1),
  needsClarification: z.boolean().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  userInput: z.record(z.unknown()).optional(),
  currentPlan: z.record(z.unknown()).optional(),
  preferencesAdded: z.array(z.unknown()).optional(),
  preferencesRemoved: z.array(z.unknown()).optional(),
  searchTags: z.record(z.unknown()).optional(),
  placesByPreference: z.record(z.unknown()).optional(),
});

export type DiffReadyEvent = z.infer<typeof DiffReadyEventSchema>;
export type HandleStatus = 'processed' | 'skipped_clarification' | 'duplicate';

export interface PlacesView {
  placesByPreference: PlacesByPreference;
  searchFailed: boolean;
  noPlacesFound: Preference[];
}

export interface ServiceDeps {
  config: Config;
  store: RefinementStore;
  graph: DiscoveryGraph;
  intentClient: IntentDiffClient;
  publisher: PlacesReadyPublisher;
  logger: Logger;
  sleep?: (ms: number) => Promise<void>;
}

const INFRA_RETRIES = 3;

function textList(values: unknown[] | undefined): string[] {
  return (values ?? []).filter((value): value is string => typeof value === 'string');
}

/** Handles UserInputDiffReady events and serves the stored places for a refinement. */
export class DiscoveryService {
  private readonly inflight = new Map<string, Promise<HandleStatus>>();

  constructor(private readonly deps: ServiceDeps) {}

  /** Handles one event; concurrent deliveries for the same refinement share one run. */
  handleDiffReady(event: DiffReadyEvent): Promise<HandleStatus> {
    const running = this.inflight.get(event.refinementId);
    if (running) return running;
    const run = this.process(event).finally(() => {
      this.inflight.delete(event.refinementId);
    });
    this.inflight.set(event.refinementId, run);
    return run;
  }

  async getPlaces(refinementId: string): Promise<PlacesView | null> {
    const record = await this.retrying(() => this.deps.store.get(refinementId));
    if (!record) return null;
    const noPlacesFound = Object.values(record.placesByPreference)
      .filter((entry) => entry.noPlacesFound)
      .map((entry) => entry.preference);
    return { placesByPreference: record.placesByPreference, searchFailed: record.searchFailed, noPlacesFound };
  }

  private retrying<T>(fn: () => Promise<T>): Promise<T> {
    return withRetry(fn, {
      retries: INFRA_RETRIES,
      baseMs: this.deps.config.retryBaseMs,
      sleep: this.deps.sleep,
    });
  }

  private async process(event: DiffReadyEvent): Promise<HandleStatus> {
    const { store, logger, config } = this.deps;
    const refinementId = event.refinementId;

    const existing = await this.retrying(() => store.get(refinementId));
    if (existing) {
      if (!existing.publishedAt) await this.publish(event, existing.searchFailed);
      logger.info('duplicate event ignored', { refinementId });
      return 'duplicate';
    }

    if (event.needsClarification === true) {
      logger.info('clarification needed, nothing searched', { refinementId });
      return 'skipped_clarification';
    }
    if (event.lat === undefined || event.lng === undefined) {
      throw new InvalidEventError('event carries no location');
    }

    let added = event.preferencesAdded;
    let removed = event.preferencesRemoved;
    let tags = event.searchTags;
    let diffFailed = false;
    if (added === undefined) {
      try {
        const diff = await this.retrying(() => this.deps.intentClient.getDiff(refinementId));
        if (diff.needsClarification) {
          logger.info('clarification needed per diff, nothing searched', { refinementId });
          return 'skipped_clarification';
        }
        added = diff.preferencesAdded ?? [];
        removed = removed ?? diff.preferencesRemoved ?? [];
        tags = tags ?? diff.searchTags ?? {};
      } catch (error) {
        if (!(error instanceof DiffRejectedError)) throw error;
        logger.warn('intent diff rejected, recording search failure', { refinementId });
        diffFailed = true;
      }
    }

    const result: DiscoveryResult = diffFailed
      ? { placesByPreference: {}, noPlacesFound: [], searchFailed: true }
      : await runDiscovery(
          this.deps.graph,
          {
            refinementId,
            lat: event.lat,
            lng: event.lng,
            preferencesAdded: textList(added),
            preferencesRemoved: textList(removed),
            searchTags: tags ?? {},
            previousPlaces: event.placesByPreference,
          },
          config.refinementDeadlineMs,
        );

    const saved = await this.retrying(() =>
      store.saveIfAbsent({
        refinementId,
        searchFailed: result.searchFailed,
        placesByPreference: result.placesByPreference,
        publishedAt: null,
      }),
    );
    if (!saved) {
      logger.info('refinement already stored by a concurrent run', { refinementId });
      return 'duplicate';
    }

    await this.publish(event, result.searchFailed);
    return 'processed';
  }

  private async publish(event: DiffReadyEvent, searchFailed: boolean): Promise<void> {
    const payload = {
      refinementId: event.refinementId,
      userInput: event.userInput ?? {},
      currentPlan: event.currentPlan ?? {},
      searchFailed,
    };
    for (const target of this.deps.publisher.targets) {
      await this.retrying(() => this.deps.publisher.publishTo(target, payload));
    }
    await this.retrying(() => this.deps.store.markPublished(event.refinementId, new Date().toISOString()));
  }
}
