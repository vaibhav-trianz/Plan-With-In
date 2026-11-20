/**
 * Structured logger. Entries carry the refinement id and step names only; callers
 * never pass request text or plan content.
 */
export interface LogFields {
  refinementId?: string;
  step?: string;
  event?: string;
  status?: number;
  attempt?: number;
  outcome?: string;
}

export type LogSink = (line: string) => void;

let sink: LogSink = (line) => {
  process.stdout.write(`${line}\n`);
};

export function setLogSink(next: LogSink): void {
  sink = next;
}

export function log(level: 'info' | 'warn' | 'error', message: string, fields: LogFields = {}): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    message,
    refinementId: fields.refinementId,
    step: fields.step,
    event: fields.event,
    status: fields.status,
    attempt: fields.attempt,
    outcome: fields.outcome,
  };
  sink(JSON.stringify(entry));
}
