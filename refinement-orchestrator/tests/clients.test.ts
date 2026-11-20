import { RefinementClients } from '../src/clients';
import { Deadline, DeadlineExceededError } from '../src/deadline';
import {
  createFetchTransport,
  DependencyFailure,
  dryRunTransport,
  ServiceCaller,
} from '../src/http';
import { createTokenSigner } from '../src/token';
import { currentPlan, newPlan, placesPayload, testConfig, userInput } from './helpers';

interface Seen {
  url: string;
  method: string;
  body: unknown;
  auth: string | null;
}

type Reply = Response | Error | 'hang';

/** A fetch double that answers from a queue and records what it received. */
function fetchDouble(replies: Reply[]): { fetchImpl: typeof fetch; seen: Seen[] } {
  const seen: Seen[] = [];
  const fetchImpl: typeof fetch = async (url, init) => {
    seen.push({
      url: String(url),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      auth: new Headers(init?.headers).get('authorization'),
    });
    const reply = replies.shift() ?? new Response('{}', { status: 500 });
    if (reply === 'hang') {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    }
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { fetchImpl, seen };
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });

function setup(replies: Reply[], overrides: Record<string, string> = {}) {
  const config = testConfig({ DRY_RUN: 'false', ...overrides });
  const { fetchImpl, seen } = fetchDouble(replies);
  const caller = new ServiceCaller(
    createFetchTransport(fetchImpl),
    createTokenSigner(config.signingKey ?? ''),
    config.perCallTimeoutMs,
  );
  return { config, seen, clients: new RefinementClients(caller, config.urls), deadline: new Deadline(config.timeLimitMs) };
}

describe('clients (DRY_RUN=false, stubbed transport)', () => {
  it('publishRefinementRequested POSTs the contract payload to intent-agent with a bearer token', async () => {
    const { clients, seen, config, deadline } = setup([json({ accepted: true })]);
    const payload = {
      refinementId: 'r1',
      userInput,
      currentPlan,
      requestText: 'text',
      placesByPreference: { Food: [] },
      clarificationAnswer: 'yes',
    };
    await clients.publishRefinementRequested(payload, deadline);
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe(`${config.urls.intentAgent}/events/RefinementRequested`);
    expect(seen[0].method).toBe('POST');
    expect(seen[0].body).toEqual(payload);
    expect(seen[0].auth).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  });

  it('normalizePlan POSTs currentPlan to planwithin-backend and parses the plan check', async () => {
    const reply = { steps: [{ action: 'a' }], address: 'x', totalCost: '10', totalTimeUsed: '20', planType: 'generated' };
    const { clients, seen, config, deadline } = setup([json(reply)]);
    await expect(clients.normalizePlan('r1', currentPlan, deadline)).resolves.toEqual(reply);
    expect(seen[0].url).toBe(`${config.urls.planwithinBackend}/api/refine/plan/normalize`);
    expect(seen[0].method).toBe('POST');
    expect(seen[0].body).toEqual({ currentPlan });
    expect(seen[0].auth).toMatch(/^Bearer /);
  });

  it('normalizePlan maps a 400 to bad_request without a retry', async () => {
    const { clients, seen, deadline } = setup([json({ error: 'invalid plan' }, 400)]);
    await expect(clients.normalizePlan('r1', currentPlan, deadline)).rejects.toMatchObject({ kind: 'bad_request' });
    expect(seen).toHaveLength(1);
  });

  it('getDiff GETs the diff by refinement id from intent-agent', async () => {
    const reply = { needsClarification: true, clarifyingQuestion: 'Which one?', suggestedOptions: ['a', 'b'] };
    const { clients, seen, config, deadline } = setup([json(reply)]);
    await expect(clients.getDiff('r 1', deadline)).resolves.toEqual(reply);
    expect(seen[0].url).toBe(`${config.urls.intentAgent}/api/intent/diffs/r%201`);
    expect(seen[0].method).toBe('GET');
    expect(seen[0].auth).toMatch(/^Bearer /);
  });

  it('getPlaces GETs places from place-discovery-agent', async () => {
    const { clients, seen, config, deadline } = setup([json(placesPayload)]);
    await expect(clients.getPlaces('r1', deadline)).resolves.toEqual(placesPayload);
    expect(seen[0].url).toBe(`${config.urls.placeDiscoveryAgent}/api/discovery/places/r1`);
    expect(seen[0].method).toBe('GET');
  });

  it('getPlaces treats a 404 as a failed search, not a crash', async () => {
    const { clients, seen, deadline } = setup([json({ error: 'refinement not found' }, 404)]);
    await expect(clients.getPlaces('r1', deadline)).resolves.toEqual({ placesByPreference: {}, searchFailed: true });
    expect(seen).toHaveLength(1);
  });

  it('getPlaces rethrows other failures', async () => {
    const { clients, deadline } = setup([json({}, 422)]);
    await expect(clients.getPlaces('r1', deadline)).rejects.toMatchObject({ kind: 'unprocessable' });
  });

  it('fallback POSTs refinementId and userInput to itinerary-repair-agent', async () => {
    const reply = { plan: newPlan, planType: 'fallback', message: 'closest' };
    const { clients, seen, config, deadline } = setup([json(reply)]);
    await expect(clients.fallback('r1', userInput, deadline)).resolves.toEqual(reply);
    expect(seen[0].url).toBe(`${config.urls.itineraryRepairAgent}/api/repair/fallback`);
    expect(seen[0].body).toEqual({ refinementId: 'r1', userInput });
    expect(seen[0].auth).toMatch(/^Bearer /);
  });

  it('fallback maps a 422 to unprocessable', async () => {
    const { clients, deadline } = setup([json({ error: 'no feasible plan found' }, 422)]);
    await expect(clients.fallback('r1', userInput, deadline)).rejects.toMatchObject({ kind: 'unprocessable' });
  });

  it('rejects a response that does not match the contract shape', async () => {
    const { clients, deadline } = setup([json({ unexpected: true })]);
    await expect(clients.getDiff('r1', deadline)).rejects.toMatchObject({ kind: 'invalid_response' });
  });

  it('retries a failing call exactly once, then raises a typed failure', async () => {
    const { clients, seen, deadline } = setup([json({}, 503), json({}, 503), json({ needsClarification: false })]);
    await expect(clients.getDiff('r1', deadline)).rejects.toBeInstanceOf(DependencyFailure);
    expect(seen).toHaveLength(2);
  });

  it('succeeds when the single retry succeeds', async () => {
    const { clients, seen, deadline } = setup([new Error('socket hang up'), json({ needsClarification: false })]);
    await expect(clients.getDiff('r1', deadline)).resolves.toEqual({ needsClarification: false });
    expect(seen).toHaveLength(2);
  });

  it('times out a stalled call at the per-call timeout and retries once', async () => {
    const { clients, seen, deadline } = setup(['hang', 'hang'], { PER_CALL_TIMEOUT_MS: '40', REFINEMENT_TIME_LIMIT_MS: '1000' });
    const started = Date.now();
    await expect(clients.getDiff('r1', deadline)).rejects.toMatchObject({ kind: 'unavailable' });
    expect(seen).toHaveLength(2);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('never starts a retry when less than the per-call timeout remains', async () => {
    const config = testConfig({ DRY_RUN: 'false' });
    let now = 0;
    const deadline = new Deadline(3000, () => now);
    let attempts = 0;
    const caller = new ServiceCaller(
      async () => {
        attempts += 1;
        now += 1000;
        return { status: 503, body: undefined };
      },
      undefined,
      2500,
    );
    const clients = new RefinementClients(caller, config.urls);
    await expect(clients.getDiff('r1', deadline)).rejects.toBeInstanceOf(DeadlineExceededError);
    expect(attempts).toBe(1);
  });

  it('raises a deadline error when the time limit has run out', async () => {
    const config = testConfig({ DRY_RUN: 'false' });
    const caller = new ServiceCaller(async () => ({ status: 503, body: undefined }), undefined, 2500);
    const clients = new RefinementClients(caller, config.urls);
    await expect(clients.getDiff('r1', new Deadline(0))).rejects.toBeInstanceOf(DeadlineExceededError);
  });

  it('sends no authorization header when no signer is configured', async () => {
    const { fetchImpl, seen } = fetchDouble([json({ needsClarification: false })]);
    const config = testConfig({ DRY_RUN: 'false' });
    const caller = new ServiceCaller(createFetchTransport(fetchImpl), undefined, 2500);
    await new RefinementClients(caller, config.urls).getDiff('r1', new Deadline(1000));
    expect(seen[0].auth).toBeNull();
  });

  it('tolerates a non-JSON response body', async () => {
    const { fetchImpl } = fetchDouble([new Response('not json', { status: 200 })]);
    const config = testConfig({ DRY_RUN: 'false' });
    const caller = new ServiceCaller(createFetchTransport(fetchImpl), undefined, 2500);
    await expect(new RefinementClients(caller, config.urls).getDiff('r1', new Deadline(1000))).rejects.toMatchObject({
      kind: 'invalid_response',
    });
  });
});

describe('clients (DRY_RUN=true)', () => {
  it('answers every consumed operation locally without network access', async () => {
    const config = testConfig({ DRY_RUN: 'true' });
    const clients = new RefinementClients(new ServiceCaller(dryRunTransport, undefined, 2500), config.urls);
    const deadline = new Deadline(1000);
    await expect(clients.publishRefinementRequested({ refinementId: 'r1', userInput, currentPlan, requestText: 't' }, deadline)).resolves.toBeUndefined();
    await expect(clients.normalizePlan('r1', currentPlan, deadline)).resolves.toMatchObject({ steps: [] });
    await expect(clients.getDiff('r1', deadline)).resolves.toMatchObject({ needsClarification: false });
    await expect(clients.getPlaces('r1', deadline)).resolves.toMatchObject({ searchFailed: false });
    await expect(clients.fallback('r1', userInput, deadline)).resolves.toMatchObject({ planType: 'fallback' });
    const unknown = await dryRunTransport({ method: 'GET', url: 'x://unknown', headers: {}, timeoutMs: 1 });
    expect(unknown.status).toBe(404);
  });
});
