import type { Hono } from "hono";
import { createColorSchema } from "../../../shared/schemas.ts";
import { type Env, pathId, type RouteDeps, readBody, requireRole } from "../context.ts";
import { notFound } from "../errors.ts";
import { parseInput } from "../validate.ts";

// Project colours (the colour picker's «Цвета проекта»): shared by all
// members, managed by editors.
export function registerColorRoutes(app: Hono<Env>, { store }: RouteDeps) {
  app.get("/api/projects/:pid/colors", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "color:read");
    return c.json(await store.listColors(projectId));
  });

  app.post("/api/projects/:pid/colors", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "color:create");
    const { color } = parseInput(createColorSchema, await readBody(c));
    return c.json(await store.createColor(projectId, color, c.get("user").id), 201);
  });

  app.delete("/api/projects/:pid/colors/:id", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "color:delete");
    const colorId = pathId(c, "id", "color");
    if (!(await store.deleteColor(projectId, colorId))) {
      throw notFound("color");
    }
    return c.body(null, 204);
  });
}
