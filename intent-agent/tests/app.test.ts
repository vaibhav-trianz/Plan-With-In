import request from "supertest";
import { signServiceToken } from "../src/auth";
import { createApp } from "../src/app";
import { InMemoryDiffRepository } from "../src/repository";
import type { UserInputDiff } from "../src/schemas";
import { bearer, RecordingPublisher, testConfig } from "./helpers";

const stored: UserInputDiff = {
  refinementId: "diff-1",
  affectedSteps: [{ stepIndex: 3, preference: "Games", change: "add" }],
  budget: 1000,
  clarifyingQuestion: "",
  confidence: 0.9,
  needsClarification: false,
  preferencesAdded: ["Games"],
  preferencesRemoved: [],
  returnToHub: false,
  searchTags: {},
  suggestedOptions: [],
  totalTime: 480,
};

async function makeApp() {
  const config = testConfig({ DRY_RUN: "true" });
  const repo = new InMemoryDiffRepository();
  await repo.save(stored, "");
  return { config, app: createApp({ config, repo, publisher: new RecordingPublisher() }) };
}

describe("app module", () => {
  it("imports cleanly and exports the app", async () => {
    const mod = await import("../src/app");
    expect(typeof mod.app.listen).toBe("function");
  });
});

describe("GET /health", () => {
  it("returns 200 with a status string", async () => {
    const { app } = await makeApp();
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });
});

describe("GET /api/intent/diffs/{refinementId}", () => {
  it("returns the stored diff with needsClarification present", async () => {
    const { app, config } = await makeApp();
    const res = await request(app).get("/api/intent/diffs/diff-1").set("Authorization", bearer(config));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      affectedSteps: stored.affectedSteps,
      budget: 1000,
      clarifyingQuestion: "",
      needsClarification: false,
      preferencesAdded: ["Games"],
      preferencesRemoved: [],
      returnToHub: false,
      searchTags: {},
      suggestedOptions: [],
      totalTime: 480,
    });
  });

  it("returns 400 for a blank or invalid id", async () => {
    const { app, config } = await makeApp();
    const blank = await request(app).get("/api/intent/diffs/%20").set("Authorization", bearer(config));
    expect(blank.status).toBe(400);
    const odd = await request(app).get("/api/intent/diffs/a%3Cb").set("Authorization", bearer(config));
    expect(odd.status).toBe(400);
  });

  it("returns 400 for an unknown id", async () => {
    const { app, config } = await makeApp();
    const res = await request(app).get("/api/intent/diffs/nope").set("Authorization", bearer(config));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalid request" });
  });

  it("returns 401 without a token", async () => {
    const { app } = await makeApp();
    const res = await request(app).get("/api/intent/diffs/diff-1");
    expect(res.status).toBe(401);
  });

  it("returns 401 for an expired token", async () => {
    const { app, config } = await makeApp();
    const res = await request(app)
      .get("/api/intent/diffs/diff-1")
      .set("Authorization", bearer(config, Date.now() - 3_600_000));
    expect(res.status).toBe(401);
  });

  it("returns 401 for a badly signed token", async () => {
    const { app } = await makeApp();
    const forged = signServiceToken("some-other-secret", "tester");
    const res = await request(app).get("/api/intent/diffs/diff-1").set("Authorization", `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });
});

describe("POST /events/RefinementRequested", () => {
  it("rejects a payload without a refinementId", async () => {
    const { app } = await makeApp();
    const res = await request(app).post("/events/RefinementRequested").send({ requestText: "x" });
    expect(res.status).toBe(400);
  });

  it("rejects malformed JSON with 400", async () => {
    const { app } = await makeApp();
    const res = await request(app)
      .post("/events/RefinementRequested")
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
  });
});
