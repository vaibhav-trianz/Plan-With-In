import { z } from 'zod';
import { DiffRejectedError, InfrastructureError } from './errors';
import { FetchLike, bearerHeaders, fetchJson } from './http';

export const INTENT_DIFF_PATH = '/api/intent/diffs';
export const PLACES_READY_PATH = '/events/PlacesReady';

const DiffSchema = z.object({
  needsClarification: z.boolean(),
  preferencesAdded: z.array(z.string()).optional(),
  preferencesRemoved: z.array(z.string()).optional(),
  searchTags: z.record(z.unknown()).optional(),
});

export type IntentDiff = z.infer<typeof DiffSchema>;

export interface ClientDeps {
  fetchFn: FetchLike;
  baseUrl: string;
  timeoutMs: number;
  tokenProvider: () => string | undefined;
}

/** Calls GET /api/intent/diffs/{refinementId} on intent-agent. */
export class IntentDiffClient {
  constructor(private readonly deps: ClientDeps) {}

  async getDiff(refinementId: string): Promise<IntentDiff> {
    const url = `${this.deps.baseUrl}${INTENT_DIFF_PATH}/${encodeURIComponent(refinementId)}`;
    let response;
    try {
      response = await fetchJson(
        this.deps.fetchFn,
        url,
        { method: 'GET', headers: bearerHeaders(this.deps.tokenProvider()) },
        this.deps.timeoutMs,
      );
    } catch (error) {
      throw new InfrastructureError(`intent diff request failed: ${error instanceof Error ? error.message : 'unknown'}`);
    }
    if (response.status >= 500) {
      throw new InfrastructureError(`intent diff returned status ${response.status}`);
    }
    if (response.status !== 200) {
      throw new DiffRejectedError(`intent diff returned status ${response.status}`);
    }
    const parsed = DiffSchema.safeParse(response.body);
    if (!parsed.success) {
      throw new DiffRejectedError('intent diff response was malformed');
    }
    return parsed.data;
  }
}

export interface PlacesReadyPayload {
  refinementId: string;
  userInput: Record<string, unknown>;
  currentPlan: Record<string, unknown>;
  searchFailed: boolean;
}

export interface PublisherDeps extends Omit<ClientDeps, 'baseUrl'> {
  targets: string[];
}

/** Publishes PlacesReady by POSTing it to each subscriber's /events/PlacesReady route. */
export class PlacesReadyPublisher {
  constructor(private readonly deps: PublisherDeps) {}

  get targets(): string[] {
    return [...this.deps.targets];
  }

  async publishTo(baseUrl: string, payload: PlacesReadyPayload): Promise<void> {
    let response;
    try {
      response = await fetchJson(
        this.deps.fetchFn,
        `${baseUrl}${PLACES_READY_PATH}`,
        {
          method: 'POST',
          headers: { ...bearerHeaders(this.deps.tokenProvider()), 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        this.deps.timeoutMs,
      );
    } catch (error) {
      throw new InfrastructureError(`PlacesReady publish failed: ${error instanceof Error ? error.message : 'unknown'}`);
    }
    if (response.status < 200 || response.status >= 300) {
      throw new InfrastructureError(`PlacesReady publish returned status ${response.status}`);
    }
  }
}
