/**
 * Refine routes against the real Express app. Only the three external-call services are stubbed
 * (see support.ts), so the routes, tools, retry runtime and caches under test are the shipped ones.
 */
import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import {
  ORIGIN,
  app,
  behaviour,
  calls,
  distanceLeg,
  externalCalls,
  generateBody,
  makePlaces,
  resetStubs,
  samplePlan,
  seenPlaceArgs,
  type JsonObject,
  type Point
} from "./support";

interface Step {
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

interface PlanBody {
  steps: Step[];
  totalTimeUsed: number | string;
  totalCost: number | string;
  address?: string;
  planType?: string;
  origin?: Point;
}

interface ErrorBody {
  error: string;
}

const DEADLINE_HEADER = "X-Refine-Deadline";
/** An absolute epoch-ms deadline far in the past. */
const EXPIRED_DEADLINE = "100000000001";

function typedInput(overrides: JsonObject = {}): JsonObject {
  return {
    budget: 0,
    location: { ...ORIGIN },
    totalTime: 480,
    bufferTime: 30,
    preferences: ["sightseeing", "eating"],
    returnToHub: false,
    ...overrides
  };
}

function stepsOf(plan: JsonObject): Step[] {
  return plan.steps as Step[];
}

beforeEach(() => {
  resetStubs();
});

describe("GET /health", () => {
  it("answers 200 {status: ok} without any external call", async () => {
    const res = await request(app).get("/health");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { status: "ok" });
    assert.equal(externalCalls(), 0);
  });
});

describe("POST /api/refine/user-input/normalize", () => {
  it("maps the loose generate-style body and applies the defaults", async () => {
    const res = await request(app)
      .post("/api/refine/user-input/normalize")
      .send({ lat: "12.9", lng: 77.6, totalTime: "300", budget: { type: "ANY" } });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, {
      budget: 0,
      location: { lat: 12.9, lng: 77.6 },
      totalTime: 300,
      bufferTime: 30,
      preferences: ["peace"],
      returnToHub: false
    });
  });

  it("accepts the typed shape (also wrapped in userInput) and lowercases preferences", async () => {
    const res = await request(app)
      .post("/api/refine/user-input/normalize")
      .send({ userInput: typedInput({ budget: 1500.5, bufferTime: 45, preferences: ["Eating", "SHOPPING"], returnToHub: true }) });
    assert.equal(res.status, 200);
    assert.equal(res.body.budget, 1500.5);
    assert.equal(res.body.bufferTime, 45);
    assert.deepEqual(res.body.preferences, ["eating", "shopping"]);
    assert.equal(res.body.returnToHub, true);
  });

  it("treats a LIMIT budget as its amount", async () => {
    const res = await request(app)
      .post("/api/refine/user-input/normalize")
      .send({ lat: 12.9, lng: 77.6, totalTime: 300, budget: { type: "LIMIT", amount: 800 } });
    assert.equal(res.status, 200);
    assert.equal(res.body.budget, 800);
  });

  const invalid: Array<[string, JsonObject]> = [
    ["a missing location", { totalTime: 300 }],
    ["a non-numeric location", { lat: "north", lng: 77.6, totalTime: 300 }],
    ["a missing totalTime", { lat: 12.9, lng: 77.6 }],
    ["a non-numeric totalTime", { lat: 12.9, lng: 77.6, totalTime: "soon" }],
    ["a negative budget", { lat: 12.9, lng: 77.6, totalTime: 300, budget: -5 }],
    ["an unknown preference", { lat: 12.9, lng: 77.6, totalTime: 300, preferences: ["museums"] }]
  ];
  for (const [name, body] of invalid) {
    it(`rejects ${name} with 400 and a message`, async () => {
      const res = await request(app).post("/api/refine/user-input/normalize").send(body);
      assert.equal(res.status, 400);
      assert.equal(typeof (res.body as ErrorBody).error, "string");
      assert.ok((res.body as ErrorBody).error.length > 0);
    });
  }
});

describe("POST /api/refine/plan/normalize", () => {
  it("accepts the raw server plan (bestPlan) and returns string totals", async () => {
    const res = await request(app).post("/api/refine/plan/normalize").send({ status: "SUCCESS", bestPlan: samplePlan() });
    assert.equal(res.status, 200);
    const body = res.body as PlanBody;
    assert.equal(body.steps.length, 7);
    assert.equal(body.totalCost, "380");
    assert.equal(body.totalTimeUsed, "355");
    assert.equal(body.planType, "generated");
    assert.equal(body.address, "A street");
    assert.deepEqual(
      body.steps.filter((step) => step.action === "ACTIVITY").map((step) => step.preference),
      ["sightseeing", "eating", "peace"]
    );
  });

  it("accepts the plan-page shape: upper-cases actions and parses 'PREF: name' descriptions", async () => {
    const pagePlan = {
      address: "Home",
      planType: "repaired",
      totalCost: "50",
      totalTimeUsed: "200",
      steps: [
        { action: "transport", description: "Head towards Cafe", location: "x", time: "12", cost: "5" },
        { action: "activity", description: "EATING: Cafe", location: "x", time: "45", cost: "300" },
        { description: "READING: Library", location: "y", time: 60, cost: 0 },
        { action: "end", description: "Back", location: "z", time: 9, cost: 9 }
      ]
    };
    const res = await request(app).post("/api/refine/plan/normalize").send({ currentPlan: pagePlan });
    assert.equal(res.status, 200);
    const body = res.body as PlanBody;
    assert.deepEqual(body.steps.map((step) => step.action), ["TRAVEL", "ACTIVITY", "ACTIVITY", "RETURN"]);
    assert.equal(body.steps[1]?.preference, "eating");
    assert.equal(body.steps[2]?.preference, "reading");
    assert.equal(body.steps[1]?.time, 45);
    assert.equal(body.steps[1]?.cost, 300);
    assert.equal(body.planType, "repaired");
    assert.equal(body.address, "Home");
    assert.equal(body.totalCost, "50");
    assert.equal(body.totalTimeUsed, "200");
  });

  it("makes no external call", async () => {
    await request(app).post("/api/refine/plan/normalize").send({ plan: samplePlan() });
    assert.equal(externalCalls(), 0);
  });

  it("rejects a body without a steps array (400)", async () => {
    const res = await request(app).post("/api/refine/plan/normalize").send({ currentPlan: { address: "x" } });
    assert.equal(res.status, 400);
  });

  it("rejects a plan without any ACTIVITY step (400)", async () => {
    const res = await request(app)
      .post("/api/refine/plan/normalize")
      .send({ plan: { steps: [{ action: "TRAVEL", description: "Head towards X", time: 5, cost: 5, location: "x" }] } });
    assert.equal(res.status, 400);
  });
});

describe("POST /api/refine/plan/feasibility", () => {
  const feasibility = (plan: JsonObject, userInput: JsonObject) =>
    request(app).post("/api/refine/plan/feasibility").send({ plan, userInput });

  it("treats a plan exactly at the time and budget limit as feasible", async () => {
    // steps time 265 + 3 activities * 30 = 355 = 385 - 30; cost 380 = budget
    const res = await feasibility(samplePlan(), typedInput({ totalTime: 385, bufferTime: 30, budget: 380 }));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { timeOk: true, budgetOk: true, returnLegOk: true, feasible: true });
    assert.equal(externalCalls(), 0);
  });

  it("is infeasible one minute over the time limit", async () => {
    const res = await feasibility(samplePlan(), typedInput({ totalTime: 384, bufferTime: 30, budget: 380 }));
    assert.equal(res.body.timeOk, false);
    assert.equal(res.body.budgetOk, true);
    assert.equal(res.body.feasible, false);
  });

  it("is infeasible one rupee over the budget, and a budget of 0 never limits", async () => {
    const over = await feasibility(samplePlan(), typedInput({ totalTime: 385, budget: 379 }));
    assert.equal(over.body.budgetOk, false);
    assert.equal(over.body.feasible, false);
    const unlimited = await feasibility(samplePlan(), typedInput({ totalTime: 385, budget: 0 }));
    assert.equal(unlimited.body.budgetOk, true);
  });

  it("checks the return leg only when returnToHub is true", async () => {
    const ignored = await feasibility(samplePlan(), typedInput({ totalTime: 480, returnToHub: false }));
    assert.equal(ignored.body.returnLegOk, true);

    const missing = await feasibility(samplePlan(), typedInput({ totalTime: 480, returnToHub: true }));
    assert.equal(missing.body.returnLegOk, false);
    assert.equal(missing.body.feasible, false);

    const withHub = samplePlan();
    const steps = stepsOf(withHub);
    steps[steps.length - 1] = { ...steps[steps.length - 1], toHub: true } as Step;
    const present = await feasibility(withHub, typedInput({ totalTime: 480, returnToHub: true }));
    assert.equal(present.body.returnLegOk, true);
    assert.equal(present.body.feasible, true);
  });

  it("rejects a plan without a steps array (400)", async () => {
    const res = await feasibility({ totalCost: 1 }, typedInput());
    assert.equal(res.status, 400);
  });

  it("rejects invalid user input (400)", async () => {
    const res = await feasibility(samplePlan(), { budget: 10 });
    assert.equal(res.status, 400);
  });
});

describe("POST /api/refine/plan/regenerate", () => {
  const places = {
    sightseeing: makePlaces("sightseeing", ORIGIN, 3),
    eating: makePlaces("eating", ORIGIN, 3)
  };

  it("regenerates from the supplied places without any place search", async () => {
    const res = await request(app)
      .post("/api/refine/plan/regenerate")
      .send({ userInput: typedInput(), placesByPreference: places });
    assert.equal(res.status, 200);
    assert.equal(res.body.planType, "regenerated");
    const steps = stepsOf(res.body.plan as JsonObject);
    assert.ok(steps.some((step) => step.action === "ACTIVITY" && step.preference === "sightseeing"));
    assert.ok(steps.some((step) => step.action === "ACTIVITY" && step.preference === "eating"));
    assert.equal(calls.places, 0);
    assert.ok(calls.routing > 0);
  });

  it("goes to the chosen hub when returnToHub is true", async () => {
    behaviour.hubs = () => Promise.resolve([{ name: "Central Station", type: "RAILWAY", lat: 12.95, lng: 77.7 }]);
    const res = await request(app)
      .post("/api/refine/plan/regenerate")
      .send({ userInput: typedInput({ returnToHub: true }), placesByPreference: places });
    assert.equal(res.status, 200);
    const steps = stepsOf(res.body.plan as JsonObject);
    const last = steps[steps.length - 1];
    assert.equal(last?.toHub, true);
    assert.equal(last?.location, "Central Station");
    assert.equal(calls.hubs, 1);
  });

  it("answers 422 when no feasible plan exists", async () => {
    const res = await request(app)
      .post("/api/refine/plan/regenerate")
      .send({ userInput: typedInput(), placesByPreference: { sightseeing: [], eating: [] } });
    assert.equal(res.status, 422);
    assert.equal(typeof (res.body as ErrorBody).error, "string");
    assert.equal(calls.routing, 0);
  });

  it("answers 502 with a keep-current-plan message when routing fails after the one retry", async () => {
    behaviour.route = () => Promise.reject(new Error("ORS down"));
    const res = await request(app)
      .post("/api/refine/plan/regenerate")
      .send({ userInput: typedInput(), placesByPreference: places });
    assert.equal(res.status, 502);
    assert.match((res.body as ErrorBody).error, /current plan/i);
    assert.equal(calls.routing, 2);
  });

  it("answers 502 when the hub lookup fails after the one retry", async () => {
    behaviour.hubs = () => Promise.reject(new Error("hub lookup down"));
    const res = await request(app)
      .post("/api/refine/plan/regenerate")
      .send({ userInput: typedInput({ returnToHub: true }), placesByPreference: places });
    assert.equal(res.status, 502);
    assert.equal(calls.hubs, 2);
  });

  it("answers 400 for an invalid userInput or missing placesByPreference", async () => {
    const noInput = await request(app).post("/api/refine/plan/regenerate").send({ placesByPreference: places });
    assert.equal(noInput.status, 400);
    const noPlaces = await request(app).post("/api/refine/plan/regenerate").send({ userInput: typedInput() });
    assert.equal(noPlaces.status, 400);
  });

  it("answers 502 without starting any call when the deadline has passed", async () => {
    const res = await request(app)
      .post("/api/refine/plan/regenerate")
      .set(DEADLINE_HEADER, EXPIRED_DEADLINE)
      .send({ userInput: typedInput({ returnToHub: true }), placesByPreference: places });
    assert.equal(res.status, 502);
    assert.equal(externalCalls(), 0);
  });
});

describe("POST /api/refine/plan/return-leg", () => {
  const nearHub = { name: "Near Station", type: "RAILWAY", lat: 12.91, lng: 77.61 };
  const farHub = { name: "Far Airport", type: "AIRPORT", lat: 13.5, lng: 78.2 };

  it("returns the plan unchanged with no external call when returnToHub is false", async () => {
    const plan = samplePlan();
    const res = await request(app).post("/api/refine/plan/return-leg").send({ plan, returnToHub: false });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.plan, plan);
    assert.equal(res.body.hubName, undefined);
    assert.equal(externalCalls(), 0);
  });

  it("routes from the last activity to the nearest hub and replaces the final RETURN step", async () => {
    behaviour.hubs = () => Promise.resolve([farHub, nearHub]);
    const plan = samplePlan();
    const res = await request(app).post("/api/refine/plan/return-leg").send({ plan, returnToHub: true });
    assert.equal(res.status, 200);
    assert.equal(res.body.hubName, "Near Station");

    const steps = stepsOf(res.body.plan as JsonObject);
    const original = stepsOf(plan);
    assert.equal(steps.length, original.length);
    assert.deepEqual(steps.slice(0, -1), original.slice(0, -1));

    const expectedLeg = distanceLeg({ lat: 12.95, lng: 77.67 }, { lat: nearHub.lat, lng: nearHub.lng });
    const last = steps[steps.length - 1];
    assert.equal(last?.action, "RETURN");
    assert.equal(last?.toHub, true);
    assert.equal(last?.location, "Near Station");
    assert.equal(last?.lat, nearHub.lat);
    assert.equal(last?.lng, nearHub.lng);
    assert.equal(last?.time, expectedLeg.travelTimeMinutes);
    assert.equal(last?.cost, expectedLeg.travelCost);
    assert.equal(res.body.plan.totalTimeUsed, 255 + expectedLeg.travelTimeMinutes + 90);
    assert.equal(res.body.plan.totalCost, Math.ceil(360 + expectedLeg.travelCost));
    assert.equal(calls.hubs, 1);
    assert.equal(calls.routing, 1);
  });

  it("reuses a cached leg on a repeated request", async () => {
    behaviour.hubs = () => Promise.resolve([nearHub]);
    const body = { plan: samplePlan(), returnToHub: true };
    await request(app).post("/api/refine/plan/return-leg").send(body);
    await request(app).post("/api/refine/plan/return-leg").send(body);
    assert.equal(calls.routing, 1);
  });

  it("keeps the home return step and omits hubName when no hub exists", async () => {
    behaviour.hubs = () => Promise.resolve([]);
    const plan = samplePlan();
    const res = await request(app).post("/api/refine/plan/return-leg").send({ plan, returnToHub: true });
    assert.equal(res.status, 200);
    assert.equal(res.body.hubName, undefined);
    assert.deepEqual(stepsOf(res.body.plan as JsonObject), stepsOf(plan));
    assert.equal(calls.routing, 0);
  });

  it("answers 502 after exactly one retry when the hub lookup fails", async () => {
    behaviour.hubs = () => Promise.reject(new Error("down"));
    const res = await request(app).post("/api/refine/plan/return-leg").send({ plan: samplePlan(), returnToHub: true });
    assert.equal(res.status, 502);
    assert.match((res.body as ErrorBody).error, /current plan/i);
    assert.equal(calls.hubs, 2);
  });

  it("answers 502 after exactly one retry when routing fails", async () => {
    behaviour.hubs = () => Promise.resolve([nearHub]);
    behaviour.route = () => Promise.reject(new Error("down"));
    const res = await request(app).post("/api/refine/plan/return-leg").send({ plan: samplePlan(), returnToHub: true });
    assert.equal(res.status, 502);
    assert.equal(calls.routing, 2);
  });

  it("answers 502 and starts no call when the deadline has passed", async () => {
    const res = await request(app)
      .post("/api/refine/plan/return-leg")
      .set(DEADLINE_HEADER, EXPIRED_DEADLINE)
      .send({ plan: samplePlan(), returnToHub: true });
    assert.equal(res.status, 502);
    assert.equal(externalCalls(), 0);
  });

  it("answers 400 for a missing returnToHub, a plan without steps, or a plan without origin", async () => {
    const noFlag = await request(app).post("/api/refine/plan/return-leg").send({ plan: samplePlan() });
    assert.equal(noFlag.status, 400);
    const noSteps = await request(app).post("/api/refine/plan/return-leg").send({ plan: {}, returnToHub: true });
    assert.equal(noSteps.status, 400);
    const { origin: _origin, ...withoutOrigin } = samplePlan();
    const noOrigin = await request(app).post("/api/refine/plan/return-leg").send({ plan: withoutOrigin, returnToHub: true });
    assert.equal(noOrigin.status, 400);
  });
});

describe("GET /api/refine/places/search", () => {
  const search = (query: Record<string, string>) => request(app).get("/api/refine/places/search").query(query);

  it("searches only the listed preferences, passes the tag and returns normalized places", async () => {
    const res = await search({
      lat: "12.9",
      lng: "77.6",
      preferencesAdded: "sightseeing",
      searchTags: JSON.stringify({ sightseeing: "historic sites" })
    });
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body.placesByPreference as JsonObject), ["sightseeing"]);
    const found = res.body.placesByPreference.sightseeing as Array<{ category: string; name: string }>;
    assert.equal(found.length, 4);
    assert.equal(found[0]?.category, "sightseeing");
    assert.equal(seenPlaceArgs.length, 1);
    assert.equal(seenPlaceArgs[0]?.preference, "sightseeing");
    assert.equal(seenPlaceArgs[0]?.tag, "historic sites");
  });

  it("accepts a JSON array and searches the preferences in parallel", async () => {
    let inflight = 0;
    let peak = 0;
    behaviour.places = async (args) => {
      inflight += 1;
      peak = Math.max(peak, inflight);
      await new Promise<void>((resolve) => setImmediate(resolve));
      inflight -= 1;
      return makePlaces(args.preference, { lat: args.lat, lng: args.lng }, 1);
    };
    const res = await search({ lat: "12.9", lng: "77.6", preferencesAdded: JSON.stringify(["eating", "games"]) });
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body.placesByPreference as JsonObject).sort(), ["eating", "games"]);
    assert.equal(peak, 2);
  });

  it("answers a repeated search from the place cache without an external call", async () => {
    const query = { lat: "12.9001", lng: "77.6001", preferencesAdded: "eating" };
    const first = await search(query);
    assert.equal(calls.places, 1);
    const second = await search({ ...query, lat: "12.9004" });
    assert.equal(calls.places, 1);
    assert.deepEqual(second.body, first.body);
    await search({ ...query, searchTags: JSON.stringify({ eating: "street food" }) });
    assert.equal(calls.places, 2);
  });

  it("returns an empty list for a preference with no result", async () => {
    behaviour.places = () => Promise.resolve([]);
    const res = await search({ lat: "12.9", lng: "77.6", preferencesAdded: "reading" });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { placesByPreference: { reading: [] } });
  });

  it("retries once and succeeds when the first attempt fails", async () => {
    let attempt = 0;
    behaviour.places = (args) => {
      attempt += 1;
      return attempt === 1
        ? Promise.reject(new Error("transient"))
        : Promise.resolve(makePlaces(args.preference, { lat: args.lat, lng: args.lng }, 2));
    };
    const res = await search({ lat: "12.9", lng: "77.6", preferencesAdded: "peace" });
    assert.equal(res.status, 200);
    assert.equal(calls.places, 2);
  });

  it("answers 502 after exactly one retry when the search keeps failing", async () => {
    behaviour.places = () => Promise.reject(new Error("OSM down"));
    const res = await search({ lat: "12.9", lng: "77.6", preferencesAdded: "peace" });
    assert.equal(res.status, 502);
    assert.match((res.body as ErrorBody).error, /current plan/i);
    assert.equal(calls.places, 2);
  });

  it("answers 502 and starts no call when the deadline has passed", async () => {
    const res = await search({ lat: "12.9", lng: "77.6", preferencesAdded: "peace" }).set(DEADLINE_HEADER, EXPIRED_DEADLINE);
    assert.equal(res.status, 502);
    assert.equal(externalCalls(), 0);
  });

  it("answers 400 for missing coordinates, no preference, an unknown preference or bad JSON", async () => {
    assert.equal((await search({ preferencesAdded: "eating" })).status, 400);
    assert.equal((await search({ lat: "12.9", lng: "77.6" })).status, 400);
    assert.equal((await search({ lat: "12.9", lng: "77.6", preferencesAdded: "museums" })).status, 400);
    assert.equal((await search({ lat: "12.9", lng: "77.6", preferencesAdded: "[eating" })).status, 400);
    assert.equal((await search({ lat: "12.9", lng: "77.6", preferencesAdded: "eating", searchTags: "{oops" })).status, 400);
    assert.equal(externalCalls(), 0);
  });
});

describe("POST /api/refine/plan/legs/recompute", () => {
  const recompute = (plan: JsonObject, affectedSteps: unknown) =>
    request(app).post("/api/refine/plan/legs/recompute").send({ plan, affectedSteps });

  it("recomputes only the travel legs next to the affected step and leaves the rest untouched", async () => {
    const plan = samplePlan();
    const original = stepsOf(plan);
    const res = await recompute(plan, [3]);
    assert.equal(res.status, 200);
    assert.equal(res.body.routingCalls, 2);

    const steps = stepsOf(res.body.plan as JsonObject);
    const legBefore = distanceLeg({ lat: 12.91, lng: 77.61 }, { lat: 12.93, lng: 77.64 });
    const legAfter = distanceLeg({ lat: 12.93, lng: 77.64 }, { lat: 12.95, lng: 77.67 });
    assert.equal(steps[2]?.time, legBefore.travelTimeMinutes);
    assert.equal(steps[2]?.cost, legBefore.travelCost);
    assert.equal(steps[4]?.time, legAfter.travelTimeMinutes);
    assert.equal(steps[4]?.cost, legAfter.travelCost);
    for (const index of [0, 1, 3, 5, 6]) {
      assert.deepEqual(steps[index], original[index], `step ${index} must be unchanged`);
    }
    const expectedTime = steps.reduce((sum, step) => sum + step.time, 0) + 90;
    assert.equal(res.body.plan.totalTimeUsed, expectedTime);
    assert.equal(calls.routing, 2);
  });

  it("recomputes the final RETURN step when it neighbours an affected step", async () => {
    const res = await recompute(samplePlan(), [5]);
    assert.equal(res.status, 200);
    assert.equal(res.body.routingCalls, 2);
    const steps = stepsOf(res.body.plan as JsonObject);
    const toOrigin = distanceLeg({ lat: 12.95, lng: 77.67 }, ORIGIN);
    assert.equal(steps[6]?.action, "RETURN");
    assert.equal(steps[6]?.time, toOrigin.travelTimeMinutes);
    assert.equal(steps[6]?.cost, toOrigin.travelCost);
  });

  it("issues the legs in parallel", async () => {
    let inflight = 0;
    let peak = 0;
    behaviour.route = async (args) => {
      inflight += 1;
      peak = Math.max(peak, inflight);
      await new Promise<void>((resolve) => setImmediate(resolve));
      inflight -= 1;
      return distanceLeg(args.from, args.to);
    };
    const res = await recompute(samplePlan(), [3]);
    assert.equal(res.status, 200);
    assert.equal(peak, 2);
  });

  it("reports routingCalls as the number of uncached calls", async () => {
    const first = await recompute(samplePlan(), [3]);
    assert.equal(first.body.routingCalls, 2);
    const again = await recompute(samplePlan(), [3]);
    assert.equal(again.body.routingCalls, 0);
    assert.equal(calls.routing, 2);
  });

  it("keeps the time and cost of steps whose neighbours have no coordinates", async () => {
    const plan = samplePlan();
    const steps = stepsOf(plan).map((step) => {
      const { lat: _lat, lng: _lng, ...withoutCoords } = step;
      return withoutCoords;
    });
    const res = await recompute({ ...plan, steps }, [3]);
    assert.equal(res.status, 200);
    assert.equal(res.body.routingCalls, 0);
    assert.deepEqual(res.body.plan.steps, steps);
    assert.equal(calls.routing, 0);
  });

  it("answers 502 after exactly one retry and no estimate when routing fails", async () => {
    behaviour.route = () => Promise.reject(new Error("ORS down"));
    const plan = {
      origin: { ...ORIGIN },
      steps: [
        { action: "ACTIVITY", description: "EATING: A", location: "a", time: 45, cost: 0, preference: "eating", lat: 12.91, lng: 77.61 },
        { action: "TRAVEL", description: "Head towards B", location: "b", time: 10, cost: 10 },
        { action: "ACTIVITY", description: "PEACE: B", location: "b", time: 60, cost: 0, preference: "peace", lat: 12.93, lng: 77.64 }
      ]
    };
    const res = await recompute(plan, [0]);
    assert.equal(res.status, 502);
    assert.match((res.body as ErrorBody).error, /current plan/i);
    assert.equal(calls.routing, 2);
  });

  it("answers 502 and starts no call when the deadline has passed", async () => {
    const res = await request(app)
      .post("/api/refine/plan/legs/recompute")
      .set(DEADLINE_HEADER, EXPIRED_DEADLINE)
      .send({ plan: samplePlan(), affectedSteps: [3] });
    assert.equal(res.status, 502);
    assert.equal(calls.routing, 0);
  });

  it("answers 400 for a plan without steps, a missing list or a position outside the plan", async () => {
    assert.equal((await recompute({ origin: ORIGIN }, [1])).status, 400);
    assert.equal((await recompute(samplePlan(), "3")).status, 400);
    assert.equal((await recompute(samplePlan(), [99])).status, 400);
    assert.equal(externalCalls(), 0);
  });
});

describe("a one-interest edit versus full regeneration", () => {
  it("makes fewer external calls than regenerating the same plan", async () => {
    const generated = await request(app)
      .post("/api/plans/generate")
      .send(generateBody(["sightseeing", "eating", "peace"]));
    assert.equal(generated.status, 200);
    const plan = generated.body.bestPlan as JsonObject;
    assert.ok(stepsOf(plan).length >= 6, "the generated plan needs several activities");
    const regenerationCalls = externalCalls();
    assert.equal(calls.places, 3);

    resetStubs();
    const searched = await request(app)
      .get("/api/refine/places/search")
      .query({ lat: String(ORIGIN.lat), lng: String(ORIGIN.lng), preferencesAdded: "games" });
    assert.equal(searched.status, 200);
    const recomputed = await request(app)
      .post("/api/refine/plan/legs/recompute")
      .send({ plan, affectedSteps: [3] });
    assert.equal(recomputed.status, 200);

    const editCalls = externalCalls();
    assert.equal(calls.places, 1);
    assert.equal(calls.routing, 2);
    assert.equal(editCalls, 3);
    assert.ok(editCalls < regenerationCalls, `edit ${editCalls} must be below regeneration ${regenerationCalls}`);
  });
});
