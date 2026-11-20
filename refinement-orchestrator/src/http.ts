import { Deadline, DeadlineExceededError } from './deadline';
import { log } from './logger';
import type { TokenSigner } from './token';

export interface HttpRequest {
  method: 'GET' | 'POST';
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  timeoutMs: number;
}

export interface HttpResponse {
  status: number;
  body: unknown;
}

/** One HTTP round trip. Rejects on network failure or when `timeoutMs` elapses. */
export type Transport = (request: HttpRequest) => Promise<HttpResponse>;

export type FailureKind =
  | 'bad_request'
  | 'not_found'
  | 'unprocessable'
  | 'unavailable'
  | 'invalid_response';

/** A dependency call that did not produce a usable answer. */
export class DependencyFailure extends Error {
  constructor(
    readonly kind: FailureKind,
    readonly step: string,
    readonly status?: number,
  ) {
    super(`${step} failed: ${kind}${status === undefined ? '' : ` (${status})`}`);
    this.name = 'DependencyFailure';
  }
}

/** Transport over the platform fetch (or an injected fetch double). */
export function createFetchTransport(fetchImpl: typeof fetch = fetch): Transport {
  return async (request) => {
    const hasBody = request.body !== undefined;
    const response = await fetchImpl(request.url, {
      method: request.method,
      headers: hasBody ? { 'content-type': 'application/json', ...request.headers } : request.headers,
      body: hasBody ? JSON.stringify(request.body) : undefined,
      signal: AbortSignal.timeout(request.timeoutMs),
    });
    const text = await response.text();
    let body: unknown;
    if (text.length > 0) {
      try {
        body = JSON.parse(text);
      } catch {
        body = undefined;
      }
    }
    return { status: response.status, body };
  };
}

const DRY_RUN_BODIES: ReadonlyArray<{ match: RegExp; body: unknown }> = [
  { match: /\/events\/RefinementRequested$/, body: { accepted: true } },
  { match: /\/api\/refine\/plan\/normalize$/, body: { steps: [] } },
  { match: /\/api\/intent\/diffs\//, body: { needsClarification: false } },
  { match: /\/api\/discovery\/places\//, body: { placesByPreference: {}, searchFailed: false } },
  { match: /\/api\/repair\/fallback$/, body: { plan: { steps: [] }, planType: 'fallback' } },
];

/** Transport used under DRY_RUN: answers each consumed operation locally without network access. */
export const dryRunTransport: Transport = async (request) => {
  const hit = DRY_RUN_BODIES.find((entry) => entry.match.test(request.url));
  return hit ? { status: 200, body: hit.body } : { status: 404, body: undefined };
};

export interface CallSpec {
  step: string;
  refinementId: string;
  method: 'GET' | 'POST';
  url: string;
  body?: unknown;
}

/** Rejects when `work` has not settled within `timeoutMs`, whatever the transport does. */
function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('call timed out')), timeoutMs);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

const NON_RETRYABLE: Readonly<Record<number, FailureKind>> = {
  400: 'bad_request',
  404: 'not_found',
  422: 'unprocessable',
};

/**
 * Shared wrapper for every outbound call: adds the bearer service token, limits the
 * attempt timeout by the time left, retries once, and turns failure into a typed error.
 */
export class ServiceCaller {
  constructor(
    private readonly transport: Transport,
    private readonly signer: TokenSigner | undefined,
    private readonly perCallTimeoutMs: number,
  ) {}

  async call(spec: CallSpec, deadline: Deadline): Promise<HttpResponse> {
    const maxAttempts = 2;
    let lastStatus: number | undefined;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (attempt > 1 && !deadline.canRetry(this.perCallTimeoutMs)) throw new DeadlineExceededError();
      const timeoutMs = deadline.callTimeoutMs(this.perCallTimeoutMs);
      if (timeoutMs <= 0) throw new DeadlineExceededError();

      const headers: Record<string, string> = { accept: 'application/json' };
      if (this.signer) headers.authorization = `Bearer ${this.signer.sign()}`;

      try {
        const response = await withTimeout(
          this.transport({
            method: spec.method,
            url: spec.url,
            headers,
            body: spec.body,
            timeoutMs,
          }),
          timeoutMs,
        );
        if (response.status >= 200 && response.status < 300) return response;
        const definite = NON_RETRYABLE[response.status];
        if (definite) throw new DependencyFailure(definite, spec.step, response.status);
        lastStatus = response.status;
      } catch (error) {
        if (error instanceof DependencyFailure) throw error;
        lastStatus = undefined;
      }
      log('warn', 'dependency call failed', {
        refinementId: spec.refinementId,
        step: spec.step,
        attempt,
        status: lastStatus,
      });
    }
    if (deadline.expired()) throw new DeadlineExceededError();
    throw new DependencyFailure('unavailable', spec.step, lastStatus);
  }
}
