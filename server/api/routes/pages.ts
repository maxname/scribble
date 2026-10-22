import type { Hono } from "hono";
import { nameBodySchema, reorderPagesSchema } from "../../../shared/schemas.ts";
import { type Env, pathId, type RouteDeps, readBody, requireRole } from "../context.ts";
import { notFound } from "../errors.ts";
import { parseInput } from "../validate.ts";

export function registerPageRoutes(app: Hono<Env>, { store, notifier }: RouteDeps) {
  app.get("/api/projects/:pid/pages", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "page:read");
    return c.json(await store.listPages(projectId));
  });

  // The referable blocks of every page (shared/page-blocks.ts): what a
  // participant on one page may stand for on another. Every member reads it.
  app.get("/api/projects/:pid/blocks", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "page:read");
    return c.json({ pages: await store.listProjectBlocks(projectId) });
  });

  // The diagrams of every page (shared/page-diagrams.ts): the project's
  // templates, put in as copies. Every member reads them; one template's
  // node is fetched when it is put in.
  app.get("/api/projects/:pid/templates", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "page:read");
    return c.json({ templates: await store.listProjectTemplates(projectId) });
  });

  app.get("/api/projects/:pid/templates/:page/:id", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "page:read");
    const pageId = pathId(c, "page", "page");
    // A node id: any string a page keeps (doc.ts reads ids up to 100).
    const id = c.req.param("id");
    if (!id || id.length > 100) throw notFound("template");
    const node = await store.getProjectTemplate(projectId, pageId, id);
    if (!node) throw notFound("template");
    return c.json({ node });
  });

  app.post("/api/projects/:pid/pages", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "page:create");
    const name = parseInput(nameBodySchema, await readBody(c)).name;
    return c.json(await store.createPage(projectId, name, c.get("user").id), 201);
  });

  // Registered before /pages/:id; "order" is not a uuid so it never matches a page anyway.
  app.put("/api/projects/:pid/pages/order", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "page:reorder");
    const ids = parseInput(reorderPagesSchema, await readBody(c)).ids;
    return c.json(await store.reorderPages(projectId, ids));
  });

  app.get("/api/projects/:pid/pages/:id", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "page:read");
    const page = await store.getPage(projectId, pathId(c, "id", "page"));
    if (!page) {
      throw notFound("page");
    }
    return c.json(page);
  });

  app.patch("/api/projects/:pid/pages/:id", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "page:rename");
    const pageId = pathId(c, "id", "page");
    const name = parseInput(nameBodySchema, await readBody(c)).name;
    const page = await store.renamePage(projectId, pageId, name);
    if (!page) {
      throw notFound("page");
    }
    return c.json(page);
  });

  app.delete("/api/projects/:pid/pages/:id", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "page:delete");
    const documentName = await store.deletePage(projectId, pathId(c, "id", "page"));
    notifier.closeDocuments([documentName]);
    return c.body(null, 204);
  });
}
