import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadConfig, type Config } from "../src/config";
import { signServiceToken } from "../src/auth";
import type { EventPublisher } from "../src/events";
import type { ChatModel, ChatRequest } from "../src/llm";
import type { UserInputDiffReady } from "../src/schemas";

function readEnvFile(): Record<string, string> {
  const out: Record<string, string> = {};
  const text = readFileSync(resolve(__dirname, ".env.test"), "utf8");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    out[trimmed.slice(0, idx)] = trimmed.slice(idx + 1);
  }
  return out;
}

/** Builds a config from tests/.env.test plus per-test overrides (DRY_RUN is always set by the caller). */
export function testConfig(overrides: Record<string, string> = {}): Config {
  return loadConfig({ ...readEnvFile(), ...overrides });
}

export function bearer(config: Config, nowMs?: number): string {
  return `Bearer ${signServiceToken(config.SERVICE_TOKEN_SECRET, "tester", 300, nowMs)}`;
}

export const userInput = {
  location: { lat: 12.97, lng: 77.59 },
  totalTime: 480,
  bufferTime: 30,
  budget: 1000,
  preferences: ["Eating", "Shopping"],
  returnToHub: false,
};

export const currentPlan = {
  address: "Central Hub",
  totalCost: "300",
  totalTimeUsed: "200",
  steps: [
    { preference: "Eating", name: "Cafe A" },
    { preference: "Shopping", name: "Mall B" },
    { preference: "Eating", name: "Diner C" },
  ],
};

export const places = { Eating: [{ name: "Cafe A" }] };

export class RecordingPublisher implements EventPublisher {
  readonly events: UserInputDiffReady[] = [];
  async publishDiffReady(payload: UserInputDiffReady): Promise<void> {
    this.events.push(payload);
  }
}

/** A model double that returns scripted text and records every request. */
export class ScriptedModel implements ChatModel {
  readonly requests: ChatRequest[] = [];
  constructor(private readonly respond: (request: ChatRequest) => string) {}
  async invoke(request: ChatRequest): Promise<string> {
    this.requests.push(request);
    return this.respond(request);
  }
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** Resolves only when the request is aborted, like a backend that never answers. */
export function hangUntilAborted(init: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
  });
}
