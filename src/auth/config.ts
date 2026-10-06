import type { UserManagerSettings } from "oidc-client-ts";

export interface OidcEnv {
  authority: string;
  clientId: string;
  origin: string;
}

// Authorization Code flow; oidc-client-ts adds PKCE (S256) automatically.
// redirect URIs end with "/" because the Keycloak client allows `<origin>/*`.
export function buildOidcConfig({ authority, clientId, origin }: OidcEnv): UserManagerSettings {
  return {
    authority,
    client_id: clientId,
    redirect_uri: `${origin}/`,
    post_logout_redirect_uri: `${origin}/`,
    response_type: "code",
    scope: "openid profile email",
    automaticSilentRenew: true,
  };
}
