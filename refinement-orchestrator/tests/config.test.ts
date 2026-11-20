import { createHmac } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigError, loadConfig } from '../src/config';
import { createFetchTransport, ServiceCaller } from '../src/http';
import { Deadline } from '../src/deadline';
import { createTokenSigner } from '../src/token';
import { readTestEnv, testConfig } from './helpers';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? sourceFiles(full) : full.endsWith('.ts') ? [full] : [];
  });
}

describe('config', () => {
  it('reads settings from the environment through the config module', () => {
    const config = testConfig();
    const env = readTestEnv();
    expect(config.signingKey).toBe(env.SERVICE_TOKEN_SIGNING_KEY);
    expect(config.timeLimitMs).toBe(9000);
    expect(config.urls.intentAgent).toBe(env.INTENT_AGENT_URL);
    expect(config.dryRun).toBe(false);
  });

  it('fails fast when the shared signing setting is missing', () => {
    const env = { ...readTestEnv() };
    delete env.SERVICE_TOKEN_SIGNING_KEY;
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(/SERVICE_TOKEN_SIGNING_KEY/);
  });

  it('fails fast when a dependency URL is missing', () => {
    const env = { ...readTestEnv() };
    delete env.PLACE_DISCOVERY_AGENT_URL;
    expect(() => loadConfig(env)).toThrow(/PLACE_DISCOVERY_AGENT_URL/);
  });

  it('rejects malformed numeric settings and an oversized per-call timeout', () => {
    expect(() => loadConfig({ ...readTestEnv(), REFINEMENT_TIME_LIMIT_MS: 'abc' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...readTestEnv(), PER_CALL_TIMEOUT_MS: '99999' })).toThrow(/PER_CALL_TIMEOUT_MS/);
  });

  it('starts under DRY_RUN=true without a signing setting', () => {
    const config = loadConfig({ DRY_RUN: 'true' });
    expect(config.dryRun).toBe(true);
    expect(config.signingKey).toBeUndefined();
  });
});

describe('service token', () => {
  it('signs a short-lived HS256 token with the shared setting', () => {
    const key = readTestEnv().SERVICE_TOKEN_SIGNING_KEY;
    const token = createTokenSigner(key, () => 1_700_000_000_000).sign();
    const [header, claims, signature] = token.split('.');
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({ alg: 'HS256', typ: 'JWT' });
    const parsed = JSON.parse(Buffer.from(claims, 'base64url').toString()) as { iat: number; exp: number };
    expect(parsed.exp - parsed.iat).toBeLessThanOrEqual(60);
    const expected = createHmac('sha256', key).update(`${header}.${claims}`).digest('base64url');
    expect(signature).toBe(expected);
  });

  it('adds the signed bearer token to every outbound request made with DRY_RUN=false', async () => {
    const config = testConfig({ DRY_RUN: 'false' });
    const seen: Array<string | null> = [];
    const fetchDouble: typeof fetch = async (_url, init) => {
      seen.push(new Headers(init?.headers).get('authorization'));
      return new Response(JSON.stringify({ accepted: true }), { status: 200 });
    };
    const caller = new ServiceCaller(
      createFetchTransport(fetchDouble),
      createTokenSigner(config.signingKey ?? ''),
      config.perCallTimeoutMs,
    );
    await caller.call(
      { step: 't', refinementId: 'r1', method: 'GET', url: `${config.urls.intentAgent}/x` },
      new Deadline(config.timeLimitMs),
    );
    const token = seen[0] ?? '';
    expect(token.startsWith('Bearer ')).toBe(true);
    const [header, claims, signature] = token.slice('Bearer '.length).split('.');
    const expected = createHmac('sha256', config.signingKey ?? '')
      .update(`${header}.${claims}`)
      .digest('base64url');
    expect(signature).toBe(expected);
  });

  it('keeps the signing secret out of the source tree', () => {
    const secret = readTestEnv().SERVICE_TOKEN_SIGNING_KEY;
    const offenders = sourceFiles(join(__dirname, '..', 'src')).filter((file) =>
      readFileSync(file, 'utf8').includes(secret),
    );
    expect(offenders).toEqual([]);
  });
});
