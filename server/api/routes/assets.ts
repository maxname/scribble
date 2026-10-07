import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { assetNameSchema } from "../../../shared/schemas.ts";
import { checkImage, MAX_ASSET_BYTES } from "../../assets.ts";
import { type Env, pathId, type RouteDeps, requireRole } from "../context.ts";
import { HttpError, notFound } from "../errors.ts";
import { parseInput } from "../validate.ts";

// Served images never run anything, even when opened directly: a sandboxing
// CSP (SVG scripts and links stay inert), no MIME sniffing.
const FILE_HEADERS = {
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  "X-Content-Type-Options": "nosniff",
  // Asset bytes never change (a new upload gets a new id).
  "Cache-Control": "private, max-age=31536000, immutable",
};

// The project's image library (icons inside shapes): shared by all members,
// managed by editors. Uploads are the raw file (name in `?name=`).
export function registerAssetRoutes(app: Hono<Env>, { store }: RouteDeps) {
  app.get("/api/projects/:pid/assets", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "asset:read");
    return c.json(await store.listAssets(projectId));
  });

  app.post(
    "/api/projects/:pid/assets",
    bodyLimit({
      maxSize: MAX_ASSET_BYTES,
      onError: () => {
        throw new HttpError(413, "too_large", "image is larger than 512 KB");
      },
    }),
    async (c) => {
      const projectId = pathId(c, "pid", "project");
      await requireRole(c, store, projectId, "asset:create");
      const name = parseInput(assetNameSchema, c.req.query("name"));
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      const check = checkImage(bytes);
      if (!check.ok) {
        throw new HttpError(400, "invalid_image", check.reason);
      }
      return c.json(
        await store.createAsset(projectId, name, check.mime, bytes, c.get("user").id),
        201,
      );
    },
  );

  app.get("/api/projects/:pid/assets/:id", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "asset:read");
    const file = await store.getAssetFile(projectId, pathId(c, "id", "asset"));
    if (!file) {
      throw notFound("asset");
    }
    return c.body(new Uint8Array(file.data), 200, { ...FILE_HEADERS, "Content-Type": file.mime });
  });

  app.delete("/api/projects/:pid/assets/:id", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "asset:delete");
    if (!(await store.deleteAsset(projectId, pathId(c, "id", "asset")))) {
      throw notFound("asset");
    }
    return c.body(null, 204);
  });
}
