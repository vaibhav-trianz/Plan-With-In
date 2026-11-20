import { Deadline, DeadlineExceededError, RunAbortedError } from './deadline';
import { log } from './logger';
import type { RedisClient } from './redis';
import {
  EVENT_SCHEMAS,
  type BusEvent,
  type EventName,
  type EventPayloadMap,
} from './types';

export const RELAY_CHANNEL = 'refinement:events';

/** An inbound event body failed schema validation. */
export class EventValidationError extends Error {
  constructor(
    readonly eventName: EventName,
    message: string,
  ) {
    super(message);
    this.name = 'EventValidationError';
  }
}

/** awaitEvent was called for a run that is not open (unknown or finished). */
export class UnknownRunError extends Error {
  constructor(refinementId: string) {
    super(`run ${refinementId} is not open`);
    this.name = 'UnknownRunError';
  }
}

interface Waiter {
  names: readonly EventName[];
  resolve: (event: BusEvent) => void;
}

interface RunChannel {
  arrivals: BusEvent[];
  waiters: Set<Waiter>;
}

/**
 * Correlates inbound events with open runs by refinement id. Events that arrive
 * before the graph starts waiting are buffered; events for unknown or finished
 * runs are dropped. With a Redis client, every instance relays received events over
 * a shared channel so the instance holding the run sees them.
 */
export class EventBus {
  private readonly runs = new Map<string, RunChannel>();

  constructor(private readonly relay?: RedisClient) {}

  /** Subscribes to the shared relay channel when one is configured. */
  async start(): Promise<void> {
    if (!this.relay) return;
    await this.relay.subscribe(RELAY_CHANNEL, (message) => this.onRelayMessage(message));
  }

  openRun(refinementId: string): void {
    this.runs.set(refinementId, { arrivals: [], waiters: new Set() });
  }

  closeRun(refinementId: string): void {
    this.runs.delete(refinementId);
  }

  hasRun(refinementId: string): boolean {
    return this.runs.has(refinementId);
  }

  /**
   * Validates a raw event body and hands it to the run. Returns false when the run
   * is unknown or finished (the event is dropped); throws EventValidationError for
   * a malformed body.
   */
  async receive(name: EventName, body: unknown): Promise<boolean> {
    const parsed = EVENT_SCHEMAS[name].safeParse(body);
    if (!parsed.success) {
      throw new EventValidationError(name, parsed.error.issues.map((i) => i.path.join('.')).join(', '));
    }
    const event = { name, payload: parsed.data } as BusEvent;
    if (this.relay) {
      await this.relay.publish(RELAY_CHANNEL, JSON.stringify(event));
      return true;
    }
    return this.deliver(event);
  }

  /** Delivers an already validated event to the matching open run. */
  deliver(event: BusEvent): boolean {
    const channel = this.runs.get(event.payload.refinementId);
    if (!channel) {
      log('info', 'event dropped for unknown run', {
        refinementId: event.payload.refinementId,
        event: event.name,
      });
      return false;
    }
    channel.arrivals.push(event);
    for (const waiter of [...channel.waiters]) {
      if (waiter.names.includes(event.name)) {
        channel.waiters.delete(waiter);
        waiter.resolve(event);
      }
    }
    return true;
  }

  /** Resolves with the first event of the given name for this run, or rejects at the deadline. */
  async awaitEvent<K extends EventName>(
    refinementId: string,
    name: K,
    deadline: Deadline,
  ): Promise<EventPayloadMap[K]> {
    const event = await this.awaitAny(refinementId, [name], deadline);
    return event.payload as EventPayloadMap[K];
  }

  /** Resolves with the earliest-arriving event whose name is in `names`. */
  awaitAny(refinementId: string, names: readonly EventName[], deadline: Deadline): Promise<BusEvent> {
    const channel = this.runs.get(refinementId);
    if (!channel) return Promise.reject(new UnknownRunError(refinementId));

    const buffered = channel.arrivals.find((e) => names.includes(e.name));
    if (buffered) return Promise.resolve(buffered);
    if (deadline.expired()) return Promise.reject(new DeadlineExceededError());
    if (deadline.signal.aborted) return Promise.reject(new RunAbortedError());

    return new Promise<BusEvent>((resolve, reject) => {
      const waiter: Waiter = {
        names,
        resolve: (event) => {
          cleanup();
          resolve(event);
        },
      };
      const onAbort = (): void => {
        cleanup();
        reject(new RunAbortedError());
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new DeadlineExceededError());
      }, deadline.remainingMs());
      const cleanup = (): void => {
        clearTimeout(timer);
        channel.waiters.delete(waiter);
        deadline.signal.removeEventListener('abort', onAbort);
      };
      channel.waiters.add(waiter);
      deadline.signal.addEventListener('abort', onAbort);
    });
  }

  private onRelayMessage(message: string): void {
    let raw: unknown;
    try {
      raw = JSON.parse(message);
    } catch {
      return;
    }
    if (typeof raw !== 'object' || raw === null) return;
    const { name, payload } = raw as { name?: unknown; payload?: unknown };
    if (typeof name !== 'string' || !(name in EVENT_SCHEMAS)) return;
    const eventName = name as EventName;
    const parsed = EVENT_SCHEMAS[eventName].safeParse(payload);
    if (parsed.success) this.deliver({ name: eventName, payload: parsed.data } as BusEvent);
  }
}
