import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from "jose";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
}

// A verified access token: who it is and until when (ms since the epoch, from
// `exp`). REST requests only need the user; collab connections end with the
// token (server/collab.ts).
export interface VerifiedToken {
  user: AuthUser;
  expiresAt: number;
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
}: VerifierOptions): (token: string) => Promise<VerifiedToken> {
  const keys = getKey ?? createRemoteJWKSet(new URL(`${issuer}/protocol/openid-connect/certs`));

  return async (token) => {
    // Keycloak always sets `exp`; a token without one would never expire.
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      algorithms: ["RS256"],
      requiredClaims: ["exp"],
    });

    // Keycloak access tokens carry the requesting client in `azp`; reject tokens
    // minted for some other client of the same realm.
    if (payload.azp !== clientId) {
      throw new Error("token was not issued to this client");
    }
    if (!payload.sub) {
      throw new Error("token has no subject");
    }
    // Members are invited by email, so every user must have one.
    const email = payload.email;
    if (typeof email !== "string" || email === "") {
      throw new Error("token has no email claim");
    }

    const name = payload.preferred_username ?? email;
    return {
      user: { id: payload.sub, name: String(name), email },
      expiresAt: (payload.exp ?? 0) * 1000,
    };
  };
}
