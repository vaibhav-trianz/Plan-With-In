import { Deadline, DeadlineExceededError, RunAbortedError } from '../src/deadline';
import { EventBus, EventValidationError, RELAY_CHANNEL, UnknownRunError } from '../src/eventBus';
import { InMemoryRunStore, RedisRunStore } from '../src/runStore';
import type { RedisClient } from '../src/redis';

class FakeRedis implements RedisClient {
  readonly values = new Map<string, { value: string; ttl: number }>();
  private handlers = new Map<string, Array<(message: string) => void>>();
  async get(key: string): Promise<string | null> {
    return this.values.get(key)?.value ?? null;
  }
  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.values.set(key, { value, ttl: ttlSeconds });
  }
  async publish(channel: string, message: string): Promise<void> {
    for (const handler of this.handlers.get(channel) ?? []) handler(message);
  }
  async subscribe(channel: string, handler: (message: string) => void): Promise<void> {
    this.handlers.set(channel, [...(this.handlers.get(channel) ?? []), handler]);
  }
  async close(): Promise<void> {}
}

describe('Deadline', () => {
  it('caps the per-call timeout by the time left and blocks a retry that cannot fit', () => {
    let now = 1000;
    const deadline = new Deadline(9000, () => now);
    expect(deadline.callTimeoutMs(2500)).toBe(2500);
    expect(deadline.canRetry(2500)).toBe(true);
    now += 7000;
    expect(deadline.remainingMs()).toBe(2000);
    expect(deadline.callTimeoutMs(2500)).toBe(2000);
    expect(deadline.canRetry(2500)).toBe(false);
    now += 5000;
    expect(deadline.expired()).toBe(true);
    expect(deadline.remainingMs()).toBe(0);
  });

  it('race rejects with DeadlineExceededError when the work outlives the limit', async () => {
    const deadline = new Deadline(30);
    await expect(deadline.race(new Promise<string>(() => undefined))).rejects.toBeInstanceOf(DeadlineExceededError);
  });

  it('race passes through results and errors from work that finishes in time', async () => {
    const deadline = new Deadline(1000);
    await expect(deadline.race(Promise.resolve('x'))).resolves.toBe('x');
    await expect(deadline.race(Promise.reject(new Error('boom')))).rejects.toThrow('boom');
  });
});

describe('EventBus', () => {
  const diff = { refinementId: 'r1', needsClarification: false };

  it('awaitEvent resolves only for the matching refinement id', async () => {
    const bus = new EventBus();
    bus.openRun('r1');
    bus.openRun('r2');
    const waiting = bus.awaitEvent('r1', 'UserInputDiffReady', new Deadline(1000));
    await bus.receive('UserInputDiffReady', { refinementId: 'r2', needsClarification: true });
    await bus.receive('UserInputDiffReady', diff);
    await expect(waiting).resolves.toEqual(diff);
  });

  it('buffers an event that arrives before the wait starts', async () => {
    const bus = new EventBus();
    bus.openRun('r1');
    await bus.receive('PlacesReady', { refinementId: 'r1', searchFailed: false });
    await expect(bus.awaitEvent('r1', 'PlacesReady', new Deadline(1000))).resolves.toMatchObject({
      searchFailed: false,
    });
  });

  it('rejects at the deadline', async () => {
    const bus = new EventBus();
    bus.openRun('r1');
    await expect(bus.awaitEvent('r1', 'PlacesReady', new Deadline(25))).rejects.toBeInstanceOf(
      DeadlineExceededError,
    );
  });

  it('rejects an already expired deadline and an aborted run', async () => {
    const bus = new EventBus();
    bus.openRun('r1');
    const expired = new Deadline(0);
    await expect(bus.awaitEvent('r1', 'PlacesReady', expired)).rejects.toBeInstanceOf(DeadlineExceededError);
    const aborted = new Deadline(1000);
    aborted.abort();
    await expect(bus.awaitEvent('r1', 'PlacesReady', aborted)).rejects.toBeInstanceOf(RunAbortedError);
    const waitingDeadline = new Deadline(1000);
    const waiting = bus.awaitEvent('r1', 'PlacesReady', waitingDeadline);
    waitingDeadline.abort();
    await expect(waiting).rejects.toBeInstanceOf(RunAbortedError);
  });

  it('awaitAny returns the earliest of several event names', async () => {
    const bus = new EventBus();
    bus.openRun('r1');
    const waiting = bus.awaitAny('r1', ['PlanRegenerated', 'PlanRepairChecked'], new Deadline(1000));
    await bus.receive('PlanRepairChecked', { refinementId: 'r1', feasible: true, plan: {} });
    await expect(waiting).resolves.toMatchObject({ name: 'PlanRepairChecked' });
  });

  it('drops events for unknown runs and ignores late events for finished runs', async () => {
    const bus = new EventBus();
    await expect(bus.receive('PlacesReady', { refinementId: 'ghost', searchFailed: false })).resolves.toBe(false);
    bus.openRun('r1');
    bus.closeRun('r1');
    expect(bus.hasRun('r1')).toBe(false);
    await expect(bus.receive('PlacesReady', { refinementId: 'r1', searchFailed: false })).resolves.toBe(false);
    await expect(bus.awaitEvent('r1', 'PlacesReady', new Deadline(100))).rejects.toBeInstanceOf(UnknownRunError);
  });

  it('a late event leaves the stored outcome unchanged', async () => {
    const store = new InMemoryRunStore(300);
    await store.create({ refinementId: 'r1', step: 'start', deadlineAt: 0, outcome: 'pending' });
    const bus = new EventBus();
    bus.openRun('r1');
    await store.finish('r1', 'kept_unchanged');
    bus.closeRun('r1');
    await bus.receive('PlanRegenerated', { refinementId: 'r1', plan: {} });
    expect((await store.get('r1'))?.outcome).toBe('kept_unchanged');
  });

  it('validates payloads', async () => {
    const bus = new EventBus();
    await expect(bus.receive('PlanRegenerated', { refinementId: 'r1' })).rejects.toBeInstanceOf(EventValidationError);
    await expect(bus.receive('PlacesReady', 'nope')).rejects.toBeInstanceOf(EventValidationError);
  });

  it('relays received events through Redis so the instance holding the run sees them', async () => {
    const redis = new FakeRedis();
    const holder = new EventBus(redis);
    const receiver = new EventBus(redis);
    await holder.start();
    await receiver.start();
    holder.openRun('r1');
    const waiting = holder.awaitEvent('r1', 'PlacesReady', new Deadline(1000));
    await receiver.receive('PlacesReady', { refinementId: 'r1', searchFailed: true });
    await expect(waiting).resolves.toMatchObject({ searchFailed: true });
  });

  it('ignores malformed relay messages', async () => {
    const redis = new FakeRedis();
    const bus = new EventBus(redis);
    await bus.start();
    bus.openRun('r1');
    for (const message of ['not json', '"text"', '{"name":"Unknown","payload":{}}', '{"name":"PlacesReady","payload":{}}']) {
      await redis.publish(RELAY_CHANNEL, message);
    }
    await expect(bus.awaitEvent('r1', 'PlacesReady', new Deadline(20))).rejects.toBeInstanceOf(
      DeadlineExceededError,
    );
  });
});

describe('run stores', () => {
  it('in-memory store holds deadline, step and outcome and expires the record', async () => {
    let now = 0;
    const store = new InMemoryRunStore(300, () => now);
    await store.create({ refinementId: 'r1', step: 'start', deadlineAt: 9000, outcome: 'pending' });
    await store.setStep('r1', 'await_diff');
    expect(await store.get('r1')).toEqual({
      refinementId: 'r1',
      step: 'await_diff',
      deadlineAt: 9000,
      outcome: 'pending',
    });
    await store.finish('r1', 'applied');
    await store.finish('r1', 'fallback');
    expect((await store.get('r1'))?.outcome).toBe('applied');
    now = 301_000;
    expect(await store.get('r1')).toBeUndefined();
    await store.setStep('r1', 'x');
    await store.finish('r1', 'applied');
    expect(await store.get('r1')).toBeUndefined();
  });

  it('redis store writes expiring keys and keeps the first outcome', async () => {
    const redis = new FakeRedis();
    const store = new RedisRunStore(redis, 300);
    await store.create({ refinementId: 'r1', step: 'start', deadlineAt: 9000, outcome: 'pending' });
    expect(redis.values.get('refinement:run:r1')?.ttl).toBe(300);
    await store.setStep('r1', 'read_places');
    await store.finish('r1', 'fallback');
    await store.finish('r1', 'applied');
    expect(await store.get('r1')).toMatchObject({ step: 'end', outcome: 'fallback', deadlineAt: 9000 });
    expect(await store.get('missing')).toBeUndefined();
    await store.setStep('missing', 'x');
    await store.finish('missing', 'applied');
    expect(redis.values.has('refinement:run:missing')).toBe(false);
  });
});
