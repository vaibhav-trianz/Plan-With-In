import request from 'supertest';
import { Deadline } from '../src/deadline';
import { buildRefineGraph } from '../src/graph';
import { setLogSink } from '../src/logger';
import {
  createHarness,
  currentPlan,
  newPlan,
  ok,
  refineBody,
  repairedEvents,
  updatedUserInput,
  userInput,
  type Harness,
} from './helpers';
import type { EventName, RefinementRequestedPayload } from '../src/types';

type Scripted = Array<[EventName, Record<string, unknown>]>;

const regeneratedEvents = (p: RefinementRequestedPayload): Scripted => [
  ['UserInputDiffReady', { refinementId: p.refinementId, needsClarification: false, userInput: updatedUserInput }],
  ['PlacesReady', { refinementId: p.refinementId, searchFailed: false }],
  ['PlanRegenerated', { refinementId: p.refinementId, plan: newPlan, planType: 'regenerated', message: 'Rebuilt your plan.' }],
];

const infeasibleEvents = (p: RefinementRequestedPayload): Scripted => [
  ['UserInputDiffReady', { refinementId: p.refinementId, needsClarification: false, userInput: updatedUserInput }],
  ['PlacesReady', { refinementId: p.refinementId, searchFailed: false }],
  ['PlanRepairChecked', { refinementId: p.refinementId, feasible: false, plan: newPlan, planType: 'repaired' }],
];

const callsTo = (h: Harness, fragment: string) => h.calls.filter((c) => c.url.includes(fragment));
const refine = (h: Harness, body: Record<string, unknown> = refineBody) =>
  request(h.app).post('/api/plans/refine').send(body);

let logLines: string[] = [];
beforeEach(() => {
  logLines = [];
  setLogSink((line) => logLines.push(line));
});
afterAll(() => setLogSink(() => undefined));

describe('acceptance scenario: remove shopping, add historical places', () => {
  it('publishes one request, reads the diff and places once, and returns applied/repaired', async () => {
    const h = createHarness({
      events: repairedEvents,
      diff: async () => ok({ needsClarification: false, preferencesAdded: ['Sightseeing'], preferencesRemoved: ['Shopping'] }),
      places: async () => ok({ placesByPreference: { Sightseeing: [{ name: 'Old Fort' }] }, searchFailed: false, noPlacesFound: [] }),
    });
    const res = await refine(h);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('applied');
    expect(res.body.planType).toBe('repaired');
    expect(res.body.plan).toEqual(newPlan);
    expect(res.body.userInput).toEqual(updatedUserInput);
    expect(res.body.placesByPreference).toEqual({ Sightseeing: [{ name: 'Old Fort' }] });

    const published = callsTo(h, '/events/RefinementRequested');
    expect(published).toHaveLength(1);
    const payload = published[0].body as RefinementRequestedPayload;
    expect(Object.keys(JSON.parse(JSON.stringify(payload)) as object).sort()).toEqual(
      ['currentPlan', 'refinementId', 'requestText', 'userInput'].sort(),
    );
    expect(payload.requestText).toBe(refineBody.requestText);
    expect(callsTo(h, '/api/intent/diffs/')).toHaveLength(1);
    expect(callsTo(h, '/api/discovery/places/')).toHaveLength(1);
    expect(callsTo(h, '/api/refine/plan/normalize')).toHaveLength(1);
    expect(callsTo(h, '/api/repair/fallback')).toHaveLength(0);

    const stored = await h.runtime.store.get(payload.refinementId);
    expect(stored).toMatchObject({ outcome: 'applied', step: 'end' });
    expect(stored?.deadlineAt).toBeGreaterThan(0);
  });

  it('every outbound call carries a bearer service token', async () => {
    const h = createHarness({ events: repairedEvents });
    await refine(h);
    expect(h.calls.length).toBeGreaterThanOrEqual(4);
    for (const call of h.calls) {
      expect(call.headers.authorization).toMatch(/^Bearer /);
    }
  });

  it('passes a clarification answer and prior places on in RefinementRequested', async () => {
    const h = createHarness({ events: repairedEvents });
    const body = { ...refineBody, clarificationAnswer: 'Museums please', placesByPreference: { Food: [{ name: 'Cafe' }] } };
    await refine(h, body);
    const payload = callsTo(h, '/events/RefinementRequested')[0].body as RefinementRequestedPayload;
    expect(payload.clarificationAnswer).toBe('Museums please');
    expect(payload.placesByPreference).toEqual({ Food: [{ name: 'Cafe' }] });
  });

  it('logs hold the refinement id and step names, never request text or plan content', async () => {
    const h = createHarness({ events: repairedEvents });
    await refine(h);
    const published = callsTo(h, '/events/RefinementRequested')[0].body as RefinementRequestedPayload;
    const joined = logLines.join('\n');
    expect(joined).toContain(published.refinementId);
    expect(joined).toContain('check_plan');
    expect(joined).not.toContain(refineBody.requestText);
    expect(joined).not.toContain('Shopping at Mall');
    expect(joined).not.toContain('12 Example Street');
    expect(joined).not.toContain('Old Fort');
  });
});

describe('parallel work', () => {
  it('runs the plan check while waiting for the diff event', async () => {
    const h: Harness = createHarness({
      // The diff event is only emitted from inside the plan check, so a graph that
      // waited for the diff before checking the plan would stall until the deadline.
      events: () => [],
      normalize: async () => {
        h.emit('UserInputDiffReady', { refinementId: lastId(h), needsClarification: false, userInput: updatedUserInput });
        h.emit('PlacesReady', { refinementId: lastId(h), searchFailed: false });
        h.emit('PlanRepairChecked', { refinementId: lastId(h), feasible: true, plan: newPlan });
        return ok({ steps: [] });
      },
    });
    const res = await refine(h);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('applied');
  });

  it('reads the diff while waiting for places', async () => {
    const h: Harness = createHarness({
      events: (p) => [['UserInputDiffReady', { refinementId: p.refinementId, needsClarification: false }]],
      // PlacesReady is emitted only from inside the diff read.
      diff: async () => {
        h.emit('PlacesReady', { refinementId: lastId(h), searchFailed: false });
        h.emit('PlanRepairChecked', { refinementId: lastId(h), feasible: true, plan: newPlan });
        return ok({ needsClarification: false });
      },
    });
    const res = await refine(h);
    expect(res.status).toBe(200);
    expect(res.body.planType).toBe('repaired');
  });
});

function lastId(h: Harness): string {
  const published = h.calls.filter((c) => c.url.includes('/events/RefinementRequested'));
  return (published[published.length - 1].body as RefinementRequestedPayload).refinementId;
}

describe('branches', () => {
  it('a regenerated event ends as applied/regenerated and never calls the fallback', async () => {
    const h = createHarness({ events: regeneratedEvents });
    const res = await refine(h);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'applied', planType: 'regenerated', plan: newPlan, message: 'Rebuilt your plan.' });
    expect(callsTo(h, '/api/repair/fallback')).toHaveLength(0);
  });

  it('constraints break after repair: calls the fallback and ends as fallback/fallback', async () => {
    const h = createHarness({ events: infeasibleEvents });
    const res = await refine(h);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'fallback', planType: 'fallback', plan: newPlan, message: 'Closest feasible plan' });
    const fallbackCalls = callsTo(h, '/api/repair/fallback');
    expect(fallbackCalls).toHaveLength(1);
    const sent = fallbackCalls[0].body as { refinementId: string; userInput: unknown };
    expect(sent.refinementId).toBe(lastId(h));
    expect(sent.userInput).toEqual(updatedUserInput);
  });

  it('a feasible repair-checked event never calls the fallback', async () => {
    const h = createHarness({ events: repairedEvents });
    await refine(h);
    expect(callsTo(h, '/api/repair/fallback')).toHaveLength(0);
  });

  it('a fallback 422 keeps the current plan with a clear message', async () => {
    const h = createHarness({
      events: infeasibleEvents,
      fallback: async () => ({ status: 422, body: { error: 'no feasible plan found' } }),
    });
    const res = await refine(h);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'kept_unchanged', plan: currentPlan });
    expect(res.body.message).toMatch(/No feasible plan/);
    expect(callsTo(h, '/api/repair/fallback')).toHaveLength(1);
  });

  it('a failing fallback keeps the current plan after one retry', async () => {
    const h = createHarness({ events: infeasibleEvents, fallback: async () => ({ status: 503, body: undefined }) });
    const res = await refine(h);
    expect(res.body).toMatchObject({ status: 'kept_unchanged', plan: currentPlan });
    expect(callsTo(h, '/api/repair/fallback')).toHaveLength(2);
  });

  it('ambiguous request: one combined question with suggested options, plan unchanged', async () => {
    const h = createHarness({
      events: (p) => [['UserInputDiffReady', { refinementId: p.refinementId, needsClarification: true }]],
      diff: async () =>
        ok({
          needsClarification: true,
          clarifyingQuestion: 'Do you mean museums or forts, and should shopping stay?',
          suggestedOptions: ['Museums', 'Forts', 'Keep shopping'],
        }),
    });
    const res = await refine(h);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'needs_clarification',
      clarifyingQuestion: 'Do you mean museums or forts, and should shopping stay?',
      suggestedOptions: ['Museums', 'Forts', 'Keep shopping'],
      plan: currentPlan,
      userInput,
    });
    expect(callsTo(h, '/api/discovery/places/')).toHaveLength(0);
    expect(callsTo(h, '/api/repair/fallback')).toHaveLength(0);
  });

  it('a failed place search keeps the plan unchanged with a clear message', async () => {
    const h = createHarness({
      events: (p) => [
        ['UserInputDiffReady', { refinementId: p.refinementId, needsClarification: false }],
        ['PlacesReady', { refinementId: p.refinementId, searchFailed: true }],
      ],
    });
    const res = await refine(h);
    expect(res.body).toMatchObject({ status: 'kept_unchanged', plan: currentPlan });
    expect(res.body.message).toMatch(/place search failed/i);
    expect(callsTo(h, '/api/discovery/places/')).toHaveLength(0);
  });

  it('a 404 from the places read is a failed search, not a crash', async () => {
    const h = createHarness({
      events: (p) => [
        ['UserInputDiffReady', { refinementId: p.refinementId, needsClarification: false }],
        ['PlacesReady', { refinementId: p.refinementId, searchFailed: false }],
      ],
      places: async () => ({ status: 404, body: { error: 'refinement not found' } }),
    });
    const res = await refine(h);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'kept_unchanged', plan: currentPlan });
    expect(res.body.message).toMatch(/place search failed/i);
  });

  it('tells the user when no places were found for an interest', async () => {
    const h = createHarness({
      events: repairedEvents,
      places: async () => ok({ placesByPreference: {}, searchFailed: false, noPlacesFound: ['Sightseeing'] }),
    });
    const res = await refine(h);
    expect(res.body.status).toBe('applied');
    expect(res.body.message).toContain('No places were found for: Sightseeing.');
  });

  it('a repaired plan event without a plan keeps the current plan', async () => {
    const h = createHarness({
      events: (p) => [
        ['UserInputDiffReady', { refinementId: p.refinementId, needsClarification: false }],
        ['PlacesReady', { refinementId: p.refinementId, searchFailed: false }],
        ['PlanRepairChecked', { refinementId: p.refinementId, feasible: true }],
      ],
    });
    const res = await refine(h);
    expect(res.body).toMatchObject({ status: 'kept_unchanged', plan: currentPlan });
  });

  it('a 400 from the plan check returns 400 without a retry', async () => {
    const h = createHarness({
      events: () => [],
      normalize: async () => ({ status: 400, body: { error: 'invalid plan' } }),
    });
    const res = await refine(h);
    expect(res.status).toBe(400);
    expect(callsTo(h, '/api/refine/plan/normalize')).toHaveLength(1);
  });

  it('a failing plan check keeps the current plan', async () => {
    const h = createHarness({ events: () => [], normalize: async () => ({ status: 503, body: undefined }) });
    const res = await refine(h);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'kept_unchanged', plan: currentPlan });
    expect(callsTo(h, '/api/refine/plan/normalize')).toHaveLength(2);
  });

  it('a failing publish keeps the current plan', async () => {
    const h = createHarness({ publish: async () => ({ status: 503, body: undefined }) });
    const res = await refine(h);
    expect(res.body).toMatchObject({ status: 'kept_unchanged', plan: currentPlan });
    expect(callsTo(h, '/api/refine/plan/normalize')).toHaveLength(0);
  });

  it('a failing diff read keeps the current plan', async () => {
    const h = createHarness({ events: repairedEvents, diff: async () => ({ status: 500, body: undefined }) });
    const res = await refine(h);
    expect(res.body).toMatchObject({ status: 'kept_unchanged', plan: currentPlan });
    expect(callsTo(h, '/api/intent/diffs/')).toHaveLength(2);
  });

  it('a failing places read keeps the current plan', async () => {
    const h = createHarness({ events: repairedEvents, places: async () => ({ status: 500, body: undefined }) });
    const res = await refine(h);
    expect(res.body).toMatchObject({ status: 'kept_unchanged', plan: currentPlan });
  });
});

describe('time limit', () => {
  it('returns 504 with the current plan kept when the agents never answer', async () => {
    const h = createHarness({ events: () => [] }, { REFINEMENT_TIME_LIMIT_MS: '300', PER_CALL_TIMEOUT_MS: '100' });
    const started = Date.now();
    const res = await refine(h);
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(res.status).toBe(504);
    expect(res.body.status).toBe('kept_unchanged');
    expect(res.body.plan).toEqual(currentPlan);
    expect(res.body.message).toMatch(/too long/);
    const published = callsTo(h, '/events/RefinementRequested')[0].body as RefinementRequestedPayload;
    expect((await h.runtime.store.get(published.refinementId))?.outcome).toBe('kept_unchanged');
  });

  it('returns 504 when a downstream call stalls past the limit', async () => {
    const h = createHarness(
      {
        events: repairedEvents,
        diff: () => new Promise(() => undefined),
      },
      { REFINEMENT_TIME_LIMIT_MS: '150', PER_CALL_TIMEOUT_MS: '100' },
    );
    const res = await refine(h);
    expect(res.status).toBe(504);
    expect(res.body).toMatchObject({ status: 'kept_unchanged', plan: currentPlan });
  });

  it('ignores a late event after the run has ended', async () => {
    const h = createHarness({ events: () => [] }, { REFINEMENT_TIME_LIMIT_MS: '200', PER_CALL_TIMEOUT_MS: '100' });
    await refine(h);
    const id = lastId(h);
    const res = await request(h.app).post('/events/PlanRegenerated').send({ refinementId: id, plan: newPlan });
    expect(res.body).toEqual({ accepted: false });
    expect((await h.runtime.store.get(id))?.outcome).toBe('kept_unchanged');
  });
});

describe('compiled graph', () => {
  it('runs to a terminal state when invoked directly with the run state', async () => {
    const h = createHarness({ events: repairedEvents });
    const refinementId = 'direct-run';
    h.runtime.bus.openRun(refinementId);
    await h.runtime.store.create({ refinementId, step: 'start', deadlineAt: 0, outcome: 'pending' });
    const graph = buildRefineGraph({
      clients: h.runtime.clients,
      bus: h.runtime.bus,
      store: h.runtime.store,
      deadline: new Deadline(h.config.timeLimitMs),
    });
    const final = await graph.invoke({ refinementId, request: refineBody });
    expect(final.result).toMatchObject({ status: 'applied', planType: 'repaired' });
    expect(final.planCheck?.steps).toBeDefined();
    expect(final.diffEvent?.needsClarification).toBe(false);
    expect(final.places?.searchFailed).toBe(false);
  });
});
