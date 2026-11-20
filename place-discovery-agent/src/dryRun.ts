import { FetchLike } from './http';
import { PREFERENCES } from './types';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/**
 * Deterministic transport used under DRY_RUN. It answers the three outbound calls this
 * service makes with fixed data, so a given request always yields the same response.
 */
export const dryRunFetch: FetchLike = async (input) => {
  const target = new URL(input, 'file:///');
  const path = target.pathname;

  if (path === '/api/refine/places/search') {
    const placesByPreference: Record<string, unknown[]> = {};
    for (const preference of target.searchParams.getAll('preferencesAdded')) {
      if (!(PREFERENCES as readonly string[]).includes(preference)) continue;
      const tag = target.searchParams.get(`searchTags[${preference}]`) ?? preference;
      placesByPreference[preference] = [
        { name: `${preference} spot one`, category: tag, averageSpend: 10, averageTime: 45, travelTimeFromStart: 10, travelCost: 0 },
        { name: `${preference} spot two`, category: tag, averageSpend: 15, averageTime: 60, travelTimeFromStart: 15, travelCost: 1 },
      ];
    }
    return jsonResponse(200, { placesByPreference });
  }

  if (path.startsWith('/api/intent/diffs/')) {
    return jsonResponse(200, {
      needsClarification: false,
      preferencesAdded: ['Games'],
      preferencesRemoved: [],
      searchTags: { Games: 'board games' },
    });
  }

  if (path === '/events/PlacesReady') {
    return jsonResponse(200, { accepted: true });
  }

  return jsonResponse(404, { error: 'not found' });
};
