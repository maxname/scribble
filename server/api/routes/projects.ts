import type { Hono } from "hono";
import { projectFileName } from "../../../shared/project-file.ts";
import { coverBodySchema, nameBodySchema, uuidSchema } from "../../../shared/schemas.ts";
import { buildProjectFile } from "../../export.ts";
import { type Env, pathId, type RouteDeps, readBody, requireRole } from "../context.ts";
import { notFound } from "../errors.ts";
import { parseInput } from "../validate.ts";

// A uuid from the query string; anything else names nothing (404).
function queryId(value: string): string {
  const result = uuidSchema.safeParse(value);
  if (!result.success) {
    throw notFound("page");
  }
  return result.data;
}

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

  app.get("/api/projects/:pid/export/summary", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "project:export");
    return c.json(await store.getExportSummary(projectId));
  });

  // The .scribble file. ?page=<id> exports one page; ?icons=0 / ?styles=0
  // leave the icons / project styles out.
  app.get("/api/projects/:pid/export", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "project:export");
    const page = c.req.query("page");
    const data = await store.loadExport(projectId, {
      pageId: page === undefined ? undefined : queryId(page),
      icons: c.req.query("icons") !== "0",
      styles: c.req.query("styles") !== "0",
    });
    if (!data) {
      throw notFound(page === undefined ? "project" : "page");
    }
    const file = buildProjectFile(data);
    const name = projectFileName(data.name);
    return c.body(file as Uint8Array<ArrayBuffer>, 200, {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="project.scribble"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "no-store",
    });
  });

  app.delete("/api/projects/:pid", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "project:delete");
    notifier.closeDocuments(await store.deleteProject(projectId));
    return c.body(null, 204);
  });
}
