import { InfrastructureError } from '../src/errors';
import { withRetry } from '../src/retry';

describe('withRetry', () => {
  it('retries infrastructure errors with exponential backoff, then succeeds', async () => {
    const delays: number[] = [];
    let calls = 0;
    const result = await withRetry(
      async () => {
        calls += 1;
        if (calls < 3) throw new InfrastructureError('down');
        return 'ok';
      },
      { retries: 3, baseMs: 10, sleep: async (ms) => void delays.push(ms) },
    );
    expect(result).toBe('ok');
    expect(calls).toBe(3);
    expect(delays).toEqual([10, 20]);
  });

  it('gives up after the configured retries', async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls += 1;
          throw new InfrastructureError('down');
        },
        { retries: 3, baseMs: 1, sleep: async () => undefined },
      ),
    ).rejects.toThrow('down');
    expect(calls).toBe(4);
  });

  it('does not retry other errors', async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls += 1;
          throw new Error('logic');
        },
        { retries: 3, baseMs: 1, sleep: async () => undefined },
      ),
    ).rejects.toThrow('logic');
    expect(calls).toBe(1);
  });

  it('uses real timers when no sleep is injected', async () => {
    let calls = 0;
    await withRetry(
      async () => {
        calls += 1;
        if (calls === 1) throw new InfrastructureError('once');
      },
      { retries: 1, baseMs: 1 },
    );
    expect(calls).toBe(2);
  });
});
