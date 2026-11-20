import { signServiceToken } from "./auth";
import type { Deadline } from "./deadline";
import { ContractShapeError, DeadlineExceededError, ProviderRejectedError, ProviderUnavailableError } from "./errors";
import type { Logger } from "./logger";

export interface HttpResponseLike {
  status: number;
  text(): Promise<string>;
}

export interface HttpRequestInit {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

/** The transport seam: the global fetch in production, a stub when DRY_RUN is on, a double in tests. */
export type FetchFn = (url: string, init: HttpRequestInit) => Promise<HttpResponseLike>;

export interface CallOptions {
  operation: string;
  method: "GET" | "POST";
  url: string;
  body?: unknown;
  /** Shared refinement deadline; omitted for calls that must still go out after it expires (event publication). */
  deadline?: Deadline;
}

export interface ProviderHttpSettings {
  fetchFn: FetchFn;
  signingSecret: string;
  serviceName: string;
  timeoutMs: number;
  retryDelayMs: number;
  logger: Logger;
}

const MAX_ATTEMPTS = 2;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** HTTP client for provider calls: bearer token, short timeout, exactly one retry on timeout/5xx, never on 4xx. */
export class ProviderHttp {
  constructor(private readonly settings: ProviderHttpSettings) {}

  private async attempt(opts: CallOptions, timeoutMs: number): Promise<HttpResponseLike> {
    const controller = new AbortController();
    const headers: Record<string, string> = {
      accept: "application/json",
      authorization: `Bearer ${signServiceToken(this.settings.signingSecret, this.settings.serviceName)}`,
    };
    const init: HttpRequestInit = { method: opts.method, headers, signal: controller.signal };
    if (opts.body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(opts.body);
    }
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error(`timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });
    try {
      return await Promise.race([this.settings.fetchFn(opts.url, init), timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async request(opts: CallOptions): Promise<unknown> {
    let lastDetail = "no attempt made";
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      if (opts.deadline?.expired()) throw new DeadlineExceededError(opts.operation);
      const remaining = opts.deadline ? opts.deadline.remainingMs() : this.settings.timeoutMs;
      const timeoutMs = Math.max(1, Math.min(this.settings.timeoutMs, remaining));
      try {
        const res = await this.attempt(opts, timeoutMs);
        if (res.status >= 500) {
          lastDetail = `status ${res.status}`;
        } else if (res.status >= 400) {
          const text = await res.text().catch(() => "");
          throw new ProviderRejectedError(opts.operation, res.status, text.slice(0, 200));
        } else {
          const text = await res.text();
          try {
            return text.trim() === "" ? {} : (JSON.parse(text) as unknown);
          } catch {
            throw new ContractShapeError(opts.operation, "response body is not JSON");
          }
        }
      } catch (err) {
        if (err instanceof ProviderRejectedError || err instanceof ContractShapeError) throw err;
        lastDetail = err instanceof Error ? err.message : "request failed";
      }
      this.settings.logger.warn("provider_call_failed", { operation: opts.operation, attempt });
      if (attempt < MAX_ATTEMPTS) {
        const pause = opts.deadline ? Math.min(this.settings.retryDelayMs, opts.deadline.remainingMs()) : this.settings.retryDelayMs;
        await sleep(pause);
      }
    }
    throw new ProviderUnavailableError(opts.operation, lastDetail);
  }
}
