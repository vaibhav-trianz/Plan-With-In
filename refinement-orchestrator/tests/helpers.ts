import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, type Config } from '../src/config';
import { createRuntime, type Runtime } from '../src/runtime';
import { createApp } from '../src/app';
import type { HttpRequest, HttpResponse, Transport } from '../src/http';
import type { EventName, JsonObject, RefinementRequestedPayload } from '../src/types';
import type { Express } from 'express';

/** Parses the KEY=VALUE lines of .env.test. */
export function readTestEnv(): Record<string, string> {
  const raw = readFileSync(join(__dirname, '..', '.env.test'), 'utf8');
  const env: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    env[trimmed.slice(0, idx)] = trimmed.slice(idx + 1);
  }
  return env;
}

/** Config built through the same module the service uses, from .env.test plus overrides. */
export function testConfig(overrides: Record<string, string> = {}): Config {
  return loadConfig({ ...readTestEnv(), ...overrides });
}

export const currentPlan: JsonObject = {
  address: '12 Example Street',
  totalCost: '40',
  totalTimeUsed: '300',
  steps: [
    { action: 'Shopping at Mall', category: 'Shopping' },
    { action: 'Lunch at Cafe', category: 'Food' },
  ],
};

export const userInput: JsonObject = { preferences: ['Shopping', 'Food'], totalTime: 300, budget: 100 };

export const refineBody = {
  userInput,
  currentPlan,
  requestText: 'no shopping, add historical places',
};

export const newPlan: JsonObject = {
  address: '12 Example Street',
  totalCost: '35',
  totalTimeUsed: '280',
  steps: [{ action: 'Fort visit', category: 'Sightseeing' }],
};

export const updatedUserInput: JsonObject = { preferences: ['Sightseeing', 'Food'], totalTime: 300, budget: 100 };

export const placesPayload = { placesByPreference: { Sightseeing: [{ name: 'Old Fort' }] }, searchFailed: false };

export type Responder = (request: HttpRequest) => HttpResponse | Promise<HttpResponse>;

export interface Scenario {
  /** Events the faked agents emit once RefinementRequested is published. */
  events?: (payload: RefinementRequestedPayload) => Array<[EventName, Record<string, unknown>]>;
  normalize?: Responder;
  diff?: Responder;
  places?: Responder;
  fallback?: Responder;
  publish?: Responder;
}

export const ok = (body: unknown): HttpResponse => ({ status: 200, body });

export interface Harness {
  app: Express;
  runtime: Runtime;
  config: Config;
  calls: HttpRequest[];
  /** Delivers an event the way a faked agent would. */
  emit: (name: EventName, body: Record<string, unknown>) => void;
}

/** Builds the real app and runtime with every dependency faked at the transport boundary. */
export function createHarness(scenario: Scenario = {}, overrides: Record<string, string> = {}): Harness {
  const config = testConfig(overrides);
  const calls: HttpRequest[] = [];
  let runtimeRef: Runtime | undefined;

  const transport: Transport = async (request) => {
    calls.push(request);
    const { urls } = config;
    if (request.url === `${urls.intentAgent}/events/RefinementRequested`) {
      const payload = request.body as RefinementRequestedPayload;
      const emitted = scenario.events?.(payload) ?? [];
      setTimeout(() => {
        for (const [name, body] of emitted) {
          void runtimeRef?.bus.receive(name, body);
        }
      }, 5);
      return scenario.publish ? scenario.publish(request) : ok({ accepted: true });
    }
    if (request.url === `${urls.planwithinBackend}/api/refine/plan/normalize`) {
      return scenario.normalize ? scenario.normalize(request) : ok({ steps: currentPlan.steps, address: '12 Example Street' });
    }
    if (request.url.startsWith(`${urls.intentAgent}/api/intent/diffs/`)) {
      return scenario.diff ? scenario.diff(request) : ok({ needsClarification: false });
    }
    if (request.url.startsWith(`${urls.placeDiscoveryAgent}/api/discovery/places/`)) {
      return scenario.places ? scenario.places(request) : ok(placesPayload);
    }
    if (request.url === `${urls.itineraryRepairAgent}/api/repair/fallback`) {
      return scenario.fallback
        ? scenario.fallback(request)
        : ok({ plan: newPlan, planType: 'fallback', message: 'Closest feasible plan' });
    }
    return { status: 404, body: undefined };
  };

  const runtime = createRuntime(config, { transport });
  runtimeRef = runtime;
  const emit = (name: EventName, body: Record<string, unknown>): void => {
    void runtime.bus.receive(name, body);
  };
  return { app: createApp(() => runtime), runtime, config, calls, emit };
}

/** Event script for a refinement that is repaired within constraints. */
export const repairedEvents = (p: RefinementRequestedPayload): Array<[EventName, Record<string, unknown>]> => [
  ['UserInputDiffReady', { refinementId: p.refinementId, needsClarification: false, userInput: updatedUserInput }],
  ['PlacesReady', { refinementId: p.refinementId, searchFailed: false }],
  ['PlanRepairChecked', { refinementId: p.refinementId, feasible: true, plan: newPlan, planType: 'repaired' }],
];
