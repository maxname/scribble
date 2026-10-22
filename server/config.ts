import { type AgentLimits, DEFAULT_AGENT_LIMITS } from "./agent/limits.ts";
import { MAX_OUTPUT_TOKENS } from "./agent/llm.ts";
import { ACCESS_RECHECK_MS, ACCESS_STALE_MS } from "./collab.ts";
import { DEFAULT_MAX_OWNED_PROJECTS } from "./db/projects.ts";
import { DEFAULT_WORKERS, type WorkerConfig } from "./worker.ts";

export interface ServerConfig {
  host: string;
  port: number;
  databaseUrl: string;
  redis: { host: string; port: number; password?: string };
  oidc: { issuer: string; clientId: string };
  api: { host: string; port: number; corsOrigins: string[] };
  // The editor's agent, off (null) until the administrator gives it a key.
  agent: AgentConfig | null;
  // Project file imports and exports: each worker's heap, how many at once.
  workers: WorkerConfig;
  // Projects a user may own (0: no limit).
  maxProjectsPerUser: number;
  collab: CollabConfig;
}

// How often every collab connection's access is looked up again, and how
// long it may go unconfirmed while those lookups fail (the database does not
// answer) before it is closed and has to authenticate again (collab.ts).
export interface CollabConfig {
  accessRecheckMs: number;
  accessStaleMs: number;
}

export const AGENT_PROVIDERS = ["anthropic", "openai"] as const;
export type AgentProvider = (typeof AGENT_PROVIDERS)[number];

export interface AgentConfig {
  provider: AgentProvider;
  apiKey: string;
  model: string;
  // The API's address: the vendor's by default, or a gateway speaking its protocol.
  baseUrl: string;
  // What it may cost: requests per user, tokens a day per project, per user
  // and in total (agent/limits.ts).
  limits: AgentLimits;
}

const AGENT_DEFAULTS: Record<AgentProvider, { model: string; baseUrl: string }> = {
  anthropic: { model: "claude-sonnet-5-5", baseUrl: "https://api.anthropic.com" },
  openai: { model: "gpt-5", baseUrl: "https://api.openai.com/v1" },
};

type Env = Record<string, string | undefined>;

function parsePort(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === "") {
    return fallback;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} must be an integer between 1 and 65535, got "${value}"`);
  }
  return port;
}

// A whole number ≥ 0 (0: no limit).
function parseCount(value: string | undefined, fallback: number, name: string): number {
  const text = value?.trim();
  if (!text) {
    return fallback;
  }
  const count = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(count)) {
    throw new Error(`${name} must be a whole number ≥ 0 (0: no limit), got "${value}"`);
  }
  return count;
}

// A whole number ≥ `min`.
function parseAtLeast(
  value: string | undefined,
  fallback: number,
  name: string,
  min: number,
): number {
  const text = value?.trim();
  if (!text) {
    return fallback;
  }
  const count = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(count) || count < min) {
    throw new Error(`${name} must be a whole number of at least ${min}, got "${value}"`);
  }
  return count;
}

function parseList(value: string | undefined, fallback: string[]): string[] {
  if (value === undefined) {
    return fallback;
  }
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
}

// AGENT_PROVIDER picks the vendor (anthropic | openai | none); unset, the
// first one with a key wins. AGENT_MODEL and ANTHROPIC_BASE_URL /
// OPENAI_BASE_URL override the vendor's defaults. AGENT_RATE_PER_MINUTE,
// AGENT_MAX_CONCURRENT (per user) and the daily token budgets (not money)
// AGENT_DAILY_TOKENS_PER_PROJECT, AGENT_DAILY_TOKENS_PER_USER and
// AGENT_DAILY_TOKENS_TOTAL bound what it costs (0: no limit).
function loadAgent(env: Env): AgentConfig | null {
  const keys: Record<AgentProvider, string | undefined> = {
    anthropic: env.ANTHROPIC_API_KEY?.trim() || undefined,
    openai: env.OPENAI_API_KEY?.trim() || undefined,
  };
  const chosen = env.AGENT_PROVIDER?.trim().toLowerCase() || undefined;
  if (chosen === "none") {
    return null;
  }
  if (chosen !== undefined && !(AGENT_PROVIDERS as readonly string[]).includes(chosen)) {
    throw new Error(`AGENT_PROVIDER must be anthropic, openai or none, got "${chosen}"`);
  }
  const provider =
    (chosen as AgentProvider | undefined) ?? AGENT_PROVIDERS.find((name) => keys[name]);
  if (!provider) {
    return null;
  }
  const apiKey = keys[provider];
  if (!apiKey) {
    const name = provider === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY";
    throw new Error(`AGENT_PROVIDER is ${provider}, but ${name} is not set`);
  }
  const baseUrl = provider === "anthropic" ? env.ANTHROPIC_BASE_URL : env.OPENAI_BASE_URL;
  return {
    provider,
    apiKey,
    model: env.AGENT_MODEL?.trim() || AGENT_DEFAULTS[provider].model,
    baseUrl: (baseUrl?.trim() || AGENT_DEFAULTS[provider].baseUrl).replace(/\/+$/, ""),
    limits: {
      perMinute: parseCount(
        env.AGENT_RATE_PER_MINUTE,
        DEFAULT_AGENT_LIMITS.perMinute,
        "AGENT_RATE_PER_MINUTE",
      ),
      maxConcurrent: parseCount(
        env.AGENT_MAX_CONCURRENT,
        DEFAULT_AGENT_LIMITS.maxConcurrent,
        "AGENT_MAX_CONCURRENT",
      ),
      dailyTokensPerProject: parseDailyTokens(
        env.AGENT_DAILY_TOKENS_PER_PROJECT,
        DEFAULT_AGENT_LIMITS.dailyTokensPerProject,
        "AGENT_DAILY_TOKENS_PER_PROJECT",
      ),
      dailyTokensPerUser: parseDailyTokens(
        env.AGENT_DAILY_TOKENS_PER_USER,
        DEFAULT_AGENT_LIMITS.dailyTokensPerUser,
        "AGENT_DAILY_TOKENS_PER_USER",
      ),
      dailyTokensTotal: parseDailyTokens(
        env.AGENT_DAILY_TOKENS_TOTAL,
        DEFAULT_AGENT_LIMITS.dailyTokensTotal,
        "AGENT_DAILY_TOKENS_TOTAL",
      ),
    },
  };
}

// A day's budget holds at least a few questions: each reserves an upper
// bound on what it may use — its input in UTF-8 bytes (the instructions
// alone are ~12 KB), its pictures, and the answer's cap — before it is sent
// (agent/cost.ts, agent/limits.ts), so a smaller budget would turn every
// question away.
export const MIN_DAILY_TOKENS = 100_000;

function parseDailyTokens(value: string | undefined, fallback: number, name: string): number {
  const tokens = parseCount(value, fallback, name);
  if (tokens > 0 && tokens < MIN_DAILY_TOKENS) {
    throw new Error(
      `${name} must be 0 (no limit) or at least ${MIN_DAILY_TOKENS}: each question reserves an upper bound on its input (a token per byte) plus up to ${MAX_OUTPUT_TOKENS} tokens for the answer, got "${value}"`,
    );
  }
  return tokens;
}

// Far smaller worker heaps may abort the whole process, not just the worker,
// when a big page meets the limit.
export const MIN_WORKER_HEAP_MB = 128;

// WORKER_HEAP_MB: each project file import or export worker's JS heap;
// MAX_CONCURRENT_PROJECT_FILES: imports and exports at once per process
// (they share its memory); MAX_EXPORT_MB: the stored page documents and
// icons one export may read. Sized in server/worker.ts (DEFAULT_WORKERS).
function loadWorkers(env: Env): WorkerConfig {
  return {
    heapMb: parseAtLeast(
      env.WORKER_HEAP_MB,
      DEFAULT_WORKERS.heapMb,
      "WORKER_HEAP_MB",
      MIN_WORKER_HEAP_MB,
    ),
    maxConcurrent: parseAtLeast(
      env.MAX_CONCURRENT_PROJECT_FILES,
      DEFAULT_WORKERS.maxConcurrent,
      "MAX_CONCURRENT_PROJECT_FILES",
      1,
    ),
    maxExportMb: parseAtLeast(env.MAX_EXPORT_MB, DEFAULT_WORKERS.maxExportMb, "MAX_EXPORT_MB", 1),
  };
}

// At most a day: timers cannot wait much longer (Node runs those over about
// 24 days at once), and a revocation takes effect within the two together.
export const MAX_COLLAB_ACCESS_MINUTES = 24 * 60;

// COLLAB_ACCESS_RECHECK_MINUTES: how often each connection's access is
// looked up again (ACCESS_RECHECK_MS, 5); COLLAB_ACCESS_STALE_MINUTES: how
// long it may go unconfirmed while those lookups fail (ACCESS_STALE_MS, 15),
// longer than the first, so that a failed check never closes a connection
// the one before confirmed. Whole minutes, 1 to a day.
function loadCollab(env: Env): CollabConfig {
  const minutes = (value: string | undefined, fallbackMs: number, name: string) => {
    const count = parseAtLeast(value, fallbackMs / 60_000, name, 1);
    if (count > MAX_COLLAB_ACCESS_MINUTES) {
      throw new Error(
        `${name} must be a whole number of minutes from 1 to ${MAX_COLLAB_ACCESS_MINUTES}, got "${value}"`,
      );
    }
    return count * 60_000;
  };
  const accessRecheckMs = minutes(
    env.COLLAB_ACCESS_RECHECK_MINUTES,
    ACCESS_RECHECK_MS,
    "COLLAB_ACCESS_RECHECK_MINUTES",
  );
  const accessStaleMs = minutes(
    env.COLLAB_ACCESS_STALE_MINUTES,
    ACCESS_STALE_MS,
    "COLLAB_ACCESS_STALE_MINUTES",
  );
  if (accessStaleMs <= accessRecheckMs) {
    throw new Error(
      `COLLAB_ACCESS_STALE_MINUTES must be longer than COLLAB_ACCESS_RECHECK_MINUTES (${accessRecheckMs / 60_000}), got ${accessStaleMs / 60_000}: a check that fails would close connections the one before confirmed`,
    );
  }
  return { accessRecheckMs, accessStaleMs };
}

// Defaults match docker-compose.yml, so `pnpm dev:server` works out of the box.
export function loadConfig(env: Env): ServerConfig {
  const pgUser = encodeURIComponent(env.POSTGRES_USER ?? "scribble");
  const pgPassword = encodeURIComponent(env.POSTGRES_PASSWORD ?? "scribble");
  const pgDb = encodeURIComponent(env.POSTGRES_DB ?? "scribble");
  const pgPort = parsePort(env.POSTGRES_PORT, 5432, "POSTGRES_PORT");
  const pgHost = env.POSTGRES_HOST ?? "localhost";

  return {
    host: env.HOCUSPOCUS_HOST ?? "127.0.0.1",
    port: parsePort(env.HOCUSPOCUS_PORT, 1234, "HOCUSPOCUS_PORT"),
    databaseUrl:
      env.DATABASE_URL ?? `postgres://${pgUser}:${pgPassword}@${pgHost}:${pgPort}/${pgDb}`,
    redis: {
      host: env.REDIS_HOST ?? "localhost",
      port: parsePort(env.REDIS_PORT, 6379, "REDIS_PORT"),
      ...(env.REDIS_PASSWORD ? { password: env.REDIS_PASSWORD } : {}),
    },
    oidc: {
      issuer: env.OIDC_ISSUER ?? "http://localhost:8080/realms/scribble",
      clientId: env.OIDC_CLIENT_ID ?? "scribble-web",
    },
    api: {
      host: env.API_HOST ?? "127.0.0.1",
      port: parsePort(env.API_PORT, 3000, "API_PORT"),
      corsOrigins: parseList(env.CORS_ORIGINS, ["http://localhost:5173", "http://127.0.0.1:5173"]),
    },
    agent: loadAgent(env),
    workers: loadWorkers(env),
    maxProjectsPerUser: parseCount(
      env.MAX_PROJECTS_PER_USER,
      DEFAULT_MAX_OWNED_PROJECTS,
      "MAX_PROJECTS_PER_USER",
    ),
    collab: loadCollab(env),
  };
}
