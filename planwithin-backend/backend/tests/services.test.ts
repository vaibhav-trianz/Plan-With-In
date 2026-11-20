/**
 * Strict service variants and the generator additions, run against the REAL service modules with
 * only the HTTP transport (axios / fetch) replaced. No network, MongoDB or API key is needed.
 */
import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";

interface Leg {
  travelTimeMinutes: number;
  distanceKm: number;
  travelCost: number;
}

interface Point {
  lat: number;
  lng: number;
}

interface HttpConfig {
  params?: { q?: string; bounded?: number };
  headers?: Record<string, string>;
  timeout?: number;
  signal?: AbortSignal;
}

interface HttpReply {
  status: number;
  data: unknown;
}

interface AxiosLike {
  get: (url: string, config?: HttpConfig) => Promise<HttpReply>;
  post: (url: string, body: unknown, config?: HttpConfig) => Promise<HttpReply>;
}

interface PlaceResult {
  name: string;
  lat: number;
  lng: number;
}

interface NormalizedPlace {
  name: string;
  lat: number;
  lng: number;
  category: string;
  averageTime: number;
}

const axios = require("axios") as AxiosLike;
const maps = require("../src/services/mapsService") as {
  mapPreferenceToOSM: (preference: string, tag?: unknown) => string;
  getNearbyPlaces: (args: { lat: number; lng: number; preference: string; tag?: string }) => Promise<PlaceResult[]>;
  getNearbyPlacesStrict: (args: {
    lat: number;
    lng: number;
    preference: string;
    tag?: string;
    timeoutMs?: number;
    signal?: AbortSignal;
  }) => Promise<PlaceResult[]>;
};
const routing = require("../src/services/routingService") as {
  getTravelTimeAndDistance: (args: { from: Point; to: Point }) => Promise<Leg>;
  getTravelTimeAndDistanceStrict: (args: { from: Point; to: Point; timeoutMs?: number; signal?: AbortSignal }) => Promise<Leg>;
};
const hubService = require("../src/services/transportHubService") as {
  getNearbyTransportHubs: (args: Point) => Promise<Array<{ name: string; type: string; lat: number; lng: number }>>;
  getNearbyTransportHubsStrict: (args: Point & { timeoutMs?: number; signal?: AbortSignal }) => Promise<
    Array<{ name: string; type: string; lat: number; lng: number }>
  >;
};
const discovery = require("../src/services/placeDiscovery") as {
  discoverPlaces: (args: { userLocation: Point; preference: string }) => Promise<NormalizedPlace[]>;
  discoverPlacesStrict: (args: {
    userLocation: Point;
    preference: string;
    tag?: string;
    timeoutMs?: number;
    signal?: AbortSignal;
  }) => Promise<NormalizedPlace[]>;
};

interface PlanStepOut {
  action: string;
  description: string;
  location: string;
  time: number;
  cost: number;
  preference?: string;
  placeName?: string;
  toPlaceName?: string;
  toHub?: boolean;
  lat?: number;
  lng?: number;
}

interface PlanOut {
  status: string;
  error?: string;
  bestPlan?: { steps: PlanStepOut[]; totalTimeUsed: number; totalCost: number; origin?: Point };
}

type Planner = (
  userInput: Record<string, unknown>,
  placesByPreference: Record<string, Array<Record<string, unknown>>>,
  getRoute: (args: { from: Point; to: Point }) => Promise<Pick<Leg, "travelTimeMinutes" | "travelCost">>
) => Promise<PlanOut>;
const generatePlan = require("../src/services/planGeneratorService") as Planner;

const originalGet = axios.get;
const originalPost = axios.post;
const originalFetch = globalThis.fetch;

afterEach(() => {
  axios.get = originalGet;
  axios.post = originalPost;
  globalThis.fetch = originalFetch;
});

const HERE: Point = { lat: 12.9, lng: 77.6 };
const NOMINATIM_FORT = [{ display_name: "Old Fort, Bengaluru, India", lat: "12.91", lon: "77.61" }];

describe("mapPreferenceToOSM (CU3)", () => {
  it("returns the sanitized tag when given and the table value otherwise", () => {
    assert.equal(maps.mapPreferenceToOSM("sightseeing", "historic sites"), "historic sites");
    assert.equal(maps.mapPreferenceToOSM("sightseeing"), "tourism");
    assert.equal(maps.mapPreferenceToOSM("eating"), "restaurant");
    assert.equal(maps.mapPreferenceToOSM("unknown"), "park");
  });

  it("keeps only letters, digits, space and hyphen, up to 40 characters", () => {
    assert.equal(maps.mapPreferenceToOSM("peace", "old-town; DROP <b>TABLE</b> 42"), "old-town DROP bTABLEb 42");
    assert.equal(maps.mapPreferenceToOSM("peace", "x".repeat(60)).length, 40);
    assert.equal(maps.mapPreferenceToOSM("peace", "!!!"), "park");
    assert.equal(maps.mapPreferenceToOSM("peace", 42), "park");
  });
});

describe("getNearbyPlacesStrict (CU3)", () => {
  it("sends the tag, timeout and signal and returns the same place objects", async () => {
    const seen: { url: string; config?: HttpConfig } = { url: "" };
    axios.get = (url, config) => {
      seen.url = url;
      seen.config = config;
      return Promise.resolve({ status: 200, data: NOMINATIM_FORT });
    };
    const controller = new AbortController();
    const places = await maps.getNearbyPlacesStrict({
      ...HERE,
      preference: "sightseeing",
      tag: "historic sites",
      timeoutMs: 800,
      signal: controller.signal
    });
    assert.match(seen.url, /nominatim/);
    assert.equal(seen.config?.params?.q, "historic sites");
    assert.equal(seen.config?.timeout, 800);
    assert.equal(seen.config?.signal, controller.signal);
    assert.deepEqual(places.map((place) => [place.name, place.lat, place.lng]), [["Old Fort", 12.91, 77.61]]);
  });

  it("throws on a network error, a non-2xx status and a malformed answer", async () => {
    axios.get = () => Promise.reject(new Error("network down"));
    await assert.rejects(maps.getNearbyPlacesStrict({ ...HERE, preference: "eating" }), /network down/);

    axios.get = () => Promise.resolve({ status: 503, data: [] });
    await assert.rejects(maps.getNearbyPlacesStrict({ ...HERE, preference: "eating" }), /503/);

    axios.get = () => Promise.resolve({ status: 200, data: { error: "x" } });
    await assert.rejects(maps.getNearbyPlacesStrict({ ...HERE, preference: "eating" }), /malformed/);
  });

  it("returns an empty list only when the search really found nothing", async () => {
    axios.get = () => Promise.resolve({ status: 200, data: [] });
    assert.deepEqual(await maps.getNearbyPlacesStrict({ ...HERE, preference: "eating" }), []);
  });

  it("leaves getNearbyPlaces returning an empty list on error", async () => {
    axios.get = () => Promise.reject(new Error("network down"));
    assert.deepEqual(await maps.getNearbyPlaces({ ...HERE, preference: "eating" }), []);
  });
});

describe("getTravelTimeAndDistanceStrict (CU4)", () => {
  const summary = { features: [{ properties: { summary: { distance: 10000, duration: 600 } } }] };

  it("uses the ORS request and cost formula with the API key from the environment", async () => {
    process.env.ORS_API_KEY = "test-ors-key";
    const seen: { url: string; body?: unknown; config?: HttpConfig } = { url: "" };
    axios.post = (url, body, config) => {
      seen.url = url;
      seen.body = body;
      seen.config = config;
      return Promise.resolve({ status: 200, data: summary });
    };
    const leg = await routing.getTravelTimeAndDistanceStrict({
      from: HERE,
      to: { lat: 13, lng: 77.7 },
      timeoutMs: 900
    });
    assert.match(seen.url, /openrouteservice\.org\/v2\/directions\/driving-car\/geojson$/);
    assert.deepEqual(seen.body, { coordinates: [[77.6, 12.9], [77.7, 13]], preference: "fastest" });
    assert.equal(seen.config?.headers?.Authorization, process.env.ORS_API_KEY);
    assert.equal(seen.config?.timeout, 900);
    assert.deepEqual(leg, { travelTimeMinutes: 23, distanceKm: 10, travelCost: 120 });
  });

  it("throws on an error, a bad status or a malformed answer and never estimates", async () => {
    const args = { from: HERE, to: { lat: 13, lng: 77.7 } };
    axios.post = () => Promise.reject(new Error("timeout of 900ms exceeded"));
    await assert.rejects(routing.getTravelTimeAndDistanceStrict(args), /timeout/);

    axios.post = () => Promise.resolve({ status: 429, data: summary });
    await assert.rejects(routing.getTravelTimeAndDistanceStrict(args), /429/);

    axios.post = () => Promise.resolve({ status: 200, data: { features: [] } });
    await assert.rejects(routing.getTravelTimeAndDistanceStrict(args), /malformed/);

    await assert.rejects(routing.getTravelTimeAndDistanceStrict({ from: { lat: Number.NaN, lng: 1 }, to: args.to }), /Invalid coordinate/);
  });

  it("keeps the 5 km estimate of getTravelTimeAndDistance on error", async () => {
    axios.post = () => Promise.reject(new Error("down"));
    const leg = await routing.getTravelTimeAndDistance({ from: HERE, to: { lat: 13, lng: 77.7 } });
    assert.deepEqual(leg, { travelTimeMinutes: 15, distanceKm: 5, travelCost: 60 });
  });
});

describe("getNearbyTransportHubsStrict (CU5)", () => {
  const station = [{ display_name: "Central Station, City", lat: "12.95", lon: "77.65", address: {} }];
  const airport = [{ display_name: "City Airport, City", lat: "13.2", lon: "77.7", address: { aeroway: "aerodrome" } }];

  it("runs both hub queries in parallel and returns the same hub objects", async () => {
    let started = 0;
    let startedWhenFirstAnswered = -1;
    const bodies = [station, airport];
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const index = started;
      started += 1;
      assert.ok(init?.signal, "a signal is passed to every query");
      await new Promise<void>((resolve) => setImmediate(resolve));
      if (startedWhenFirstAnswered < 0) startedWhenFirstAnswered = started;
      return new Response(JSON.stringify(bodies[index]), { status: 200 });
    }) as typeof fetch;

    const hubs = await hubService.getNearbyTransportHubsStrict({ ...HERE, timeoutMs: 500 });
    assert.equal(startedWhenFirstAnswered, 2);
    assert.deepEqual(hubs, [
      { name: "Central Station", type: "RAILWAY", lat: 12.95, lng: 77.65 },
      { name: "City Airport", type: "AIRPORT", lat: 13.2, lng: 77.7 }
    ]);
  });

  it("returns an empty list when no hub exists", async () => {
    globalThis.fetch = (() => Promise.resolve(new Response("[]", { status: 200 }))) as typeof fetch;
    assert.deepEqual(await hubService.getNearbyTransportHubsStrict(HERE), []);
  });

  it("throws when either query fails, answers badly or times out", async () => {
    let call = 0;
    globalThis.fetch = (() => {
      call += 1;
      return Promise.resolve(call === 1 ? new Response(JSON.stringify(station), { status: 200 }) : new Response("no", { status: 500 }));
    }) as typeof fetch;
    await assert.rejects(hubService.getNearbyTransportHubsStrict(HERE), /500/);

    globalThis.fetch = (() => Promise.resolve(new Response('{"not":"a list"}', { status: 200 }))) as typeof fetch;
    await assert.rejects(hubService.getNearbyTransportHubsStrict(HERE), /malformed/);

    globalThis.fetch = ((_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      })) as typeof fetch;
    await assert.rejects(hubService.getNearbyTransportHubsStrict({ ...HERE, timeoutMs: 20 }));
  });

  it("keeps getNearbyTransportHubs returning an empty list on error", async () => {
    globalThis.fetch = (() => Promise.reject(new Error("down"))) as typeof fetch;
    assert.deepEqual(await hubService.getNearbyTransportHubs(HERE), []);
  });
});

describe("discoverPlacesStrict (CU7)", () => {
  it("normalizes places through normalizePlace with a lowercase category", async () => {
    axios.get = () => Promise.resolve({ status: 200, data: NOMINATIM_FORT });
    const places = await discovery.discoverPlacesStrict({ userLocation: HERE, preference: "Sightseeing", tag: "historic sites" });
    assert.equal(places.length, 1);
    assert.equal(places[0]?.name, "Old Fort");
    assert.equal(places[0]?.category, "sightseeing");
    assert.equal(places[0]?.averageTime, 90);
    assert.equal(places[0]?.lat, 12.91);
  });

  it("throws on an external failure but returns an empty list for a real empty result", async () => {
    axios.get = () => Promise.reject(new Error("OSM down"));
    await assert.rejects(discovery.discoverPlacesStrict({ userLocation: HERE, preference: "eating" }), /OSM down/);
    assert.deepEqual(await discovery.discoverPlaces({ userLocation: HERE, preference: "eating" }), []);

    axios.get = () => Promise.resolve({ status: 200, data: [] });
    assert.deepEqual(await discovery.discoverPlacesStrict({ userLocation: HERE, preference: "eating" }), []);
  });
});

describe("generatePlan additions (CU6)", () => {
  const input = { ...HERE, totalTime: 300, bufferTime: 30, budget: { type: "ANY" }, preferences: ["eating"] };
  const places = { eating: [{ name: "Cafe", lat: 12.91, lng: 77.61, fullAddress: "Cafe road", averageTime: 60, averageSpend: 100 }] };
  const route = (): Promise<{ travelTimeMinutes: number; travelCost: number }> =>
    Promise.resolve({ travelTimeMinutes: 10, travelCost: 20 });

  it("keeps the same steps, times, costs and totals when no hub is given, and adds the optional fields", async () => {
    const result = await generatePlan(input, places, route);
    assert.equal(result.status, "SUCCESS");
    const plan = result.bestPlan;
    assert.ok(plan);
    assert.deepEqual(plan.steps.map((step) => step.action), ["TRAVEL", "ACTIVITY", "RETURN"]);
    assert.deepEqual(plan.steps.map((step) => [step.time, step.cost]), [[10, 20], [60, 100], [10, 20]]);
    assert.equal(plan.totalTimeUsed, 110);
    assert.equal(plan.totalCost, 140);
    assert.deepEqual(plan.origin, HERE);

    const [travel, activity, back] = plan.steps;
    assert.equal(travel?.toPlaceName, "Cafe");
    assert.equal(activity?.preference, "eating");
    assert.equal(activity?.placeName, "Cafe");
    assert.equal(activity?.lat, 12.91);
    assert.equal(activity?.lng, 77.61);
    assert.equal(back?.location, "Original Starting Point");
    assert.equal(back?.toHub, undefined);
  });

  it("sends the RETURN step to the hub when anchorHub is set", async () => {
    const hub = { name: "Central Station", type: "RAILWAY", lat: 12.95, lng: 77.7 };
    const result = await generatePlan({ ...input, anchorHub: hub }, places, route);
    const plan = result.bestPlan;
    assert.ok(plan);
    const baseline = (await generatePlan(input, places, route)).bestPlan;
    assert.deepEqual(plan.steps.slice(0, -1), baseline?.steps.slice(0, -1));

    const back = plan.steps[plan.steps.length - 1];
    assert.equal(back?.action, "RETURN");
    assert.equal(back?.toHub, true);
    assert.match(back?.description ?? "", /Central Station/);
    assert.equal(back?.location, "Central Station");
    assert.equal(back?.lat, 12.95);
    assert.equal(back?.lng, 77.7);
  });

  it("still reports FAILED when nothing fits", async () => {
    const result = await generatePlan({ ...input, totalTime: 40 }, places, route);
    assert.equal(result.status, "FAILED");
  });
});
