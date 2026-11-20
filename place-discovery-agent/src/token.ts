import { createHmac, timingSafeEqual } from 'crypto';

const HEADER = { alg: 'HS256', typ: 'JWT' };
const DEFAULT_TTL_SECONDS = 300;

export interface ServiceTokenClaims {
  sub: string;
  iat: number;
  exp: number;
}

export type TokenVerdict = { ok: true; claims: ServiceTokenClaims } | { ok: false; reason: string };

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function signature(signingInput: string, secret: string): Buffer {
  return createHmac('sha256', secret).update(signingInput).digest();
}

/** Creates a signed HS256 service token to send as a bearer token on service-to-service calls. */
export function signServiceToken(
  secret: string,
  options: { subject: string; ttlSeconds?: number; nowMs?: number },
): string {
  const issuedAt = Math.floor((options.nowMs ?? Date.now()) / 1000);
  const claims: ServiceTokenClaims = {
    sub: options.subject,
    iat: issuedAt,
    exp: issuedAt + (options.ttlSeconds ?? DEFAULT_TTL_SECONDS),
  };
  const signingInput = `${encode(HEADER)}.${encode(claims)}`;
  return `${signingInput}.${signature(signingInput, secret).toString('base64url')}`;
}

function parseClaims(segment: string): ServiceTokenClaims | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
    if (typeof value !== 'object' || value === null) return null;
    const record = value as Record<string, unknown>;
    if (typeof record.sub !== 'string' || typeof record.iat !== 'number' || typeof record.exp !== 'number') {
      return null;
    }
    return { sub: record.sub, iat: record.iat, exp: record.exp };
  } catch {
    return null;
  }
}

/** Checks the signature and expiry of a bearer token. */
export function verifyServiceToken(token: string, secret: string, nowMs: number = Date.now()): TokenVerdict {
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed token' };
  const [headerSegment, claimsSegment, signatureSegment] = parts;

  let header: unknown;
  try {
    header = JSON.parse(Buffer.from(headerSegment, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed header' };
  }
  if (typeof header !== 'object' || header === null || (header as Record<string, unknown>).alg !== HEADER.alg) {
    return { ok: false, reason: 'unsupported algorithm' };
  }

  const expected = signature(`${headerSegment}.${claimsSegment}`, secret);
  const provided = Buffer.from(signatureSegment, 'base64url');
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return { ok: false, reason: 'bad signature' };
  }

  const claims = parseClaims(claimsSegment);
  if (!claims) return { ok: false, reason: 'malformed claims' };
  if (claims.exp * 1000 <= nowMs) return { ok: false, reason: 'token expired' };
  return { ok: true, claims };
}
