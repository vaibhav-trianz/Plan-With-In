import { redactText } from "./redact";

type LogValue = string | number | boolean | null | undefined;

/** Writes one structured JSON line; string values pass through the redactor and request/plan content is never accepted. */
function write(level: "info" | "warn" | "error", event: string, fields: Record<string, LogValue> = {}): void {
  if (process.env.NODE_ENV === "test") return;
  const safe: Record<string, LogValue> = {};
  for (const [key, value] of Object.entries(fields)) {
    safe[key] = typeof value === "string" ? redactText(value) : value;
  }
  const line = JSON.stringify({ level, event, ts: new Date().toISOString(), ...safe });
  if (level === "error") console.error(line);
  else console.log(line);
}

export const logger = {
  info: (event: string, fields?: Record<string, LogValue>): void => write("info", event, fields),
  warn: (event: string, fields?: Record<string, LogValue>): void => write("warn", event, fields),
  error: (event: string, fields?: Record<string, LogValue>): void => write("error", event, fields),
};
