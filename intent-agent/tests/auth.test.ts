import { signServiceToken, verifyServiceToken, AuthError } from "../src/auth";

describe("service tokens", () => {
  it("round-trips a signed token", () => {
    const token = signServiceToken("s3cret-for-tests", "intent-agent", 60, 1_000_000);
    const claims = verifyServiceToken("s3cret-for-tests", token, 1_010_000);
    expect(claims.sub).toBe("intent-agent");
    expect(claims.exp).toBe(1000 + 60);
  });

  it("rejects an expired token", () => {
    const token = signServiceToken("s3cret-for-tests", "x", 60, 1_000_000);
    expect(() => verifyServiceToken("s3cret-for-tests", token, 1_100_000)).toThrow(AuthError);
  });

  it("rejects a token signed with another secret and malformed tokens", () => {
    const token = signServiceToken("one-secret", "x");
    expect(() => verifyServiceToken("another-secret", token)).toThrow("bad signature");
    expect(() => verifyServiceToken("one-secret", "abc")).toThrow("malformed token");
    expect(() => verifyServiceToken("one-secret", "a.b.c")).toThrow(AuthError);
  });

  it("rejects a non-HS256 algorithm", () => {
    const secret = "one-secret";
    const enc = (v: unknown): string => Buffer.from(JSON.stringify(v)).toString("base64url");
    const none = `${enc({ alg: "none" })}.${enc({ sub: "x", iat: 1, exp: 9_999_999_999 })}.`;
    expect(() => verifyServiceToken(secret, none)).toThrow("unsupported algorithm");
  });

  it("refuses to sign or verify without a configured secret", () => {
    expect(() => signServiceToken("", "x")).toThrow(AuthError);
    expect(() => verifyServiceToken("", "a.b.c")).toThrow(AuthError);
  });
});
