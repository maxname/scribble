import type { Hono } from "hono";
import { coverBodySchema, nameBodySchema } from "../../../shared/schemas.ts";
import { type Env, pathId, type RouteDeps, readBody, requireRole } from "../context.ts";
import { notFound } from "../errors.ts";
import { parseInput } from "../validate.ts";

export function registerProjectRoutes(app: Hono<Env>, { store, notifier }: RouteDeps) {
  app.get("/api/me", (c) => c.json(c.get("user")));

  app.get("/api/projects", async (c) => c.json(await store.listProjects(c.get("user").id)));

  app.post("/api/projects", async (c) => {
    const name = parseInput(nameBodySchema, await readBody(c)).name;
    const { project } = await store.createProject(c.get("user").id, name);
    return c.json(project, 201);
  });

  app.get("/api/projects/:pid", async (c) => {
    const projectId = pathId(c, "pid", "project");
    const project = await store.getProject(projectId, c.get("user").id);
    if (!project) {
      throw notFound("project");
    }
    return c.json(project);
  });

  app.patch("/api/projects/:pid", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "project:rename");
    const name = parseInput(nameBodySchema, await readBody(c)).name;
    await store.renameProject(projectId, name);
    const project = await store.getProject(projectId, c.get("user").id);
    if (!project) {
      throw notFound("project");
    }
    return c.json(project);
  });

  app.put("/api/projects/:pid/cover", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "project:cover");
    const { frameId } = parseInput(coverBodySchema, await readBody(c));
    await store.setProjectCover(projectId, frameId);
    return c.body(null, 204);
  });

  app.delete("/api/projects/:pid", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "project:delete");
    notifier.closeDocuments(await store.deleteProject(projectId));
    return c.body(null, 204);
  });
}
