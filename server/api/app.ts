import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { matchedRoutes } from "hono/route";
import { MAX_PROJECT_FILE_BYTES } from "../../shared/project-file.ts";
import { MAX_ASSET_BYTES } from "../assets.ts";
import type { AuthUser } from "../auth.ts";
import { StoreError } from "../db/errors.ts";
import type { WorkerConfig } from "../worker.ts";
import type { CollabNotifier, Env } from "./context.ts";
import { type ErrorBody, HttpError, STORE_ERROR_STATUS, unauthorized } from "./errors.ts";
import { AGENT_BODY_LIMIT, type AgentDeps, registerAgentRoutes } from "./routes/agent.ts";
import { registerAssetRoutes } from "./routes/assets.ts";
import { registerColorRoutes } from "./routes/colors.ts";
import { registerComponentRoutes } from "./routes/components.ts";
import { registerMemberRoutes } from "./routes/members.ts";
import { registerPageRoutes } from "./routes/pages.ts";
import { registerPresetRoutes } from "./routes/presets.ts";
import { registerProjectRoutes } from "./routes/projects.ts";
import type { ApiStore } from "./store.ts";
import { ValidationError } from "./validate.ts";

export interface AppDeps {
  verifyToken(token: string): Promise<AuthUser>;
  store: ApiStore;
  notifier: CollabNotifier;
  corsOrigins: readonly string[];
  // Absent when the administrator has not configured the agent.
  agent?: AgentDeps;
  // Project file imports and exports (DEFAULT_WORKERS when absent).
  workers?: WorkerConfig;
}

// Request bodies are capped at 1 MB, whatever the route does with them (a
// schema that drops unknown fields still parses the whole body first)…
export const DEFAULT_BODY_LIMIT = 1024 * 1024;

// …except on these routes ("METHOD /path" as registered), which enforce their
// own limit, with their own answer: raw project files and images, agent
// conversations with attachments. app.test.ts checks that each of them does.
export const OWN_BODY_LIMITS: Readonly<Record<string, number>> = {
  "POST /api/projects/import": MAX_PROJECT_FILE_BYTES,
  "POST /api/projects/:pid/assets": MAX_ASSET_BYTES,
  "POST /api/projects/:pid/pages/:id/agent": AGENT_BODY_LIMIT,
  "PUT /api/projects/:pid/pages/:id/agent/conversations/:cid": AGENT_BODY_LIMIT,
};

function defaultBodyLimit(): MiddlewareHandler<Env> {
  const megabytes = Math.round((DEFAULT_BODY_LIMIT / 1024 / 1024) * 10) / 10;
  const limit = bodyLimit({
    maxSize: DEFAULT_BODY_LIMIT,
    onError: () => {
      throw new HttpError(413, "body_too_large", `request body is larger than ${megabytes} MB`, {
        limit: DEFAULT_BODY_LIMIT,
      });
    },
  });
  return (c, next) => {
    // The handlers this request reaches (middleware is registered for "ALL").
    // Exempt only when each of them has a limit of its own.
    const handlers = matchedRoutes(c).filter((route) => route.method !== "ALL");
    const own =
      handlers.length > 0 &&
      handlers.every((route) => `${route.method} ${route.path}` in OWN_BODY_LIMITS);
    return own ? next() : limit(c, next);
  };
}

function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) {
    return error;
  }
  if (error instanceof ValidationError) {
    return new HttpError(400, "validation", error.message, { field: error.field });
  }
  if (error instanceof StoreError) {
    return new HttpError(STORE_ERROR_STATUS[error.code], error.code, error.message, error.details);
  }
  if (error instanceof HTTPException) {
    return new HttpError(error.status === 404 ? 404 : 400, "bad_request", error.message);
  }
  return new HttpError(500, "internal", "internal server error");
}

export function createApp({ verifyToken, store, notifier, corsOrigins, agent, workers }: AppDeps) {
  const app = new Hono<Env>();

  // Before auth, so CORS preflight requests are answered without a token.
  app.use(
    "/api/*",
    cors({
      origin: [...corsOrigins],
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      allowHeaders: ["Authorization", "Content-Type"],
      maxAge: 600,
    }),
  );

  // Security headers for all API responses.
  app.use("/api/*", async (c, next) => {
    await next();
    c.header("X-Frame-Options", "DENY");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
    c.header("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
    // HSTS is set by the reverse proxy (nginx, ingress) in production.
  });

  // Liveness/readiness for orchestrators: no token, no database round trip.
  app.get("/api/health", (c) => c.json({ status: "ok" }));

  app.use("/api/*", async (c, next) => {
    if (c.req.path === "/api/health") {
      return next();
    }
    const token = /^Bearer (.+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
    if (!token) {
      throw unauthorized("missing bearer token");
    }
    let user: AuthUser;
    try {
      user = await verifyToken(token);
    } catch {
      throw unauthorized("invalid or expired token");
    }
    await store.upsertUser(user);
    c.set("user", user);
    await next();
  });

  // After auth: anonymous requests are turned away without reading the body.
  app.use("/api/*", defaultBodyLimit());

  const deps = { store, notifier };
  registerProjectRoutes(app, { ...deps, ...(workers && { workers }) });
  registerMemberRoutes(app, deps);
  registerPageRoutes(app, deps);
  registerComponentRoutes(app, deps);
  registerPresetRoutes(app, deps);
  registerColorRoutes(app, deps);
  registerAssetRoutes(app, deps);
  registerAgentRoutes(app, { ...deps, agent });

  app.notFound((c) =>
    c.json<ErrorBody>({ error: { code: "not_found", message: "route not found" } }, 404),
  );

  app.onError((error, c) => {
    const http = toHttpError(error);
    if (http.status === 500) {
      console.error("API request failed:", c.req.method, c.req.path, error);
    }
    const body: ErrorBody = {
      error: {
        code: http.code,
        message: http.message,
        ...(http.details && { details: http.details }),
      },
    };
    return c.json(body, http.status);
  });

  return app;
}
