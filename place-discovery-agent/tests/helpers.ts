import { readFileSync } from 'fs';
import path from 'path';
import { BaseMessage } from '@langchain/core/messages';
import { Config, loadConfig } from '../src/config';
import { FetchLike } from '../src/http';
import { ScopeModel } from '../src/llm';
import { signServiceToken } from '../src/token';
import { Logger } from '../src/types';

export function testEnv(extra: Record<string, string> = {}): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  const text = readFileSync(path.resolve(__dirname, '..', '.env.test'), 'utf8');
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const index = trimmed.indexOf('=');
    env[trimmed.slice(0, index)] = trimmed.slice(index + 1);
  }
  return { ...env, ...extra };
}

export function testConfig(extra: Record<string, string> = {}): Config {
  return loadConfig(testEnv({ DRY_RUN: 'false', ...extra }));
}

export const silentLogger: Logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

export interface LogRecord {
  level: string;
  message: string;
  fields?: Record<string, unknown>;
}

export function recordingLogger(): { logger: Logger; records: LogRecord[] } {
  const records: LogRecord[] = [];
  const logger: Logger = {
    info: (message, fields) => records.push({ level: 'info', message, fields }),
    warn: (message, fields) => records.push({ level: 'warn', message, fields }),
    error: (message, fields) => records.push({ level: 'error', message, fields }),
  };
  return { logger, records };
}

export interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
  startedAt: number;
}

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

export function fakeFetch(handler: (call: RecordedCall) => Promise<Response> | Response): {
  fetchFn: FetchLike;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const fetchFn: FetchLike = async (input, init) => {
    const call: RecordedCall = {
      url: input,
      method: init?.method ?? 'GET',
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof init?.body === 'string' ? init.body : undefined,
      startedAt: Date.now(),
    };
    calls.push(call);
    return handler(call);
  };
  return { fetchFn, calls };
}

export function searchCalls(calls: RecordedCall[]): RecordedCall[] {
  return calls.filter((call) => call.url.includes('/api/refine/places/search'));
}

export function preferenceOf(call: RecordedCall): string {
  return new URL(call.url).searchParams.get('preferencesAdded') ?? '';
}

export function searchOk(preference: string, places: unknown[]): Response {
  return jsonResponse(200, { placesByPreference: { [preference]: places } });
}

export function bearer(config: Config, nowMs?: number, ttlSeconds?: number): string {
  const secret = config.signingSecret ?? '';
  return `Bearer ${signServiceToken(secret, { subject: 'test-caller', nowMs, ttlSeconds })}`;
}

export function scriptedModel(
  actions: Array<{ tool: string; preference: string; searchTag?: string }>,
): ScopeModel & { calls: BaseMessage[][] } {
  const calls: BaseMessage[][] = [];
  return {
    calls,
    invoke: async (messages) => {
      calls.push(messages);
      return { content: JSON.stringify({ actions }) };
    },
  };
}

export const sleepNow = async (): Promise<void> => undefined;
