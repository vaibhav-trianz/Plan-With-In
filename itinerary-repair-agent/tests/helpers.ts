import { loadConfig } from "../src/config";
import type { AppConfig } from "../src/config";
import type { ChatModel } from "../src/llm";
import { signServiceToken } from "../src/auth";
import { silentLogger } from "../src/logger";
import { createRuntime } from "../src/runtime";
import type { Runtime } from "../src/runtime";
import { buildGraph } from "../src/graph";
import { EventProcessor } from "../src/intake";
import { dryRunFetch } from "../src/transport";
import type { FetchFn, HttpResponseLike } from "../src/http";
import type { Place, Plan, PlacesReadyEvent, Step } from "../src/types";

/** Real-path configuration (DRY_RUN off) built from the test env file values; extra keys override. */
export function testConfig(extra: Record<string, string> = {}): AppConfig {
  return loadConfig({ ...process.env, DRY_RUN: "false", ...extra });
}

export interface RecordedCall {
  method: string;
  url: string;
  path: string;
  body: unknown;
  headers: Record<string, string>;
}

export interface Reply {
  status: number;
  body: unknown;
}

export type Handler = Reply | ((call: RecordedCall) => Reply | Promise<Reply>);

interface Route {
  method: string;
  match: string | RegExp;
  handler: Handler;
}

/** Fetch double: records every call, answers from registered routes, else from the deterministic stub transport. */
export class FakeNetwork {
  readonly calls: RecordedCall[] = [];
  private readonly routes: Route[] = [];

  on(method: string, match: string | RegExp, handler: Handler): this {
    this.routes.unshift({ method, match, handler });
    return this;
  }

  count(match: string | RegExp, method?: string): number {
    return this.calls.filter((c) => this.matches(c.path, match) && (method === undefined || c.method === method)).length;
  }

  paths(): string[] {
    return this.calls.map((c) => `${c.method} ${c.path}`);
  }

  private matches(path: string, match: string | RegExp): boolean {
    return typeof match === "string" ? path === match : match.test(path);
  }

  readonly fetchFn: FetchFn = async (url, init) => {
    const parsed = new URL(url);
    const call: RecordedCall = {
      method: init.method,
      url,
      path: parsed.pathname,
      body: init.body ? (JSON.parse(init.body) as unknown) : undefined,
      headers: init.headers,
    };
    this.calls.push(call);
    const route = this.routes.find((r) => r.method === call.method && this.matches(call.path, r.match));
    if (!route) return dryRunFetch(url, init);
    const reply = typeof route.handler === "function" ? await route.handler(call) : route.handler;
    const response: HttpResponseLike = { status: reply.status, text: async () => JSON.stringify(reply.body) };
    return response;
  };
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function bearer(config: AppConfig): string {
  return `Bearer ${signServiceToken(config.signingSecret, "refinement-orchestrator")}`;
}

/** A plan with one TRAVEL + ACTIVITY pair per preference and a closing RETURN step. */
export function makePlan(preferences: string[]): Plan {
  const steps: Step[] = [];
  preferences.forEach((pref, i) => {
    steps.push({ action: "TRAVEL", description: `Head towards ${pref} spot ${i}`, location: `Addr ${pref} ${i}`, time: 10, cost: 5 });
    steps.push({
      action: "ACTIVITY",
      description: `${pref.toUpperCase()}: ${pref} spot ${i}`,
      location: `Addr ${pref} ${i}`,
      time: 60,
      cost: 100,
      preference: pref,
      lat: 12.9 + i * 0.01,
      lng: 77.5 + i * 0.01,
    });
  });
  steps.push({ action: "RETURN", description: "Complete your journey and return home", location: "Original Starting Point", time: 15, cost: 8 });
  return { steps, totalCost: "100", totalTimeUsed: "200", address: "Home Base", planType: "generated" };
}

export function makePlace(name: string, lat: number, lng: number, rating = 4): Place {
  return { name, lat, lng, rating, fullAddress: `${name} Street`, averageTime: 45, averageSpend: 50 };
}

export interface ScenarioOptions {
  plan: Plan;
  diff?: Record<string, unknown>;
  places?: Record<string, Place[]>;
  noPlacesFound?: string[];
  searchFailed?: boolean;
  userInput?: Record<string, unknown>;
  preferences?: string[];
  returnToHub?: boolean;
  feasibility?: { feasible: boolean; timeOk: boolean; budgetOk: boolean; returnLegOk: boolean };
}

export const FEASIBLE = { feasible: true, timeOk: true, budgetOk: true, returnLegOk: true };

/** Registers the read operations for a refinement scenario on the fake network. */
export function arrange(net: FakeNetwork, opts: ScenarioOptions): void {
  const prefs = opts.preferences ?? [];
  net.on("GET", /^\/api\/intent\/diffs\//, {
    status: 200,
    body: { needsClarification: false, affectedSteps: [], preferencesAdded: [], preferencesRemoved: [], ...opts.diff },
  });
  net.on("GET", /^\/api\/discovery\/places\//, {
    status: 200,
    body: { placesByPreference: opts.places ?? {}, searchFailed: opts.searchFailed ?? false, noPlacesFound: opts.noPlacesFound ?? [] },
  });
  net.on("POST", "/api/refine/plan/normalize", { status: 200, body: opts.plan });
  net.on("POST", "/api/refine/user-input/normalize", {
    status: 200,
    body: { preferences: prefs, totalTime: 480, budget: 1000, location: { lat: 12.9, lng: 77.5 }, returnToHub: opts.returnToHub ?? false, bufferTime: 30 },
  });
  net.on("POST", "/api/refine/plan/feasibility", { status: 200, body: opts.feasibility ?? FEASIBLE });
  net.on("POST", "/api/refine/plan/legs/recompute", (call) => {
    const body = call.body as { plan: Plan; affectedSteps: number[] };
    const steps = body.plan.steps.map((s, i) => (body.affectedSteps.includes(i) ? { ...s, time: 7, cost: 3 } : s));
    return { status: 200, body: { plan: { ...body.plan, steps }, routingCalls: body.affectedSteps.length } };
  });
  net.on("POST", "/api/refine/plan/return-leg", (call) => ({ status: 200, body: { plan: (call.body as { plan: Plan }).plan, hubName: "Central Hub" } }));
}

export function placesReadyEvent(plan: Plan, extra: Partial<PlacesReadyEvent> = {}): PlacesReadyEvent {
  return { refinementId: "ref-1", searchFailed: false, userInput: { totalTime: 480 }, currentPlan: plan as unknown as Record<string, unknown>, ...extra };
}

export function buildProcessor(net: FakeNetwork, config: AppConfig = testConfig(), model?: ChatModel): { rt: Runtime; processor: EventProcessor; graph: ReturnType<typeof buildGraph> } {
  const rt = createRuntime(config, { fetchFn: net.fetchFn, logger: silentLogger, model });
  const graph = buildGraph(rt);
  return { rt, processor: new EventProcessor(rt, graph), graph };
}

export function eventBodies(net: FakeNetwork, eventPath: string): Array<Record<string, unknown>> {
  return net.calls.filter((c) => c.path === eventPath).map((c) => c.body as Record<string, unknown>);
}
