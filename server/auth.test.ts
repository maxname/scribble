import { generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { createTokenVerifier } from "./auth.ts";

const issuer = "http://localhost:8080/realms/scribble";
const clientId = "scribble-web";

type Keys = Awaited<ReturnType<typeof generateKeyPair>>;
let keys: Keys;
let otherKeys: Keys;

beforeAll(async () => {
  keys = await generateKeyPair("RS256");
  otherKeys = await generateKeyPair("RS256");
});

function sign(
  claims: Record<string, unknown>,
  options: { key?: Keys["privateKey"]; issuer?: string; expiresIn?: string | null } = {},
) {
  const jwt = new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(options.issuer ?? issuer)
    .setIssuedAt();
  if (options.expiresIn !== null) {
    jwt.setExpirationTime(options.expiresIn ?? "5m");
  }
  return jwt.sign(options.key ?? keys.privateKey);
}

describe("createTokenVerifier", () => {
  const verify = () =>
    createTokenVerifier({ issuer, clientId, getKey: async () => keys.publicKey });

  const email = "dev@scribble.local";

  it("accepts a valid token and returns the user and when the token expires", async () => {
    const token = await sign({ sub: "user-1", azp: clientId, preferred_username: "dev", email });
    const { exp } = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString());
    await expect(verify()(token)).resolves.toEqual({
      user: { id: "user-1", name: "dev", email },
      expiresAt: exp * 1000,
    });
  });

  it("falls back to the email for the display name", async () => {
    const token = await sign({ sub: "user-1", azp: clientId, email });
    const { user } = await verify()(token);
    expect(user).toEqual({ id: "user-1", name: email, email });
  });

  // Collab connections live as long as their token: one without an expiry
  // would never end.
  it("rejects a token without an expiry", async () => {
    const token = await sign({ sub: "user-1", azp: clientId, email }, { expiresIn: null });
    await expect(verify()(token)).rejects.toThrow(/exp/);
  });

  it("rejects a token without an email claim", async () => {
    const missing = await sign({ sub: "user-1", azp: clientId, preferred_username: "dev" });
    await expect(verify()(missing)).rejects.toThrow(/email/);

    const empty = await sign({ sub: "user-1", azp: clientId, email: "" });
    await expect(verify()(empty)).rejects.toThrow(/email/);

    const notString = await sign({ sub: "user-1", azp: clientId, email: 42 });
    await expect(verify()(notString)).rejects.toThrow(/email/);
  });

  it("rejects a token from another issuer", async () => {
    const token = await sign({ sub: "u", azp: clientId }, { issuer: "http://evil.example" });
    await expect(verify()(token)).rejects.toThrow();
  });

  it("rejects a token issued to another client", async () => {
    const token = await sign({ sub: "u", azp: "some-other-client" });
    await expect(verify()(token)).rejects.toThrow(/client/);
  });

  it("rejects an expired token", async () => {
    const token = await sign({ sub: "u", azp: clientId }, { expiresIn: "-1m" });
    await expect(verify()(token)).rejects.toThrow();
  });

  it("rejects a token signed with an unknown key", async () => {
    const token = await sign({ sub: "u", azp: clientId }, { key: otherKeys.privateKey });
    await expect(verify()(token)).rejects.toThrow();
  });

  it("rejects a token without a subject", async () => {
    const token = await sign({ azp: clientId });
    await expect(verify()(token)).rejects.toThrow(/subject/);
  });

  it("rejects garbage", async () => {
    await expect(verify()("not-a-jwt")).rejects.toThrow();
  });
});
