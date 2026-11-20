/** The overall refinement time limit was reached. */
export class DeadlineExceededError extends Error {
  constructor(message = 'refinement time limit reached') {
    super(message);
    this.name = 'DeadlineExceededError';
  }
}

/** The run was stopped early because another branch already decided the outcome. */
export class RunAbortedError extends Error {
  constructor(message = 'run aborted') {
    super(message);
    this.name = 'RunAbortedError';
  }
}

export type Clock = () => number;

/**
 * One hard time limit for a whole refinement. Every external call and its single
 * retry takes its timeout from {@link Deadline.callTimeoutMs}, so nothing outlives
 * the limit.
 */
export class Deadline {
  readonly expiresAt: number;
  private readonly controller = new AbortController();

  constructor(
    readonly totalMs: number,
    private readonly now: Clock = Date.now,
  ) {
    this.expiresAt = now() + totalMs;
  }

  remainingMs(): number {
    return Math.max(0, this.expiresAt - this.now());
  }

  expired(): boolean {
    return this.remainingMs() <= 0;
  }

  /** Per-call timeout: the configured short timeout, capped by the time left. */
  callTimeoutMs(perCallMs: number): number {
    return Math.min(perCallMs, this.remainingMs());
  }

  /** A retry may start only while at least one full per-call timeout remains. */
  canRetry(perCallMs: number): boolean {
    return this.remainingMs() >= perCallMs;
  }

  /** Signal that fires when {@link Deadline.abort} is called. */
  get signal(): AbortSignal {
    return this.controller.signal;
  }

  /** Stops every wait that observes the signal. */
  abort(): void {
    this.controller.abort();
  }

  /** Resolves with the promise result, or rejects with DeadlineExceededError when the limit passes first. */
  race<T>(work: Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new DeadlineExceededError()), this.remainingMs());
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
}

/** True when the error, or anything in its cause chain, is a deadline error. */
export function isDeadlineError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if (current instanceof DeadlineExceededError) return true;
    current = (current as Error & { cause?: unknown }).cause;
  }
  return false;
}
