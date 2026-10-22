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
      api: {
        host: "127.0.0.1",
        port: 3000,
        corsOrigins: ["http://localhost:5173", "http://127.0.0.1:5173"],
      },
      agent: null,
      workers: { heapMb: 256, maxConcurrent: 1, maxExportMb: 256 },
      maxProjectsPerUser: 1000,
      collab: { accessRecheckMs: 5 * 60_000, accessStaleMs: 15 * 60_000 },
    });
  });

  it("checks collab access as often, and lets it go unconfirmed as long, as the administrator says", () => {
    expect(
      loadConfig({ COLLAB_ACCESS_RECHECK_MINUTES: " 2 ", COLLAB_ACCESS_STALE_MINUTES: "60" })
        .collab,
    ).toEqual({ accessRecheckMs: 2 * 60_000, accessStaleMs: 60 * 60_000 });
    for (const bad of ["0", "-1", "1.5", "five", "1441"]) {
      expect(() => loadConfig({ COLLAB_ACCESS_RECHECK_MINUTES: bad })).toThrow(
        /COLLAB_ACCESS_RECHECK_MINUTES/,
      );
      expect(() => loadConfig({ COLLAB_ACCESS_STALE_MINUTES: bad })).toThrow(
        /COLLAB_ACCESS_STALE_MINUTES/,
      );
    }
    // A failed check must not close a connection confirmed by the one before.
    expect(() =>
      loadConfig({ COLLAB_ACCESS_RECHECK_MINUTES: "15", COLLAB_ACCESS_STALE_MINUTES: "15" }),
    ).toThrow(/COLLAB_ACCESS_STALE_MINUTES must be longer than COLLAB_ACCESS_RECHECK_MINUTES/);
    expect(() => loadConfig({ COLLAB_ACCESS_RECHECK_MINUTES: "20" })).toThrow(
      /COLLAB_ACCESS_STALE_MINUTES/,
    );
  });

  it("caps the projects a user may own as the administrator says (0: no limit)", () => {
    expect(loadConfig({ MAX_PROJECTS_PER_USER: "50" }).maxProjectsPerUser).toBe(50);
    expect(loadConfig({ MAX_PROJECTS_PER_USER: "0" }).maxProjectsPerUser).toBe(0);
    expect(() => loadConfig({ MAX_PROJECTS_PER_USER: "-1" })).toThrow(/MAX_PROJECTS_PER_USER/);
  });

  it("sizes the project file workers as the administrator says", () => {
    expect(
      loadConfig({
        WORKER_HEAP_MB: "384",
        MAX_CONCURRENT_PROJECT_FILES: " 2 ",
        MAX_EXPORT_MB: "512",
      }).workers,
    ).toEqual({ heapMb: 384, maxConcurrent: 2, maxExportMb: 512 });
    // Far smaller heaps may abort the whole process; at least one at a time.
    expect(() => loadConfig({ WORKER_HEAP_MB: "64" })).toThrow(/WORKER_HEAP_MB/);
    expect(() => loadConfig({ WORKER_HEAP_MB: "1.5" })).toThrow(/WORKER_HEAP_MB/);
    expect(() => loadConfig({ MAX_CONCURRENT_PROJECT_FILES: "0" })).toThrow(
      /MAX_CONCURRENT_PROJECT_FILES/,
    );
    // An export reads something.
    expect(() => loadConfig({ MAX_EXPORT_MB: "0" })).toThrow(/MAX_EXPORT_MB/);
  });

  it("turns the agent on with the first vendor that has a key", () => {
    expect(loadConfig({ OPENAI_API_KEY: "sk-o" }).agent).toEqual({
      provider: "openai",
      apiKey: "sk-o",
      model: "gpt-5",
      baseUrl: "https://api.openai.com/v1",
      limits: {
        perMinute: 10,
        maxConcurrent: 2,
        dailyTokensPerProject: 2_000_000,
        dailyTokensPerUser: 2_000_000,
        dailyTokensTotal: 20_000_000,
      },
    });
    expect(loadConfig({ OPENAI_API_KEY: "sk-o", ANTHROPIC_API_KEY: "sk-a" }).agent).toMatchObject({
      provider: "anthropic",
      apiKey: "sk-a",
      model: "claude-sonnet-5-5",
    });
  });

  it("lets the administrator pick the vendor, model and gateway", () => {
    const env = {
      AGENT_PROVIDER: "OpenAI",
      AGENT_MODEL: "gpt-x",
      OPENAI_API_KEY: "sk-o",
      ANTHROPIC_API_KEY: "sk-a",
      OPENAI_BASE_URL: "https://llm.corp/v1/",
    };
    expect(loadConfig(env).agent).toMatchObject({
      provider: "openai",
      apiKey: "sk-o",
      model: "gpt-x",
      baseUrl: "https://llm.corp/v1",
    });
    expect(loadConfig({ ...env, AGENT_PROVIDER: "none" }).agent).toBeNull();
    expect(() => loadConfig({ AGENT_PROVIDER: "anthropic" })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => loadConfig({ AGENT_PROVIDER: "gemini" })).toThrow(/AGENT_PROVIDER/);
  });

  it("bounds the agent's cost as the administrator says (0: no limit)", () => {
    const env = {
      ANTHROPIC_API_KEY: "sk-a",
      AGENT_RATE_PER_MINUTE: "30",
      AGENT_MAX_CONCURRENT: " 1 ",
      AGENT_DAILY_TOKENS_PER_PROJECT: "0",
      AGENT_DAILY_TOKENS_PER_USER: "500000",
      AGENT_DAILY_TOKENS_TOTAL: " 0 ",
    };
    expect(loadConfig(env).agent?.limits).toEqual({
      perMinute: 30,
      maxConcurrent: 1,
      dailyTokensPerProject: 0,
      dailyTokensPerUser: 500_000,
      dailyTokensTotal: 0,
    });
    expect(loadConfig({ ...env, AGENT_RATE_PER_MINUTE: "" }).agent?.limits.perMinute).toBe(10);
    for (const bad of ["-1", "1.5", "ten"]) {
      expect(() => loadConfig({ ...env, AGENT_MAX_CONCURRENT: bad })).toThrow(
        /AGENT_MAX_CONCURRENT/,
      );
    }
  });

  it("refuses a daily budget too small for a few questions", () => {
    const env = { ANTHROPIC_API_KEY: "sk-a" };
    // Each question reserves a token per byte of its input (the instructions
    // alone are ~12 KB) plus up to 12000 tokens for its answer.
    for (const name of [
      "AGENT_DAILY_TOKENS_PER_PROJECT",
      "AGENT_DAILY_TOKENS_PER_USER",
      "AGENT_DAILY_TOKENS_TOTAL",
    ]) {
      expect(() => loadConfig({ ...env, [name]: "24000" })).toThrow(
        new RegExp(`${name} must be 0 \\(no limit\\) or at least 100000`),
      );
      expect(() => loadConfig({ ...env, [name]: "-5" })).toThrow(name);
    }
    expect(
      loadConfig({ ...env, AGENT_DAILY_TOKENS_PER_USER: "100000" }).agent?.limits
        .dailyTokensPerUser,
    ).toBe(100_000);
  });

  it("reads the API listener and CORS origins from the environment", () => {
    const { api } = loadConfig({
      API_HOST: "0.0.0.0",
      API_PORT: "3100",
      CORS_ORIGINS: " https://app.example , https://admin.example ,, ",
    });
    expect(api).toEqual({
      host: "0.0.0.0",
      port: 3100,
      corsOrigins: ["https://app.example", "https://admin.example"],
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

  it("builds the database URL from its parts, password escaped", () => {
    expect(
      loadConfig({
        POSTGRES_HOST: "db.svc",
        POSTGRES_USER: "app",
        POSTGRES_PASSWORD: "p@ss/word",
        POSTGRES_DB: "scribble",
      }).databaseUrl,
    ).toBe("postgres://app:p%40ss%2Fword@db.svc:5432/scribble");
  });

  it("passes a Redis password when set", () => {
    expect(loadConfig({ REDIS_PASSWORD: "s3cret" }).redis.password).toBe("s3cret");
    expect(loadConfig({ REDIS_PASSWORD: "" }).redis).not.toHaveProperty("password");
  });

  it("rejects invalid ports", () => {
    expect(() => loadConfig({ HOCUSPOCUS_PORT: "abc" })).toThrow(/HOCUSPOCUS_PORT/);
    expect(() => loadConfig({ REDIS_PORT: "70000" })).toThrow(/REDIS_PORT/);
    expect(() => loadConfig({ API_PORT: "0" })).toThrow(/API_PORT/);
  });
});
