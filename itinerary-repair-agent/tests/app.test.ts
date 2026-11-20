import request from "supertest";
import { signServiceToken } from "../src/auth";
import { app as defaultApp } from "../src/app";
import { createApp } from "../src/appFactory";
import { loadConfig } from "../src/config";
import { silentLogger } from "../src/logger";
import { FakeNetwork, arrange, bearer, makePlan, placesReadyEvent, testConfig } from "./helpers";

const four = makePlan(["museum", "park", "cafe", "mall"]);

function appWith(net: FakeNetwork) {
  const config = testConfig();
  return { config, app: createApp(config, { fetchFn: net.fetchFn, logger: silentLogger }) };
}

describe("GET /health", () => {
  it("imports the default app cleanly and answers 200 with status ok", async () => {
    const res = await request(defaultApp).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("needs no token", async () => {
    const { app } = appWith(new FakeNetwork());
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
  });
});

describe("POST /events/PlacesReady", () => {
  it("accepts a valid event with a service token and publishes the result in the background", async () => {
    const net = new FakeNetwork();
    arrange(net, { plan: four, diff: { budget: 300 } });
    const { app, config } = appWith(net);
    const res = await request(app).post("/events/PlacesReady").set("Authorization", bearer(config)).send(placesReadyEvent(four));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ accepted: true });
    await app.locals.processor.settled();
    expect(net.count("/events/PlanRepairChecked")).toBe(1);
  });

  it("accepts an event that carries no token", async () => {
    const net = new FakeNetwork();
    arrange(net, { plan: four, diff: { budget: 300 } });
    const { app } = appWith(net);
    const res = await request(app).post("/events/PlacesReady").send(placesReadyEvent(four));
    expect(res.status).toBe(200);
    await app.locals.processor.settled();
    expect(net.count("/events/PlanRepairChecked")).toBe(1);
  });

  it("rejects an event whose token is badly signed", async () => {
    const net = new FakeNetwork();
    const { app } = appWith(net);
    const token = signServiceToken("another-secret", "someone");
    const res = await request(app).post("/events/PlacesReady").set("Authorization", `Bearer ${token}`).send(placesReadyEvent(four));
    expect(res.status).toBe(401);
    expect(net.calls).toHaveLength(0);
  });

  it("answers 400 when a required field is missing", async () => {
    const { app } = appWith(new FakeNetwork());
    const res = await request(app).post("/events/PlacesReady").send({ refinementId: "ref-1", searchFailed: false });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_event");
  });

  it("answers 400 on malformed JSON", async () => {
    const { app } = appWith(new FakeNetwork());
    const res = await request(app).post("/events/PlacesReady").set("Content-Type", "application/json").send("{not json");
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_json");
  });
});

describe("POST /api/repair/fallback token checks", () => {
  const body = { refinementId: "ref-1", userInput: { totalTime: 200 } };

  it("answers 401 with no token", async () => {
    const { app } = appWith(new FakeNetwork());
    const res = await request(app).post("/api/repair/fallback").send(body);
    expect(res.status).toBe(401);
  });

  it("answers 401 with an expired token", async () => {
    const { app, config } = appWith(new FakeNetwork());
    const expired = signServiceToken(config.signingSecret, "refinement-orchestrator", Math.floor(Date.now() / 1000) - 3600);
    const res = await request(app).post("/api/repair/fallback").set("Authorization", `Bearer ${expired}`).send(body);
    expect(res.status).toBe(401);
  });

  it("answers 401 with a badly signed token", async () => {
    const { app } = appWith(new FakeNetwork());
    const forged = signServiceToken("not-the-shared-secret", "refinement-orchestrator");
    const res = await request(app).post("/api/repair/fallback").set("Authorization", `Bearer ${forged}`).send(body);
    expect(res.status).toBe(401);
  });

  it("answers 401 when the header is not a bearer token", async () => {
    const { app } = appWith(new FakeNetwork());
    const res = await request(app).post("/api/repair/fallback").set("Authorization", "Basic abc").send(body);
    expect(res.status).toBe(401);
  });

  it("answers 400 for a valid token and an invalid body", async () => {
    const { app, config } = appWith(new FakeNetwork());
    const res = await request(app).post("/api/repair/fallback").set("Authorization", bearer(config)).send({ refinementId: "ref-1" });
    expect(res.status).toBe(400);
  });
});

describe("dry run end to end", () => {
  it("handles an event and the fallback with the deterministic transport and model", async () => {
    const config = loadConfig({ ...process.env, DRY_RUN: "true" });
    const app = createApp(config, { logger: silentLogger });
    const auth = bearer(config);
    const event = await request(app).post("/events/PlacesReady").set("Authorization", auth).send(placesReadyEvent(four));
    expect(event.status).toBe(200);
    await app.locals.processor.settled();
    const stored = app.locals.runtime.store.get("ref-1");
    expect(stored?.repairedPlan?.planType).toBe("repaired");

    const res = await request(app).post("/api/repair/fallback").set("Authorization", auth).send({ refinementId: "ref-1", userInput: { totalTime: 200 } });
    expect(res.status).toBe(200);
    expect(res.body.planType).toBe("fallback");
    expect(typeof res.body.message).toBe("string");
    expect(res.body.plan.steps.filter((s: { action: string }) => s.action === "ACTIVITY")).toHaveLength(3);
  });
});
