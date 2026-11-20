/** Provider call could not complete after the single retry; the caller keeps the current plan. */
export class ProviderUnavailableError extends Error {
  readonly keepCurrentPlan = true;
  constructor(readonly operation: string, detail: string) {
    super(`${operation} failed after retry: ${detail}`);
    this.name = "ProviderUnavailableError";
  }
}

/** Provider answered with a 4xx; never retried. */
export class ProviderRejectedError extends Error {
  readonly keepCurrentPlan = true;
  constructor(readonly operation: string, readonly status: number, detail: string) {
    super(`${operation} was rejected with status ${status}: ${detail}`);
    this.name = "ProviderRejectedError";
  }
}

/** The shared refinement deadline ran out; the call was not sent or was abandoned. */
export class DeadlineExceededError extends Error {
  readonly keepCurrentPlan = true;
  constructor(readonly operation: string) {
    super(`Refinement deadline exceeded before ${operation}`);
    this.name = "DeadlineExceededError";
  }
}

/** A provider response did not match the frozen contract shape. */
export class ContractShapeError extends Error {
  readonly keepCurrentPlan = true;
  constructor(readonly operation: string, detail: string) {
    super(`${operation} returned an unexpected shape: ${detail}`);
    this.name = "ContractShapeError";
  }
}

export type KeepPlanError = ProviderUnavailableError | ProviderRejectedError | DeadlineExceededError | ContractShapeError;

export function isKeepPlanError(err: unknown): err is KeepPlanError {
  return (
    err instanceof ProviderUnavailableError ||
    err instanceof ProviderRejectedError ||
    err instanceof DeadlineExceededError ||
    err instanceof ContractShapeError
  );
}
