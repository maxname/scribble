import type { Context } from "hono";
import { uuidSchema } from "../../shared/schemas.ts";
import type { AuthUser } from "../auth.ts";
import { type Action, can, type Role } from "../permissions.ts";
import { forbidden, notFound } from "./errors.ts";
import type { ApiStore } from "./store.ts";
import { ValidationError } from "./validate.ts";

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
  const result = uuidSchema.safeParse(c.req.param(param));
  if (!result.success) {
    throw notFound(what);
  }
  return result.data;
}

// The JSON body, still unvalidated: routes pass it through parseInput().
export async function readBody(c: AppContext): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new ValidationError("body", "request body must be valid JSON");
  }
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
