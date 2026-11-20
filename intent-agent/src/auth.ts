import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export class AuthError extends Error {}

export interface TokenClaims {
  sub: string;
  iat: number;
  exp: number;
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function signature(secret: string, signingInput: string): Buffer {
  return createHmac("sha256", secret).update(signingInput).digest();
}

/** Signs an HS256 service token with the shared signing setting. */
export function signServiceToken(secret: string, subject: string, ttlSeconds = 300, nowMs = Date.now()): string {
  if (!secret) throw new AuthError("signing secret is not configured");
  const iat = Math.floor(nowMs / 1000);
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(JSON.stringify({ sub: subject, iat, exp: iat + ttlSeconds }));
  const input = `${header}.${payload}`;
  return `${input}.${b64url(signature(secret, input))}`;
}

/** Verifies an HS256 token: structure, signature and expiry. Throws AuthError otherwise. */
export function verifyServiceToken(secret: string, token: string, nowMs = Date.now()): TokenClaims {
  if (!secret) throw new AuthError("signing secret is not configured");
  const parts = token.split(".");
  if (parts.length !== 3) throw new AuthError("malformed token");
  const [header, payload, sig] = parts;
  let headerJson: { alg?: unknown };
  let claims: Partial<TokenClaims>;
  try {
    headerJson = JSON.parse(Buffer.from(header, "base64url").toString("utf8")) as { alg?: unknown };
    claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<TokenClaims>;
  } catch {
    throw new AuthError("malformed token");
  }
  if (headerJson.alg !== "HS256") throw new AuthError("unsupported algorithm");
  const expected = signature(secret, `${header}.${payload}`);
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new AuthError("bad signature");
  }
  if (typeof claims.exp !== "number" || typeof claims.iat !== "number" || typeof claims.sub !== "string") {
    throw new AuthError("incomplete claims");
  }
  if (claims.exp * 1000 <= nowMs) throw new AuthError("token expired");
  return { sub: claims.sub, iat: claims.iat, exp: claims.exp };
}

/** Express middleware: requires `Authorization: Bearer <token>` signed with the shared setting, else 401. */
export function requireBearer(getSecret: () => string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.header("authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) {
      res.status(401).json({ error: "missing bearer token" });
      return;
    }
    try {
      verifyServiceToken(getSecret(), match[1].trim());
    } catch {
      res.status(401).json({ error: "invalid or expired token" });
      return;
    }
    next();
  };
}
