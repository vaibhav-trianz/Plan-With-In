import request from 'supertest';
import { app as lazyApp, createApp } from '../src/app';
import { PlaceCache } from '../src/cache';
import { DryRunScopeModel } from '../src/llm';
import { buildRuntime } from '../src/runtime';
import { MemoryStore } from '../src/store';
import { bearer, fakeFetch, jsonResponse, preferenceOf, silentLogger, sleepNow, testConfig } from './helpers';

const config = testConfig();

function build() {
  const { fetchFn, calls } = fakeFetch((call) => {
    if (call.url.includes('/api/refine/places/search')) {
      return jsonResponse(200, { placesByPreference: { [preferenceOf(call)]: [] } });
    }
    return jsonResponse(200, { accepted: true });
  });
  const service = buildRuntime(config, {
    fetchFn,
    store: new MemoryStore(),
    model: new DryRunScopeModel(),
    cache: new PlaceCache(),
    logger: silentLogger,
    sleep: sleepNow,
  });
  return { app: createApp({ config, service, logger: silentLogger }), calls };
}

const eventBody = {
  refinementId: 'ref-9',
  needsClarification: false,
  lat: 12.97,
  lng: 77.59,
  userInput: { budget: 50 },
  currentPlan: { steps: [] },
  preferencesAdded: ['Games'],
  preferencesRemoved: [],
  searchTags: {},
  placesByPreference: { Eating: [{ name: 'Old Cafe' }] },
};

describe('GET /health', () => {
  it('returns ok', async () => {
    const res = await request(build().app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

describe('GET /api/discovery/places/{refinementId}', () => {
  it('returns 401 without a token', async () => {
    const res = await request(build().app).get('/api/discovery/places/ref-9');
    expect(res.status).toBe(401);
  });

  it('returns 401 for a badly signed token', async () => {
    const { app } = build();
    const bad = bearer({ ...config, signingSecret: 'another-secret' });
    const res = await request(app).get('/api/discovery/places/ref-9').set('Authorization', bad);
    expect(res.status).toBe(401);
  });

  it('returns 401 for an expired token', async () => {
    const { app } = build();
    const expired = bearer(config, Date.now() - 3_600_000, 60);
    const res = await request(app).get('/api/discovery/places/ref-9').set('Authorization', expired);
    expect(res.status).toBe(401);
  });

  it('returns 401 when the service has no signing secret configured', async () => {
    const service = buildRuntime(config, {
      model: new DryRunScopeModel(),
      logger: silentLogger,
      fetchFn: fakeFetch(() => jsonResponse(200, {})).fetchFn,
    });
    const unconfigured = createApp({ config: { ...config, signingSecret: undefined }, service, logger: silentLogger });
    const res = await request(unconfigured).get('/api/discovery/places/ref-9').set('Authorization', bearer(config));
    expect(res.status).toBe(401);
  });

  it('returns 404 for an unknown refinement', async () => {
    const res = await request(build().app).get('/api/discovery/places/unknown').set('Authorization', bearer(config));
    expect(res.status).toBe(404);
  });

  it('returns the stored places, searchFailed and noPlacesFound', async () => {
    const { app } = build();
    const posted = await request(app).post('/events/UserInputDiffReady').set('Authorization', bearer(config)).send(eventBody);
    expect(posted.status).toBe(200);
    expect(posted.body).toEqual({ accepted: true });

    const res = await request(app).get('/api/discovery/places/ref-9').set('Authorization', bearer(config));
    expect(res.status).toBe(200);
    expect(res.body.searchFailed).toBe(false);
    expect(res.body.noPlacesFound).toEqual(['Games']);
    expect(Object.keys(res.body.placesByPreference).sort()).toEqual(['Eating', 'Games']);
    expect(res.body.placesByPreference.Games).toEqual({
      preference: 'Games',
      places: [],
      reused: false,
      searchTag: 'Games',
      noPlacesFound: true,
    });
  });
});

describe('POST /events/UserInputDiffReady', () => {
  it('requires a service token', async () => {
    const res = await request(build().app).post('/events/UserInputDiffReady').send(eventBody);
    expect(res.status).toBe(401);
  });

  it('rejects a body without a refinementId', async () => {
    const res = await request(build().app)
      .post('/events/UserInputDiffReady')
      .set('Authorization', bearer(config))
      .send({ lat: 1, lng: 2 });
    expect(res.status).toBe(400);
    expect(res.body.accepted).toBe(false);
  });

  it('rejects an event with no location', async () => {
    const res = await request(build().app)
      .post('/events/UserInputDiffReady')
      .set('Authorization', bearer(config))
      .send({ refinementId: 'ref-x', preferencesAdded: ['Games'] });
    expect(res.status).toBe(400);
  });

  it('answers 503 when handling fails on infrastructure', async () => {
    const { fetchFn } = fakeFetch(() => jsonResponse(503, {}));
    const service = buildRuntime(config, { fetchFn, model: new DryRunScopeModel(), logger: silentLogger, sleep: sleepNow });
    const app = createApp({ config, service, logger: silentLogger });
    const res = await request(app)
      .post('/events/UserInputDiffReady')
      .set('Authorization', bearer(config))
      .send({ ...eventBody, preferencesAdded: undefined });
    expect(res.status).toBe(503);
    expect(res.body.accepted).toBe(false);
  });

  it('answers 503 on the query endpoint when storage fails', async () => {
    const failingStore = {
      get: async () => {
        throw new Error('db down');
      },
      saveIfAbsent: async () => true,
      markPublished: async () => undefined,
    };
    const service = buildRuntime(config, {
      store: failingStore,
      model: new DryRunScopeModel(),
      logger: silentLogger,
      sleep: sleepNow,
      fetchFn: fakeFetch(() => jsonResponse(200, {})).fetchFn,
    });
    const res = await request(createApp({ config, service, logger: silentLogger }))
      .get('/api/discovery/places/ref-9')
      .set('Authorization', bearer(config));
    expect(res.status).toBe(503);
  });
});

describe('default app', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('imports cleanly and serves /health under DRY_RUN with no secrets', async () => {
    process.env.DRY_RUN = 'true';
    delete process.env.SERVICE_SIGNING_SECRET;
    const res = await request(lazyApp).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});
