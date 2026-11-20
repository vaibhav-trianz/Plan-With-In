import request from 'supertest';
import { app as defaultApp } from '../src/app';
import { createHarness, refineBody, repairedEvents, newPlan, updatedUserInput } from './helpers';

interface Layer {
  route?: { path: string; methods: Record<string, boolean> };
  name?: string;
  handle?: { stack?: Layer[] };
}

function listRoutes(stack: Layer[]): string[] {
  const out: string[] = [];
  for (const layer of stack) {
    if (layer.route) {
      for (const method of Object.keys(layer.route.methods)) {
        out.push(`${method.toUpperCase()} ${layer.route.path}`);
      }
    } else if (layer.handle?.stack) {
      out.push(...listRoutes(layer.handle.stack));
    }
  }
  return out;
}

describe('app', () => {
  it('imports cleanly and exports an express app', () => {
    expect(typeof defaultApp).toBe('function');
  });

  it('GET /health returns 200 with a status string', async () => {
    const { app } = createHarness();
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(typeof res.body.status).toBe('string');
  });

  it('serves health, POST /api/plans/refine and the four consumed-event routes only', () => {
    const { app } = createHarness();
    const stack = (app as unknown as { _router: { stack: Layer[] } })._router.stack;
    expect(listRoutes(stack).sort()).toEqual(
      [
        'GET /health',
        'POST /api/plans/refine',
        'POST /events/UserInputDiffReady',
        'POST /events/PlacesReady',
        'POST /events/PlanRegenerated',
        'POST /events/PlanRepairChecked',
      ].sort(),
    );
  });

  it.each(['userInput', 'currentPlan', 'requestText'])('POST /api/plans/refine without %s returns 400', async (field) => {
    const { app, calls } = createHarness();
    const body: Record<string, unknown> = { ...refineBody };
    delete body[field];
    const res = await request(app).post('/api/plans/refine').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('invalid request');
    expect(calls).toHaveLength(0);
  });

  it('POST /api/plans/refine rejects a malformed JSON body with 400', async () => {
    const { app } = createHarness();
    const res = await request(app)
      .post('/api/plans/refine')
      .set('content-type', 'application/json')
      .send('{not json');
    expect(res.status).toBe(400);
  });

  it('POST /api/plans/refine returns the contract response shape for an applied refinement', async () => {
    const { app } = createHarness({ events: repairedEvents });
    const res = await request(app).post('/api/plans/refine').send(refineBody);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'applied',
      planType: 'repaired',
      plan: newPlan,
      userInput: updatedUserInput,
    });
    expect(res.body.placesByPreference).toBeDefined();
  });

  it('POST /events/PlacesReady for an unknown run is dropped with accepted false', async () => {
    const { app } = createHarness();
    const res = await request(app)
      .post('/events/PlacesReady')
      .send({ refinementId: 'no-such-run', searchFailed: false });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ accepted: false });
  });

  it('POST /events/PlanRepairChecked with an invalid payload returns 400', async () => {
    const { app } = createHarness();
    const res = await request(app).post('/events/PlanRepairChecked').send({ refinementId: 'x' });
    expect(res.status).toBe(400);
  });
});
