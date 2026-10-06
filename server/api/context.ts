import type { Context } from "hono";
import type { AuthUser } from "../auth.ts";
import { type Action, can, type Role } from "../permissions.ts";
import { forbidden, notFound } from "./errors.ts";
import type { ApiStore } from "./store.ts";
import { parseUuid, readObject, ValidationError } from "./validate.ts";

export type Env = { Variables: { user: AuthUser } };
export type AppContext = Context<Env>;

// Closes open collab connections so clients reconnect and are re-authorized
// (after a delete, a role change or a membership removal).
export interface CollabNotifier {
  closeDocuments(names: readonly string[]): void;
}

export interface RouteDeps {
  store: ApiStore;
  notifier: CollabNotifier;
}

// Path ids that are not valid uuids cannot exist, so they are a plain 404.
export function pathId(c: AppContext, param: string, what: string): string {
  try {
    return parseUuid(c.req.param(param));
  } catch {
    throw notFound(what);
  }
}

export async function readBody(c: AppContext): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new ValidationError("body", "request body must be valid JSON");
  }
  return readObject(body);
}

// Resolves the caller's role in the project and checks the action.
// Non-members get 404 (existence is not leaked); members lacking the action get 403.
export async function requireRole(
  c: AppContext,
  store: ApiStore,
  projectId: string,
  action: Action,
): Promise<Role> {
  const role = await store.getProjectRole(projectId, c.get("user").id);
  if (role === null) {
    throw notFound("project");
  }
  if (!can(role, action)) {
    throw forbidden();
  }
  return role;
}
