import type { Hono } from "hono";
import { nameBodySchema } from "../../../shared/schemas.ts";
import { formatDocumentName } from "../../documents.ts";
import { type Env, pathId, type RouteDeps, readBody, requireRole } from "../context.ts";
import { notFound } from "../errors.ts";
import { parseInput } from "../validate.ts";

export function registerComponentRoutes(app: Hono<Env>, { store, notifier }: RouteDeps) {
  app.get("/api/projects/:pid/components", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "component:read");
    return c.json(await store.listComponents(projectId));
  });

  app.post("/api/projects/:pid/components", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "component:create");
    const name = parseInput(nameBodySchema, await readBody(c)).name;
    return c.json(await store.createComponent(projectId, name, c.get("user").id), 201);
  });

  app.patch("/api/projects/:pid/components/:cid", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "component:rename");
    const componentId = pathId(c, "cid", "component");
    const name = parseInput(nameBodySchema, await readBody(c)).name;
    const component = await store.renameComponent(projectId, componentId, name);
    if (!component) {
      throw notFound("component");
    }
    return c.json(component);
  });

  // Soft delete: instances keep resolving; open master connections reconnect read-only.
  app.delete("/api/projects/:pid/components/:cid", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "component:delete");
    const componentId = pathId(c, "cid", "component");
    if (!(await store.deleteComponent(projectId, componentId))) {
      throw notFound("component");
    }
    notifier.closeDocuments([formatDocumentName("component", componentId)]);
    return c.body(null, 204);
  });
}
