import type { Hono } from "hono";
import { inviteMemberSchema, updateMemberSchema } from "../../../shared/schemas.ts";
import { mayRemoveMember } from "../../permissions.ts";
import {
  type AppContext,
  type Env,
  pathId,
  type RouteDeps,
  readBody,
  requireRole,
} from "../context.ts";
import { forbidden, HttpError, notFound } from "../errors.ts";
import { parseInput } from "../validate.ts";

// Member ids are Keycloak subjects (opaque strings), not our uuids.
function memberId(c: AppContext): string {
  const id = c.req.param("uid");
  if (!id || id.length > 255) {
    throw notFound("member");
  }
  return id;
}

export function registerMemberRoutes(app: Hono<Env>, { store, notifier }: RouteDeps) {
  // Role changes and removals must take effect on open collab connections too.
  async function reauthorizeProject(projectId: string) {
    notifier.closeDocuments(await store.listProjectDocumentNames(projectId));
  }

  app.get("/api/projects/:pid/members", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "member:list");
    return c.json(await store.listMembers(projectId));
  });

  // Invite an already-registered user by email.
  app.post("/api/projects/:pid/members", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "member:add");
    const { email, role } = parseInput(inviteMemberSchema, await readBody(c));

    const user = await store.findUserByEmail(email);
    if (!user) {
      throw new HttpError(
        404,
        "user_not_found",
        "no registered user with this email; they need to sign in once first",
      );
    }
    const member = await store.changeMember(
      projectId,
      { type: "add", userId: user.id, role },
      c.get("user").id,
    );
    return c.json(member, 201);
  });

  app.patch("/api/projects/:pid/members/:uid", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "member:update");
    const userId = memberId(c);
    const { role } = parseInput(updateMemberSchema, await readBody(c));

    const member = await store.changeMember(
      projectId,
      { type: "update", userId, role },
      c.get("user").id,
    );
    await reauthorizeProject(projectId);
    return c.json(member);
  });

  // Owners remove anyone; any member may leave.
  app.delete("/api/projects/:pid/members/:uid", async (c) => {
    const projectId = pathId(c, "pid", "project");
    const actor = c.get("user");
    const role = await store.getProjectRole(projectId, actor.id);
    if (role === null) {
      throw notFound("project");
    }
    const userId = memberId(c);
    if (!mayRemoveMember({ id: actor.id, role }, userId)) {
      throw forbidden();
    }

    await store.changeMember(projectId, { type: "remove", userId }, actor.id);
    await reauthorizeProject(projectId);
    return c.body(null, 204);
  });
}
