import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.ts";

describe("loadConfig", () => {
  it("falls back to docker-compose defaults", () => {
    expect(loadConfig({})).toEqual({
      host: "127.0.0.1",
      port: 1234,
      databaseUrl: "postgres://scribble:scribble@localhost:5432/scribble",
      redis: { host: "localhost", port: 6379 },
      oidc: { issuer: "http://localhost:8080/realms/scribble", clientId: "scribble-web" },
    });
  });

  it("prefers an explicit DATABASE_URL over POSTGRES_* parts", () => {
    const config = loadConfig({
      DATABASE_URL: "postgres://u:p@db:5433/other",
      POSTGRES_USER: "ignored",
    });
    expect(config.databaseUrl).toBe("postgres://u:p@db:5433/other");
  });

  it("url-encodes credentials built from POSTGRES_* parts", () => {
    const config = loadConfig({ POSTGRES_USER: "a b", POSTGRES_PASSWORD: "p@ss/word" });
    expect(config.databaseUrl).toBe("postgres://a%20b:p%40ss%2Fword@localhost:5432/scribble");
  });

  it("reads ports and hosts from the environment", () => {
    const config = loadConfig({
      HOCUSPOCUS_PORT: "4000",
      REDIS_HOST: "cache",
      REDIS_PORT: "6380",
    });
    expect(config.port).toBe(4000);
    expect(config.redis).toEqual({ host: "cache", port: 6380 });
  });

  it("rejects invalid ports", () => {
    expect(() => loadConfig({ HOCUSPOCUS_PORT: "abc" })).toThrow(/HOCUSPOCUS_PORT/);
    expect(() => loadConfig({ REDIS_PORT: "70000" })).toThrow(/REDIS_PORT/);
  });
});
