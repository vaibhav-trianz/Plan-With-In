import { signServiceToken, verifyServiceToken } from '../src/token';

const SECRET = 'unit-test-secret';

describe('service tokens', () => {
  it('verifies a freshly signed token', () => {
    const verdict = verifyServiceToken(signServiceToken(SECRET, { subject: 'caller' }), SECRET);
    expect(verdict.ok).toBe(true);
    if (verdict.ok) expect(verdict.claims.sub).toBe('caller');
  });

  it('rejects a token signed with another secret', () => {
    const verdict = verifyServiceToken(signServiceToken('other-secret', { subject: 'caller' }), SECRET);
    expect(verdict).toEqual({ ok: false, reason: 'bad signature' });
  });

  it('rejects an expired token', () => {
    const token = signServiceToken(SECRET, { subject: 'caller', nowMs: 1_000_000, ttlSeconds: 10 });
    expect(verifyServiceToken(token, SECRET, 1_000_000 + 11_000)).toEqual({ ok: false, reason: 'token expired' });
  });

  it('rejects malformed tokens', () => {
    expect(verifyServiceToken('abc', SECRET).ok).toBe(false);
    expect(verifyServiceToken('a.b.c', SECRET).ok).toBe(false);
    const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
    expect(verifyServiceToken(`${header}.e30.`, SECRET)).toEqual({ ok: false, reason: 'unsupported algorithm' });
  });

  it('rejects a validly signed token whose claims are malformed', () => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const claims = Buffer.from(JSON.stringify({ sub: 1 })).toString('base64url');
    const { createHmac } = jest.requireActual<typeof import('crypto')>('crypto');
    const sig = createHmac('sha256', SECRET).update(`${header}.${claims}`).digest('base64url');
    expect(verifyServiceToken(`${header}.${claims}.${sig}`, SECRET)).toEqual({ ok: false, reason: 'malformed claims' });
  });
});
