import { loadConfig } from '../src/config';
import { ConfigError } from '../src/errors';
import { testEnv } from './helpers';

describe('loadConfig', () => {
  it('fails at start-up when the signing secret is missing outside DRY_RUN', () => {
    const env = testEnv({ DRY_RUN: 'false', SERVICE_SIGNING_SECRET: '' });
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(/SERVICE_SIGNING_SECRET/);
  });

  it('requires the dependency URLs outside DRY_RUN', () => {
    expect(() => loadConfig(testEnv({ DRY_RUN: 'false', PLANWITHIN_BACKEND_URL: '' }))).toThrow(/PLANWITHIN_BACKEND_URL/);
  });

  it('boots under DRY_RUN with no secret and no URLs', () => {
    const config = loadConfig({ DRY_RUN: 'true' });
    expect(config.dryRun).toBe(true);
    expect(config.signingSecret).toBeUndefined();
    expect(config.planwithinBackendUrl).toBe('');
    expect(config.refinementDeadlineMs).toBe(10000);
    expect(config.databaseUrl).toBeUndefined();
  });

  it('strips trailing slashes and reads numeric settings', () => {
    const config = loadConfig(
      testEnv({ DRY_RUN: 'false', PLANWITHIN_BACKEND_URL: 'http://planwithin-backend:5100///', SEARCH_TIMEOUT_MS: '1500' }),
    );
    expect(config.planwithinBackendUrl).toBe('http://planwithin-backend:5100');
    expect(config.searchTimeoutMs).toBe(1500);
  });

  it('rejects non-numeric numeric settings', () => {
    expect(() => loadConfig(testEnv({ DRY_RUN: 'true', PORT: 'abc' }))).toThrow(ConfigError);
  });
});
