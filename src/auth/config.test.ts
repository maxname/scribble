import { describe, expect, it } from "vitest";
import { buildOidcConfig } from "./config";

describe("buildOidcConfig", () => {
  const config = buildOidcConfig({
    authority: "http://localhost:8080/realms/scribble",
    clientId: "scribble-web",
    origin: "http://localhost:5173",
  });

  it("uses the authorization code flow with the openid scope", () => {
    expect(config.response_type).toBe("code");
    expect(config.scope?.split(" ")).toContain("openid");
  });

  it("points at the configured authority and client", () => {
    expect(config.authority).toBe("http://localhost:8080/realms/scribble");
    expect(config.client_id).toBe("scribble-web");
  });

  it("uses redirect URIs with a trailing slash that match the Keycloak pattern", () => {
    expect(config.redirect_uri).toBe("http://localhost:5173/");
    expect(config.post_logout_redirect_uri).toBe("http://localhost:5173/");
  });
});
