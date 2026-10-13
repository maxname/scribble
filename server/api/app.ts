import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import type { AuthUser } from "../auth.ts";
import { StoreError } from "../db/errors.ts";
import type { CollabNotifier, Env } from "./context.ts";
import { type ErrorBody, HttpError, STORE_ERROR_STATUS, unauthorized } from "./errors.ts";
import { type AgentDeps, registerAgentRoutes } from "./routes/agent.ts";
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
}

function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) {
    return error;
  }
  if (error instanceof ValidationError) {
    return new HttpError(400, "validation", error.message, { field: error.field });
  }
  if (error instanceof StoreError) {
    return new HttpError(STORE_ERROR_STATUS[error.code], error.code, error.message);
  }
  if (error instanceof HTTPException) {
    return new HttpError(error.status === 404 ? 404 : 400, "bad_request", error.message);
  }
  return new HttpError(500, "internal", "internal server error");
}

export function createApp({ verifyToken, store, notifier, corsOrigins, agent }: AppDeps) {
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

  const deps = { store, notifier };
  registerProjectRoutes(app, deps);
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
