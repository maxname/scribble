import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from "jose";

export interface AuthUser {
  id: string;
  name: string;
}

export interface VerifierOptions {
  issuer: string;
  clientId: string;
  // Injectable for tests; defaults to the issuer's JWKS endpoint (Keycloak).
  getKey?: JWTVerifyGetKey;
}

export function createTokenVerifier({
  issuer,
  clientId,
  getKey,
}: VerifierOptions): (token: string) => Promise<AuthUser> {
  const keys = getKey ?? createRemoteJWKSet(new URL(`${issuer}/protocol/openid-connect/certs`));

  return async (token) => {
    const { payload } = await jwtVerify(token, keys, { issuer, algorithms: ["RS256"] });

    // Keycloak access tokens carry the requesting client in `azp`; reject tokens
    // minted for some other client of the same realm.
    if (payload.azp !== clientId) {
      throw new Error("token was not issued to this client");
    }
    if (!payload.sub) {
      throw new Error("token has no subject");
    }

    const name = payload.preferred_username ?? payload.email ?? payload.sub;
    return { id: payload.sub, name: String(name) };
  };
}
