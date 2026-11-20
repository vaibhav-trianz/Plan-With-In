/** One refinement-wide deadline shared by every outbound call of a run. */
export class Deadline {
  private readonly expiresAt: number;

  constructor(totalMs: number, private readonly now: () => number = Date.now) {
    this.expiresAt = now() + totalMs;
  }

  remainingMs(): number {
    return Math.max(0, this.expiresAt - this.now());
  }

  expired(): boolean {
    return this.remainingMs() <= 0;
  }
}
