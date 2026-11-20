import { createHmac } from 'node:crypto';

const TOKEN_TTL_SECONDS = 60;
const ISSUER = 'refinement-orchestrator';

export interface TokenSigner {
  /** Returns a freshly signed short-lived bearer token. */
  sign(): string;
}

const b64url = (input: Buffer | string): string =>
  Buffer.from(input).toString('base64url');

/** HS256 service-token signer; the key is injected from configuration. */
export function createTokenSigner(signingKey: string, now: () => number = Date.now): TokenSigner {
  return {
    sign(): string {
      const iat = Math.floor(now() / 1000);
      const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
      const claims = b64url(JSON.stringify({ iss: ISSUER, iat, exp: iat + TOKEN_TTL_SECONDS }));
      const signature = createHmac('sha256', signingKey).update(`${header}.${claims}`).digest();
      return `${header}.${claims}.${b64url(signature)}`;
    },
  };
}
