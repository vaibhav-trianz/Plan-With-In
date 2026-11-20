import { randomUUID } from 'node:crypto';
import type { RefinementClients } from './clients';
import { Deadline, isDeadlineError } from './deadline';
import type { EventBus } from './eventBus';
import { buildRefineGraph, InvalidPlanError } from './graph';
import { log } from './logger';
import { keptUnchanged, MSG_TIME_LIMIT } from './outcome';
import type { RunStore } from './runStore';
import type { RefineRequest, RefineResult } from './types';

export interface RunnerSettings {
  timeLimitMs: number;
}

export interface RefineResponse {
  httpStatus: 200 | 400 | 504;
  body: RefineResult | { error: string };
}

/** True when the error, or anything in its cause chain, is an InvalidPlanError. */
function isInvalidPlan(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if (current instanceof InvalidPlanError) return true;
    current = (current as Error & { cause?: unknown }).cause;
  }
  return false;
}

/** Starts one run per request, drives the graph under the overall time limit and maps the outcome. */
export class RefinementRunner {
  constructor(
    private readonly clients: RefinementClients,
    private readonly bus: EventBus,
    private readonly store: RunStore,
    private readonly settings: RunnerSettings,
  ) {}

  async refine(request: RefineRequest): Promise<RefineResponse> {
    const refinementId = randomUUID();
    const deadline = new Deadline(this.settings.timeLimitMs);
    await this.store.create({
      refinementId,
      step: 'start',
      deadlineAt: deadline.expiresAt,
      outcome: 'pending',
    });
    this.bus.openRun(refinementId);
    log('info', 'run started', { refinementId, step: 'start' });

    try {
      const graph = buildRefineGraph({
        clients: this.clients,
        bus: this.bus,
        store: this.store,
        deadline,
      });
      const final = await deadline.race(graph.invoke({ refinementId, request }));
      const result = final.result ?? keptUnchanged(request, MSG_TIME_LIMIT);
      await this.store.finish(refinementId, result.status);
      log('info', 'run finished', { refinementId, outcome: result.status });
      return { httpStatus: 200, body: result };
    } catch (error) {
      if (isInvalidPlan(error)) {
        await this.store.finish(refinementId, 'kept_unchanged');
        log('info', 'run rejected: invalid plan', { refinementId, outcome: 'invalid_plan' });
        return { httpStatus: 400, body: { error: 'invalid plan' } };
      }
      if (isDeadlineError(error) || deadline.expired()) {
        await this.store.finish(refinementId, 'kept_unchanged');
        log('warn', 'run hit the time limit', { refinementId, outcome: 'time_limit' });
        return { httpStatus: 504, body: keptUnchanged(request, MSG_TIME_LIMIT) };
      }
      await this.store.finish(refinementId, 'kept_unchanged');
      log('error', 'run failed', { refinementId, outcome: 'error' });
      throw error;
    } finally {
      deadline.abort();
      this.bus.closeRun(refinementId);
    }
  }
}
