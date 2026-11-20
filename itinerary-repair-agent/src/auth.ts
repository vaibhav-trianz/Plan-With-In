import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";

const ALGORITHM = "HS256" as const;
const TOKEN_TTL_SECONDS = 60;

/** Signs a short-lived service bearer token with the shared signing secret. */
export function signServiceToken(secret: string, serviceName: string, nowSeconds: number = Math.floor(Date.now() / 1000)): string {
  return jwt.sign({ iss: serviceName, iat: nowSeconds, exp: nowSeconds + TOKEN_TTL_SECONDS }, secret, { algorithm: ALGORITHM });
}

/** Returns true when the bearer token is present, correctly signed and unexpired. */
export function verifyServiceToken(secret: string, authorization: string | undefined): boolean {
  if (!authorization) return false;
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  if (!match) return false;
  try {
    jwt.verify(match[1], secret, { algorithms: [ALGORITHM] });
    return true;
  } catch {
    return false;
  }
}

/** Express middleware answering 401 unless a valid service bearer token is sent. */
export function requireServiceToken(secret: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!verifyServiceToken(secret, req.header("authorization"))) {
      res.status(401).json({ error: "unauthorized", message: "A valid service bearer token is required" });
      return;
    }
    next();
  };
}

/** Express middleware for event intake: a token that is present must be valid. */
export function rejectInvalidTokenIfPresent(secret: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.header("authorization");
    if (header !== undefined && !verifyServiceToken(secret, header)) {
      res.status(401).json({ error: "unauthorized", message: "The bearer token is invalid or expired" });
      return;
    }
    next();
  };
}
