import { IntentDiffClient, PlacesReadyPublisher } from '../src/clients';
import { DiffRejectedError, InfrastructureError } from '../src/errors';
import { dryRunFetch } from '../src/dryRun';
import { PlaceCache } from '../src/cache';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { buildRuntime } from '../src/runtime';
import { MemoryStore } from '../src/store';
import request from 'supertest';
import { signServiceToken } from '../src/token';
import { fakeFetch, jsonResponse, silentLogger, testConfig, testEnv } from './helpers';

const config = testConfig();
const tokenProvider = (): string => 'token-123';

function diffClient(handler: Parameters<typeof fakeFetch>[0]) {
  const { fetchFn, calls } = fakeFetch(handler);
  return {
    client: new IntentDiffClient({ fetchFn, baseUrl: config.intentAgentUrl, timeoutMs: 100, tokenProvider }),
    calls,
  };
}

describe('IntentDiffClient (GET /api/intent/diffs/{refinementId})', () => {
  it('parses the frozen response and sends the bearer token', async () => {
    const { client, calls } = diffClient(() =>
      jsonResponse(200, {
        needsClarification: false,
        preferencesAdded: ['Games'],
        preferencesRemoved: ['Eating'],
        searchTags: { Games: 'board games' },
        budget: 100,
        totalTime: 240,
        returnToHub: true,
        affectedSteps: [1],
        suggestedOptions: [],
        clarifyingQuestion: 'unused',
      }),
    );
    const diff = await client.getDiff('ref 1');
    expect(diff).toEqual({
      needsClarification: false,
      preferencesAdded: ['Games'],
      preferencesRemoved: ['Eating'],
      searchTags: { Games: 'board games' },
    });
    expect(calls[0].url).toBe(`${config.intentAgentUrl}/api/intent/diffs/ref%201`);
    expect(calls[0].method).toBe('GET');
    expect(calls[0].headers.Authorization).toBe('Bearer token-123');
  });

  it('maps a 400 to a rejection and a 5xx or timeout to an infrastructure error', async () => {
    await expect(diffClient(() => jsonResponse(400, {})).client.getDiff('r')).rejects.toBeInstanceOf(DiffRejectedError);
    await expect(diffClient(() => jsonResponse(502, {})).client.getDiff('r')).rejects.toBeInstanceOf(InfrastructureError);
    await expect(diffClient(() => new Promise<Response>(() => undefined)).client.getDiff('r')).rejects.toBeInstanceOf(
      InfrastructureError,
    );
  });

  it('omits the Authorization header when no token is available', async () => {
    const { fetchFn, calls } = fakeFetch(() => jsonResponse(200, { needsClarification: false }));
    const client = new IntentDiffClient({ fetchFn, baseUrl: config.intentAgentUrl, timeoutMs: 100, tokenProvider: () => undefined });
    await client.getDiff('r');
    expect(calls[0].headers.Authorization).toBeUndefined();
  });
});

describe('PlacesReadyPublisher', () => {
  const payload = { refinementId: 'r', userInput: { a: 1 }, currentPlan: { b: 2 }, searchFailed: false };

  const targets = [config.refinementOrchestratorUrl, config.itineraryRepairAgentUrl];

  it('exposes both subscribers as targets', () => {
    const { fetchFn } = fakeFetch(() => jsonResponse(200, {}));
    expect(new PlacesReadyPublisher({ fetchFn, targets, timeoutMs: 100, tokenProvider }).targets).toEqual(targets);
  });

  it('POSTs the payload with the bearer token', async () => {
    const { fetchFn, calls } = fakeFetch(() => jsonResponse(200, { accepted: true }));
    await new PlacesReadyPublisher({ fetchFn, targets, timeoutMs: 100, tokenProvider }).publishTo(targets[1], payload);
    expect(calls[0].url).toBe(`${config.itineraryRepairAgentUrl}/events/PlacesReady`);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers.Authorization).toBe('Bearer token-123');
    expect(calls[0].headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual(payload);
  });

  it('raises an infrastructure error on a non-2xx status or a transport failure', async () => {
    const failing = fakeFetch(() => jsonResponse(500, {}));
    await expect(
      new PlacesReadyPublisher({ fetchFn: failing.fetchFn, targets, timeoutMs: 100, tokenProvider }).publishTo(targets[0], payload),
    ).rejects.toBeInstanceOf(InfrastructureError);
    const broken = fakeFetch(() => {
      throw new Error('refused');
    });
    await expect(
      new PlacesReadyPublisher({ fetchFn: broken.fetchFn, targets, timeoutMs: 100, tokenProvider }).publishTo(targets[0], payload),
    ).rejects.toBeInstanceOf(InfrastructureError);
  });
});

describe('DRY_RUN end to end', () => {
  it('handles an event and serves the stored places using only the deterministic transport', async () => {
    const dryConfig = loadConfig(testEnv({ DRY_RUN: 'true' }));
    expect(dryConfig.dryRun).toBe(true);
    const service = buildRuntime(dryConfig, { logger: silentLogger, cache: new PlaceCache(), store: new MemoryStore() });
    const app = createApp({ config: dryConfig, service, logger: silentLogger });
    const token = `Bearer ${signServiceToken(dryConfig.signingSecret ?? '', { subject: 'tester' })}`;

    const posted = await request(app)
      .post('/events/UserInputDiffReady')
      .set('Authorization', token)
      .send({ refinementId: 'dry-1', lat: 1.5, lng: 2.5, userInput: {}, currentPlan: {}, preferencesAdded: ['Games', 'Reading'] });
    expect(posted.status).toBe(200);

    const res = await request(app).get('/api/discovery/places/dry-1').set('Authorization', token);
    expect(res.status).toBe(200);
    expect(res.body.searchFailed).toBe(false);
    expect(res.body.placesByPreference.Games.places).toHaveLength(2);
    expect(res.body.placesByPreference.Games.places[0].name).toBe('Games spot one');
    expect(res.body.noPlacesFound).toEqual([]);
  });

  it('resolves the diff through the deterministic transport when the event lacks the interests', async () => {
    const dryConfig = loadConfig(testEnv({ DRY_RUN: 'true' }));
    const service = buildRuntime(dryConfig, { logger: silentLogger });
    const app = createApp({ config: dryConfig, service, logger: silentLogger });
    const token = `Bearer ${signServiceToken(dryConfig.signingSecret ?? '', { subject: 'tester' })}`;
    await request(app).post('/events/UserInputDiffReady').set('Authorization', token).send({ refinementId: 'dry-2', lat: 1, lng: 2 });
    const res = await request(app).get('/api/discovery/places/dry-2').set('Authorization', token);
    expect(Object.keys(res.body.placesByPreference)).toEqual(['Games']);
    expect(res.body.placesByPreference.Games.searchTag).toBe('board games');
  });

  it('answers unknown paths with 404 and ignores unsupported preferences', async () => {
    expect((await dryRunFetch('/nope')).status).toBe(404);
    const search = await dryRunFetch('/api/refine/places/search?lat=1&lng=2&preferencesAdded=Nonsense');
    expect(await search.json()).toEqual({ placesByPreference: {} });
  });
});
