import type { Clock } from './deadline';
import type { RedisClient } from './redis';
import type { RefineStatus } from './types';

export type RunOutcome = RefineStatus | 'pending';

/** One record per refinement: no request text and no plan content. */
export interface RunRecord {
  refinementId: string;
  step: string;
  deadlineAt: number;
  outcome: RunOutcome;
}

export interface RunStore {
  create(record: RunRecord): Promise<void>;
  setStep(refinementId: string, step: string): Promise<void>;
  /** Records the outcome once; later calls leave the stored outcome unchanged. */
  finish(refinementId: string, outcome: RefineStatus): Promise<void>;
  get(refinementId: string): Promise<RunRecord | undefined>;
}

const keyFor = (refinementId: string): string => `refinement:run:${refinementId}`;

/** Run store backed by Redis keys that expire a few minutes after the run starts. */
export class RedisRunStore implements RunStore {
  constructor(
    private readonly redis: RedisClient,
    private readonly ttlSeconds: number,
  ) {}

  async create(record: RunRecord): Promise<void> {
    await this.redis.set(keyFor(record.refinementId), JSON.stringify(record), this.ttlSeconds);
  }

  async get(refinementId: string): Promise<RunRecord | undefined> {
    const raw = await this.redis.get(keyFor(refinementId));
    return raw === null ? undefined : (JSON.parse(raw) as RunRecord);
  }

  async setStep(refinementId: string, step: string): Promise<void> {
    const current = await this.get(refinementId);
    if (!current) return;
    await this.redis.set(keyFor(refinementId), JSON.stringify({ ...current, step }), this.ttlSeconds);
  }

  async finish(refinementId: string, outcome: RefineStatus): Promise<void> {
    const current = await this.get(refinementId);
    if (!current || current.outcome !== 'pending') return;
    await this.redis.set(
      keyFor(refinementId),
      JSON.stringify({ ...current, outcome, step: 'end' }),
      this.ttlSeconds,
    );
  }
}

/** Process-local run store with the same expiry behaviour as the Redis store. */
export class InMemoryRunStore implements RunStore {
  private readonly records = new Map<string, { record: RunRecord; expiresAt: number }>();

  constructor(
    private readonly ttlSeconds: number,
    private readonly now: Clock = Date.now,
  ) {}

  async create(record: RunRecord): Promise<void> {
    this.records.set(record.refinementId, {
      record: { ...record },
      expiresAt: this.now() + this.ttlSeconds * 1000,
    });
  }

  async get(refinementId: string): Promise<RunRecord | undefined> {
    const entry = this.records.get(refinementId);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.records.delete(refinementId);
      return undefined;
    }
    return { ...entry.record };
  }

  async setStep(refinementId: string, step: string): Promise<void> {
    const current = await this.get(refinementId);
    const entry = this.records.get(refinementId);
    if (current && entry) entry.record = { ...current, step };
  }

  async finish(refinementId: string, outcome: RefineStatus): Promise<void> {
    const current = await this.get(refinementId);
    const entry = this.records.get(refinementId);
    if (current && entry && current.outcome === 'pending') {
      entry.record = { ...current, outcome, step: 'end' };
    }
  }
}
