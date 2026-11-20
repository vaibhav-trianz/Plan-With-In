import { FetchLike, bearerHeaders, fetchJson } from './http';
import { SearchFailedError } from './errors';
import { sanitizePlaces } from './sanitize';
import { Logger, Place, Preference } from './types';

export const SEARCH_PLACES_PATH = '/api/refine/places/search';
const MAX_ATTEMPTS = 2;

export interface SearchRequest {
  lat: number;
  lng: number;
  preference: Preference;
  searchTag: string;
}

export interface SearchToolDeps {
  fetchFn: FetchLike;
  baseUrl: string;
  searchTimeoutMs: number;
  tokenProvider: () => string | undefined;
  logger: Logger;
  now?: () => number;
}

/** Pulls the places for one preference out of a Search places response body. */
function extractPlaces(body: unknown, preference: Preference): Place[] | null {
  if (typeof body !== 'object' || body === null) return null;
  const grouped = (body as Record<string, unknown>).placesByPreference;
  if (typeof grouped !== 'object' || grouped === null || Array.isArray(grouped)) return null;
  const entry = (grouped as Record<string, unknown>)[preference];
  if (entry === undefined || entry === null) return [];
  if (Array.isArray(entry)) return sanitizePlaces(entry);
  if (typeof entry === 'object') return sanitizePlaces((entry as Record<string, unknown>).places);
  return null;
}

/**
 * The agent's only search tool: GET /api/refine/places/search on planwithin-backend.
 * Each call is bounded by a short timeout and the remaining refinement deadline, and is
 * retried once. A failure after the retry raises SearchFailedError, never an empty list.
 */
export class PlaceSearchTool {
  readonly name = 'search_places';
  private readonly now: () => number;

  constructor(private readonly deps: SearchToolDeps) {
    this.now = deps.now ?? Date.now;
  }

  buildUrl(request: SearchRequest): string {
    const params = new URLSearchParams();
    params.set('lat', String(request.lat));
    params.set('lng', String(request.lng));
    params.append('preferencesAdded', request.preference);
    params.set(`searchTags[${request.preference}]`, request.searchTag);
    return `${this.deps.baseUrl}${SEARCH_PLACES_PATH}?${params.toString()}`;
  }

  async search(request: SearchRequest, deadlineAt: number): Promise<Place[]> {
    let lastFailure = 'search failed';
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const remaining = deadlineAt - this.now();
      if (remaining <= 0) {
        throw new SearchFailedError('refinement deadline exceeded');
      }
      const timeoutMs = Math.min(this.deps.searchTimeoutMs, remaining);
      try {
        const response = await fetchJson(
          this.deps.fetchFn,
          this.buildUrl(request),
          { method: 'GET', headers: bearerHeaders(this.deps.tokenProvider()) },
          timeoutMs,
        );
        if (response.status === 200) {
          const places = extractPlaces(response.body, request.preference);
          if (places) return places;
          lastFailure = 'malformed search response';
        } else {
          lastFailure = `search returned status ${response.status}`;
        }
      } catch (error) {
        lastFailure = error instanceof Error ? error.message : 'search request failed';
      }
      this.deps.logger.warn('place search attempt failed', {
        preference: request.preference,
        attempt,
        reason: lastFailure,
      });
    }
    throw new SearchFailedError(lastFailure);
  }
}
