import type { Config } from "./config";
import { signServiceToken } from "./auth";
import type { FetchLike } from "./backendClient";
import { logger } from "./logger";
import type { UserInputDiffReady } from "./schemas";

export interface EventPublisher {
  publishDiffReady(payload: UserInputDiffReady): Promise<void>;
}

export class PublishError extends Error {}

const dryRunPublishFetch: FetchLike = async () => new Response(JSON.stringify({ accepted: true }), { status: 200 });

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Delivers UserInputDiffReady over HTTP: POST <target>/events/UserInputDiffReady with a signed service token. */
export class HttpEventPublisher implements EventPublisher {
  private readonly transport: FetchLike;

  constructor(
    private readonly config: Config,
    fetchImpl?: FetchLike,
    private readonly attempts = 3,
    private readonly backoffMs = 100,
  ) {
    this.transport = fetchImpl ?? (config.DRY_RUN ? dryRunPublishFetch : (url, init) => fetch(url, init));
  }

  async publishDiffReady(payload: UserInputDiffReady): Promise<void> {
    const trim = (u: string): string => u.replace(/\/+$/, "");
    const targets: string[] = [];
    if (this.config.PLACE_DISCOVERY_AGENT_URL) {
      targets.push(`${trim(this.config.PLACE_DISCOVERY_AGENT_URL)}/events/UserInputDiffReady`);
    }
    if (this.config.REFINEMENT_ORCHESTRATOR_URL) {
      targets.push(`${trim(this.config.REFINEMENT_ORCHESTRATOR_URL)}/events/UserInputDiffReady`);
    }
    if (targets.length === 0 && !this.config.DRY_RUN) {
      throw new PublishError("no UserInputDiffReady subscriber URL is configured");
    }
    if (targets.length === 0) targets.push("/events/UserInputDiffReady");
    const results = await Promise.allSettled(targets.map((url) => this.deliver(url, payload)));
    if (results.some((r) => r.status === "rejected")) throw new PublishError("UserInputDiffReady delivery failed");
  }

  private async deliver(url: string, payload: UserInputDiffReady): Promise<void> {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (this.config.SERVICE_TOKEN_SECRET) {
      headers.authorization = `Bearer ${signServiceToken(this.config.SERVICE_TOKEN_SECRET, "intent-agent")}`;
    }
    for (let attempt = 1; attempt <= this.attempts; attempt++) {
      try {
        const res = await this.transport(url, { method: "POST", headers, body: JSON.stringify(payload) });
        if (res.ok) return;
        if (res.status >= 400 && res.status < 500) throw new PublishError(`subscriber rejected the event (${res.status})`);
      } catch (err) {
        if (err instanceof PublishError) throw err;
      }
      logger.warn("event_publish_failed", { event: "UserInputDiffReady", attempt });
      if (attempt < this.attempts) await sleep(this.backoffMs * 2 ** (attempt - 1));
    }
    throw new PublishError("UserInputDiffReady delivery failed");
  }
}
