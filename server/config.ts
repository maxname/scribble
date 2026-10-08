export interface ServerConfig {
  host: string;
  port: number;
  databaseUrl: string;
  redis: { host: string; port: number; password?: string };
  oidc: { issuer: string; clientId: string };
  api: { host: string; port: number; corsOrigins: string[] };
}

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

function parseList(value: string | undefined, fallback: string[]): string[] {
  if (value === undefined) {
    return fallback;
  }
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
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
  };
}
