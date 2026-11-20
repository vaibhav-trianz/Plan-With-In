import { PlaceCache } from '../src/cache';
import { DryRunScopeModel } from '../src/llm';
import { buildRuntime } from '../src/runtime';
import { DiffReadyEventSchema, DiscoveryService } from '../src/service';
import { MemoryStore, RefinementStore } from '../src/store';
import { verifyServiceToken } from '../src/token';
import { InfrastructureError, InvalidEventError } from '../src/errors';
import {
  RecordedCall,
  fakeFetch,
  jsonResponse,
  preferenceOf,
  searchCalls,
  silentLogger,
  sleepNow,
  testConfig,
} from './helpers';

const config = testConfig();

interface Routes {
  search?: (call: RecordedCall) => Promise<Response> | Response;
  diff?: (call: RecordedCall) => Promise<Response> | Response;
  publish?: (call: RecordedCall) => Promise<Response> | Response;
}

function setup(routes: Routes = {}, store: RefinementStore = new MemoryStore()) {
  const { fetchFn, calls } = fakeFetch((call) => {
    if (call.url.includes('/api/refine/places/search')) {
      return (
        routes.search?.(call) ??
        jsonResponse(200, { placesByPreference: { [preferenceOf(call)]: [{ name: `${preferenceOf(call)} place` }] } })
      );
    }
    if (call.url.includes('/api/intent/diffs/')) {
      return routes.diff?.(call) ?? jsonResponse(500, {});
    }
    if (call.url.endsWith('/events/PlacesReady')) {
      return routes.publish?.(call) ?? jsonResponse(200, { accepted: true });
    }
    return jsonResponse(404, {});
  });
  const service: DiscoveryService = buildRuntime(config, {
    fetchFn,
    store,
    model: new DryRunScopeModel(),
    cache: new PlaceCache(),
    logger: silentLogger,
    sleep: sleepNow,
  });
  const published = (): RecordedCall[] =>
    calls.filter((call) => call.url === `${config.refinementOrchestratorUrl}/events/PlacesReady`);
  const publishedToRepair = (): RecordedCall[] =>
    calls.filter((call) => call.url === `${config.itineraryRepairAgentUrl}/events/PlacesReady`);
  return { service, calls, store, published, publishedToRepair };
}

const userInput = { budget: 100, totalTime: 240 };
const currentPlan = { steps: [{ action: 'walk' }] };

function event(overrides: Record<string, unknown> = {}) {
  return DiffReadyEventSchema.parse({
    refinementId: 'ref-1',
    needsClarification: false,
    lat: 12.97,
    lng: 77.59,
    userInput,
    currentPlan,
    preferencesAdded: ['Games'],
    preferencesRemoved: [],
    searchTags: { Games: 'board games' },
    placesByPreference: { Eating: [{ name: 'Old Cafe' }] },
    ...overrides,
  });
}

describe('UserInputDiffReady handling', () => {
  it('skips everything when clarification is needed', async () => {
    const { service, calls, store, published } = setup();
    await expect(service.handleDiffReady(event({ needsClarification: true }))).resolves.toBe('skipped_clarification');
    expect(calls).toHaveLength(0);
    expect(published()).toHaveLength(0);
    await expect(store.get('ref-1')).resolves.toBeNull();
  });

  it('searches, stores and publishes PlacesReady once for a normal event', async () => {
    const { service, calls, published, publishedToRepair } = setup();
    await expect(service.handleDiffReady(event())).resolves.toBe('processed');

    expect(searchCalls(calls)).toHaveLength(1);
    expect(published()).toHaveLength(1);
    expect(publishedToRepair()).toHaveLength(1);
    expect(publishedToRepair()[0].body).toBe(published()[0].body);
    const sent = published()[0];
    expect(sent.method).toBe('POST');
    expect(sent.url).toBe(`${config.refinementOrchestratorUrl}/events/PlacesReady`);
    expect(JSON.parse(sent.body ?? '{}')).toEqual({ refinementId: 'ref-1', userInput, currentPlan, searchFailed: false });
    expect(verifyServiceToken((sent.headers.Authorization ?? '').slice(7), config.signingSecret ?? '').ok).toBe(true);

    const view = await service.getPlaces('ref-1');
    expect(view?.searchFailed).toBe(false);
    expect(view?.placesByPreference.Games?.reused).toBe(false);
    expect(view?.placesByPreference.Eating?.reused).toBe(true);
  });

  it('publishes searchFailed true with the plan untouched when a search fails', async () => {
    const { service, published } = setup({ search: () => jsonResponse(502, {}) });
    await service.handleDiffReady(event());
    expect(published()).toHaveLength(1);
    expect(JSON.parse(published()[0].body ?? '{}')).toEqual({ refinementId: 'ref-1', userInput, currentPlan, searchFailed: true });
    const view = await service.getPlaces('ref-1');
    expect(view?.searchFailed).toBe(true);
    expect(view?.placesByPreference.Eating?.reused).toBe(true);
    expect(view?.placesByPreference.Games).toBeUndefined();
  });

  it('does not search or publish again for a redelivered event', async () => {
    const { service, calls, published } = setup();
    await service.handleDiffReady(event());
    await expect(service.handleDiffReady(event())).resolves.toBe('duplicate');
    expect(searchCalls(calls)).toHaveLength(1);
    expect(published()).toHaveLength(1);
  });

  it('shares one run between concurrent deliveries of the same refinement', async () => {
    const { service, calls, published } = setup();
    const [first, second] = await Promise.all([service.handleDiffReady(event()), service.handleDiffReady(event())]);
    expect([first, second]).toEqual(['processed', 'processed']);
    expect(searchCalls(calls)).toHaveLength(1);
    expect(published()).toHaveLength(1);
  });

  it('republishes a stored refinement whose publish never completed, without searching again', async () => {
    let failPublish = true;
    const { service, calls, published } = setup({
      publish: () => (failPublish ? jsonResponse(503, {}) : jsonResponse(200, { accepted: true })),
    });
    await expect(service.handleDiffReady(event())).rejects.toBeInstanceOf(InfrastructureError);
    expect(published()).toHaveLength(4);

    failPublish = false;
    await expect(service.handleDiffReady(event())).resolves.toBe('duplicate');
    expect(searchCalls(calls)).toHaveLength(1);
    expect(published()).toHaveLength(5);
    await service.handleDiffReady(event());
    expect(published()).toHaveLength(5);
  });

  it('fetches the diff once with the service token when the event lacks the interests added', async () => {
    const { service, calls } = setup({
      diff: () =>
        jsonResponse(200, {
          needsClarification: false,
          preferencesAdded: ['Reading'],
          preferencesRemoved: [],
          searchTags: { Reading: 'bookshops' },
        }),
    });
    const withoutDiff = event({ preferencesAdded: undefined, preferencesRemoved: undefined, searchTags: undefined });
    await service.handleDiffReady(withoutDiff);

    const diffCalls = calls.filter((call) => call.url.includes('/api/intent/diffs/'));
    expect(diffCalls).toHaveLength(1);
    expect(diffCalls[0].url).toBe(`${config.intentAgentUrl}/api/intent/diffs/ref-1`);
    expect(diffCalls[0].method).toBe('GET');
    expect(verifyServiceToken((diffCalls[0].headers.Authorization ?? '').slice(7), config.signingSecret ?? '').ok).toBe(true);
    expect(preferenceOf(searchCalls(calls)[0])).toBe('Reading');
    expect(new URL(searchCalls(calls)[0].url).searchParams.get('searchTags[Reading]')).toBe('bookshops');
  });

  it('skips when the fetched diff needs clarification', async () => {
    const { service, calls, published } = setup({ diff: () => jsonResponse(200, { needsClarification: true }) });
    await expect(service.handleDiffReady(event({ preferencesAdded: undefined }))).resolves.toBe('skipped_clarification');
    expect(searchCalls(calls)).toHaveLength(0);
    expect(published()).toHaveLength(0);
  });

  it('records searchFailed true when the diff request is rejected with a 400', async () => {
    const { service, calls, published } = setup({ diff: () => jsonResponse(400, { error: 'invalid request' }) });
    await expect(service.handleDiffReady(event({ preferencesAdded: undefined }))).resolves.toBe('processed');
    expect(calls.filter((call) => call.url.includes('/api/intent/diffs/'))).toHaveLength(1);
    expect(searchCalls(calls)).toHaveLength(0);
    expect(JSON.parse(published()[0].body ?? '{}')).toMatchObject({ refinementId: 'ref-1', searchFailed: true, currentPlan });
    await expect(service.getPlaces('ref-1')).resolves.toMatchObject({ searchFailed: true, placesByPreference: {} });
  });

  it('records searchFailed true when the diff response is malformed', async () => {
    const { service } = setup({ diff: () => jsonResponse(200, { nope: true }) });
    await service.handleDiffReady(event({ preferencesAdded: undefined }));
    await expect(service.getPlaces('ref-1')).resolves.toMatchObject({ searchFailed: true });
  });

  it('retries infrastructure errors 3 times with backoff, then gives up', async () => {
    const { service, calls, published } = setup({ diff: () => jsonResponse(503, {}) });
    await expect(service.handleDiffReady(event({ preferencesAdded: undefined }))).rejects.toBeInstanceOf(InfrastructureError);
    expect(calls.filter((call) => call.url.includes('/api/intent/diffs/'))).toHaveLength(4);
    expect(published()).toHaveLength(0);
  });

  it('recovers when an infrastructure error clears within the retries', async () => {
    let attempt = 0;
    const { service, calls } = setup({
      diff: () => {
        attempt += 1;
        if (attempt < 3) throw new Error('connection reset');
        return jsonResponse(200, { needsClarification: false, preferencesAdded: ['Games'] });
      },
    });
    await expect(service.handleDiffReady(event({ preferencesAdded: undefined }))).resolves.toBe('processed');
    expect(calls.filter((call) => call.url.includes('/api/intent/diffs/'))).toHaveLength(3);
  });

  it('does not retry a search failure as an infrastructure error', async () => {
    const { service, calls } = setup({ search: () => jsonResponse(502, {}) });
    await expect(service.handleDiffReady(event())).resolves.toBe('processed');
    expect(searchCalls(calls)).toHaveLength(2);
  });

  it('rejects an event with no location', async () => {
    const { service } = setup();
    await expect(service.handleDiffReady(event({ lat: undefined }))).rejects.toBeInstanceOf(InvalidEventError);
  });

  it('reports duplicate when a concurrent writer stored the refinement first', async () => {
    const inner = new MemoryStore();
    const racing: RefinementStore = {
      get: (id) => inner.get(id),
      saveIfAbsent: async () => false,
      markPublished: (id, at) => inner.markPublished(id, at),
    };
    const { service, published } = setup({}, racing);
    await expect(service.handleDiffReady(event())).resolves.toBe('duplicate');
    expect(published()).toHaveLength(0);
  });

  it('lists interests without places under noPlacesFound', async () => {
    const { service } = setup({ search: () => jsonResponse(200, { placesByPreference: { Games: [] } }) });
    await service.handleDiffReady(event());
    await expect(service.getPlaces('ref-1')).resolves.toMatchObject({ noPlacesFound: ['Games'], searchFailed: false });
  });

  it('returns null for an unknown refinement', async () => {
    const { service } = setup();
    await expect(service.getPlaces('missing')).resolves.toBeNull();
  });
});
