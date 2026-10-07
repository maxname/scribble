import type { Hono } from "hono";
import { createPresetSchema } from "../../../shared/schemas.ts";
import { type Env, pathId, type RouteDeps, readBody, requireRole } from "../context.ts";
import { notFound } from "../errors.ts";
import { parseInput } from "../validate.ts";

// Project style presets: shared by all members, managed by editors.
export function registerPresetRoutes(app: Hono<Env>, { store }: RouteDeps) {
  app.get("/api/projects/:pid/presets", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "preset:read");
    return c.json(await store.listPresets(projectId));
  });

  app.post("/api/projects/:pid/presets", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "preset:create");
    const { name, style } = parseInput(createPresetSchema, await readBody(c));
    return c.json(await store.createPreset(projectId, name, style, c.get("user").id), 201);
  });

  app.delete("/api/projects/:pid/presets/:id", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "preset:delete");
    const presetId = pathId(c, "id", "preset");
    if (!(await store.deletePreset(projectId, presetId))) {
      throw notFound("preset");
    }
    return c.body(null, 204);
  });
}
