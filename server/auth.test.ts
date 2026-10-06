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
  options: { key?: Keys["privateKey"]; issuer?: string; expiresIn?: string } = {},
) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(options.issuer ?? issuer)
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? "5m")
    .sign(options.key ?? keys.privateKey);
}

describe("createTokenVerifier", () => {
  const verify = () =>
    createTokenVerifier({ issuer, clientId, getKey: async () => keys.publicKey });

  it("accepts a valid token and returns the user", async () => {
    const token = await sign({ sub: "user-1", azp: clientId, preferred_username: "dev" });
    await expect(verify()(token)).resolves.toEqual({ id: "user-1", name: "dev" });
  });

  it("falls back to email, then sub, for the display name", async () => {
    const withEmail = await sign({ sub: "user-1", azp: clientId, email: "dev@scribble.local" });
    await expect(verify()(withEmail)).resolves.toMatchObject({ name: "dev@scribble.local" });

    const bare = await sign({ sub: "user-1", azp: clientId });
    await expect(verify()(bare)).resolves.toMatchObject({ name: "user-1" });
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
