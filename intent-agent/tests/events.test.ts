import { verifyServiceToken } from "../src/auth";
import type { FetchLike } from "../src/backendClient";
import { HttpEventPublisher, PublishError } from "../src/events";
import type { UserInputDiffReady } from "../src/schemas";
import { jsonResponse, testConfig } from "./helpers";

const payload: UserInputDiffReady = {
  refinementId: "evt-1",
  userInput: { totalTime: 480 },
  currentPlan: { steps: [] },
  lat: 12.97,
  lng: 77.59,
  needsClarification: false,
  preferencesAdded: ["Sightseeing"],
  preferencesRemoved: [],
  searchTags: { Sightseeing: "historic-sites" },
  placesByPreference: { Eating: [] },
};

function recorder(respond: (url: string, n: number) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return respond(url, calls.length);
  };
  return { calls, fetchImpl };
}

describe("UserInputDiffReady publisher with DRY_RUN=false against a stubbed transport", () => {
  const config = testConfig({ DRY_RUN: "false" });

  it("posts the payload to place-discovery-agent and refinement-orchestrator with a signed token", async () => {
    const { calls, fetchImpl } = recorder(() => jsonResponse({ accepted: true }));
    await new HttpEventPublisher(config, fetchImpl, 3, 1).publishDiffReady(payload);
    const urls = calls.map((c) => c.url).sort();
    expect(urls).toEqual(
      [
        `${config.PLACE_DISCOVERY_AGENT_URL}/events/UserInputDiffReady`,
        `${config.REFINEMENT_ORCHESTRATOR_URL}/events/UserInputDiffReady`,
      ].sort(),
    );
    for (const call of calls) {
      expect(call.init.method).toBe("POST");
      expect(JSON.parse(call.init.body as string)).toEqual(payload);
      const headers = call.init.headers as Record<string, string>;
      expect(headers["content-type"]).toBe("application/json");
      expect(verifyServiceToken(config.SERVICE_TOKEN_SECRET, headers.authorization.replace("Bearer ", "")).sub).toBe(
        "intent-agent",
      );
    }
  });

  it("retries a 503 and then succeeds", async () => {
    const { calls, fetchImpl } = recorder((_url, n) => (n === 1 ? jsonResponse({}, 503) : jsonResponse({ accepted: true })));
    const single = testConfig({ DRY_RUN: "false", REFINEMENT_ORCHESTRATOR_URL: "" });
    await new HttpEventPublisher(single, fetchImpl, 3, 1).publishDiffReady(payload);
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe(`${single.PLACE_DISCOVERY_AGENT_URL}/events/UserInputDiffReady`);
  });

  it("does not retry a 4xx and reports the failure", async () => {
    const { calls, fetchImpl } = recorder(() => jsonResponse({ error: "bad" }, 400));
    const single = testConfig({ DRY_RUN: "false", REFINEMENT_ORCHESTRATOR_URL: "" });
    await expect(new HttpEventPublisher(single, fetchImpl, 3, 1).publishDiffReady(payload)).rejects.toBeInstanceOf(
      PublishError,
    );
    expect(calls).toHaveLength(1);
  });

  it("fails after the attempts are used up, including transport errors", async () => {
    const calls: string[] = [];
    const failing: FetchLike = async (url) => {
      calls.push(url);
      throw new Error("connection refused");
    };
    const single = testConfig({ DRY_RUN: "false", PLACE_DISCOVERY_AGENT_URL: "" });
    await expect(new HttpEventPublisher(single, failing, 2, 1).publishDiffReady(payload)).rejects.toThrow(
      "delivery failed",
    );
    expect(calls).toHaveLength(2);
  });

  it("reports an error when no subscriber URL is configured", async () => {
    const none = testConfig({ DRY_RUN: "false", PLACE_DISCOVERY_AGENT_URL: "", REFINEMENT_ORCHESTRATOR_URL: "" });
    const { fetchImpl } = recorder(() => jsonResponse({}));
    await expect(new HttpEventPublisher(none, fetchImpl, 1, 1).publishDiffReady(payload)).rejects.toBeInstanceOf(
      PublishError,
    );
  });
});

describe("UserInputDiffReady publisher under DRY_RUN", () => {
  it("resolves without any network access", async () => {
    await expect(new HttpEventPublisher(testConfig({ DRY_RUN: "true" })).publishDiffReady(payload)).resolves.toBeUndefined();
  });

  it("still resolves when no subscriber URL is configured", async () => {
    const none = testConfig({ DRY_RUN: "true", PLACE_DISCOVERY_AGENT_URL: "", REFINEMENT_ORCHESTRATOR_URL: "" });
    await expect(new HttpEventPublisher(none).publishDiffReady(payload)).resolves.toBeUndefined();
  });
});
