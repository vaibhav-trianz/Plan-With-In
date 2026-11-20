/**
 * The existing routes keep responding as before (REQ-014): generate, travel-test, root, auth, save
 * and history. External services and the Mongoose models are stubbed; the route code is real.
 */
import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { ORIGIN, app, behaviour, calls, generateBody, resetStubs, type JsonObject } from "./support";

interface UserDoc {
  _id: string;
  name: string;
  password: string;
}

interface UserModel {
  findOne: (query: { email: string }) => Promise<UserDoc | null>;
  prototype: { save: () => Promise<unknown> };
}

interface ItineraryModel {
  find: (query: { userId: string }) => { sort: (order: JsonObject) => Promise<JsonObject[]> };
  prototype: { save: () => Promise<unknown> };
}

const User = require("../src/models/User") as UserModel;
const Itinerary = require("../src/models/Itinerary") as ItineraryModel;
const bcrypt = require("bcryptjs") as { hashSync: (plain: string, rounds: number) => string };

interface StepOut {
  action: string;
  toHub?: boolean;
  preference?: string;
}

beforeEach(() => {
  resetStubs();
});

describe("GET /", () => {
  it("still answers with the running message", async () => {
    const res = await request(app).get("/");
    assert.equal(res.status, 200);
    assert.equal(res.text, "PlanWithIn API running");
  });
});

describe("POST /api/plans/generate", () => {
  it("returns status, bestPlan, anchorHub and metadata, plus placesByPreference", async () => {
    const res = await request(app).post("/api/plans/generate").send(generateBody(["eating", "peace"]));
    assert.equal(res.status, 200);
    assert.equal(res.body.status, "SUCCESS");
    const steps = res.body.bestPlan.steps as StepOut[];
    assert.ok(steps.length >= 3);
    assert.equal(steps[0]?.action, "TRAVEL");
    assert.equal(steps[steps.length - 1]?.action, "RETURN");
    assert.equal(steps[steps.length - 1]?.toHub, undefined);
    assert.deepEqual(
      steps.filter((step) => step.action === "ACTIVITY").map((step) => step.preference).slice(0, 2),
      ["eating", "peace"]
    );
    assert.equal(res.body.anchorHub, null);
    assert.equal(res.body.metadata.locationUsed, `${ORIGIN.lat}, ${ORIGIN.lng}`);
    assert.equal(res.body.metadata.provider, "OpenStreetMap + ORS");
    assert.equal(typeof res.body.metadata.generatedAt, "string");
    assert.deepEqual(Object.keys(res.body.placesByPreference as JsonObject).sort(), ["eating", "peace"]);
    assert.equal(calls.places, 2);
    assert.equal(calls.hubs, 0);
  });

  it("defaults to the peace preference when none is sent", async () => {
    const { preferences: _preferences, ...body } = generateBody([]);
    const res = await request(app).post("/api/plans/generate").send(body);
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body.placesByPreference as JsonObject), ["peace"]);
  });

  it("goes to the nearest listed hub when returnToHub is set", async () => {
    const hub = { name: "Central Station", type: "RAILWAY", lat: 12.95, lng: 77.7 };
    behaviour.hubs = () => Promise.resolve([hub]);
    const res = await request(app).post("/api/plans/generate").send(generateBody(["eating"], { returnToHub: true }));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.anchorHub, hub);
    const steps = res.body.bestPlan.steps as StepOut[];
    assert.equal(steps[steps.length - 1]?.toHub, true);
  });

  it("answers 400 without a location, with the unchanged message", async () => {
    const res = await request(app).post("/api/plans/generate").send({ totalTime: 300 });
    assert.equal(res.status, 400);
    assert.deepEqual(res.body, { error: "Current location is required to generate a plan." });
  });

  it("answers 500 with the unchanged message when generation throws", async () => {
    behaviour.places = () => Promise.reject(new Error("boom"));
    const res = await request(app).post("/api/plans/generate").send(generateBody(["eating"]));
    assert.equal(res.status, 500);
    assert.deepEqual(res.body, { error: "The AI failed to generate your plan. Please adjust your criteria." });
  });

  it("reports FAILED when no place fits", async () => {
    behaviour.places = () => Promise.resolve([]);
    const res = await request(app).post("/api/plans/generate").send(generateBody(["eating"]));
    assert.equal(res.status, 200);
    assert.equal(res.body.status, "FAILED");
    assert.equal(res.body.error, "No suitable locations found within your time and budget constraints.");
  });
});

describe("POST /api/plans/travel-test", () => {
  it("returns the routing result", async () => {
    const res = await request(app)
      .post("/api/plans/travel-test")
      .send({ from: { lat: 12.9, lng: 77.6 }, to: { lat: 12.91, lng: 77.62 } });
    assert.equal(res.status, 200);
    assert.equal(typeof res.body.travelTimeMinutes, "number");
    assert.equal(calls.routing, 1);
  });

  it("answers 500 with the unchanged message when routing throws", async () => {
    behaviour.route = () => Promise.reject(new Error("down"));
    const res = await request(app).post("/api/plans/travel-test").send({ from: ORIGIN, to: ORIGIN });
    assert.equal(res.status, 500);
    assert.deepEqual(res.body, { error: "Travel test service unavailable." });
  });
});

describe("POST /api/auth", () => {
  it("registers a new user (201) and rejects an existing email (400)", async () => {
    User.findOne = () => Promise.resolve(null);
    User.prototype.save = function save(this: unknown) {
      return Promise.resolve(this);
    };
    const created = await request(app)
      .post("/api/auth/register")
      .send({ name: "Asha", email: "asha@example.test", password: "secret" });
    assert.equal(created.status, 201);
    assert.equal(created.body.status, "SUCCESS");
    assert.equal(created.body.name, "Asha");
    assert.equal(typeof created.body.userId, "string");

    User.findOne = () => Promise.resolve({ _id: "u1", name: "Asha", password: "x" });
    const duplicate = await request(app)
      .post("/api/auth/register")
      .send({ name: "Asha", email: "asha@example.test", password: "secret" });
    assert.equal(duplicate.status, 400);
    assert.deepEqual(duplicate.body, { error: "Email already registered" });
  });

  it("logs in with the right password (200) and rejects a wrong one or an unknown user (401)", async () => {
    User.findOne = () => Promise.resolve({ _id: "u1", name: "Asha", password: bcrypt.hashSync("secret", 4) });
    const ok = await request(app).post("/api/auth/login").send({ email: "asha@example.test", password: "secret" });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body, { status: "SUCCESS", userId: "u1", name: "Asha" });

    const wrong = await request(app).post("/api/auth/login").send({ email: "asha@example.test", password: "nope" });
    assert.equal(wrong.status, 401);
    assert.deepEqual(wrong.body, { error: "Invalid email or password" });

    User.findOne = () => Promise.resolve(null);
    const unknown = await request(app).post("/api/auth/login").send({ email: "who@example.test", password: "secret" });
    assert.equal(unknown.status, 401);
  });
});

describe("POST /api/plans/save and GET /api/plans/history/:userId", () => {
  const userId = "64b7f0f2a1b2c3d4e5f60718";

  it("saves an itinerary (201) and rejects a missing user (400)", async () => {
    Itinerary.prototype.save = function save(this: unknown) {
      return Promise.resolve(this);
    };
    const saved = await request(app)
      .post("/api/plans/save")
      .send({ userId, totalTimeUsed: 100, totalCost: 50, address: "Home", steps: [] });
    assert.equal(saved.status, 201);
    assert.equal(saved.body.status, "SUCCESS");
    assert.equal(typeof saved.body.planId, "string");

    const missing = await request(app).post("/api/plans/save").send({ totalCost: 1 });
    assert.equal(missing.status, 400);
    assert.deepEqual(missing.body, { error: "User identity is required to save an itinerary" });
  });

  it("lists the history of a user, and answers 500 when the lookup fails", async () => {
    Itinerary.find = () => ({ sort: () => Promise.resolve([{ address: "Home" }]) });
    const history = await request(app).get(`/api/plans/history/${userId}`);
    assert.equal(history.status, 200);
    assert.deepEqual(history.body, [{ address: "Home" }]);

    Itinerary.find = () => ({ sort: () => Promise.reject(new Error("db down")) });
    const failed = await request(app).get(`/api/plans/history/${userId}`);
    assert.equal(failed.status, 500);
    assert.deepEqual(failed.body, { error: "Could not retrieve your travel history." });
  });
});
