/** The place search still failed after its retry, or the refinement deadline ran out. */
export class SearchFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SearchFailedError';
  }
}

/** A dependency answered with a client error; retrying cannot help. */
export class DiffRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DiffRejectedError';
  }
}

/** A transient failure (network, 5xx, storage); the handler retries these. */
export class InfrastructureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InfrastructureError';
  }
}

export class RequestTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`request timed out after ${timeoutMs}ms`);
    this.name = 'RequestTimeoutError';
  }
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export class InvalidEventError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidEventError';
  }
}
