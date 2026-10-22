import { strFromU8, unzipSync } from "fflate";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../auth.ts";
import { createAsset } from "../db/assets.ts";
import { createColor } from "../db/colors.ts";
import { MAX_PAGES } from "../db/pages.ts";
import { createPreset } from "../db/presets.ts";
import { createTestDatabase, type TestDatabase } from "../db/testing.ts";
import { buildProjectFile } from "../export.ts";
import { nodesState, stateNodes } from "../page-doc.ts";
import { createDocumentStore } from "../storage.ts";
import { DEFAULT_WORKERS, liveWorkers, type WorkerConfig } from "../worker.ts";
import { createApp } from "./app.ts";
import { createPgStore } from "./store.ts";

// The REST API end to end against a real, migrated database; only token
// verification is faked ("token:<user id>").

const users: Record<string, AuthUser> = {
  owner: { id: "sub-owner", name: "owner", email: "owner@scribble.test" },
  editor: { id: "sub-editor", name: "editor", email: "editor@scribble.test" },
  viewer: { id: "sub-viewer", name: "viewer", email: "viewer@scribble.test" },
  outsider: { id: "sub-outsider", name: "outsider", email: "outsider@scribble.test" },
};

let db: TestDatabase;
let pool: pg.Pool;
const notifier = { closeDocuments: vi.fn() };

beforeAll(async () => {
  db = await createTestDatabase();
  pool = db.pool;
}, 30_000);

afterAll(async () => {
  await db?.drop();
});

function testApp(workers?: WorkerConfig, store = createPgStore(pool)) {
  return createApp({
    verifyToken: async (token) => {
      const user = users[token.replace(/^token:/, "")];
      if (!user) {
        throw new Error("unknown token");
      }
      return user;
    },
    store,
    notifier,
    corsOrigins: ["http://localhost:5173"],
    ...(workers && { workers }),
  });
}

function api() {
  const app = testApp();
  return async (as: keyof typeof users, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: {
        Authorization: `Bearer token:${as}`,
        ...(body !== undefined && { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
}

describe("REST API with Postgres", () => {
  it("runs the project lifecycle with per-role permissions", async () => {
    const call = api();

    // Users exist once they made any authenticated request.
    for (const name of Object.keys(users) as (keyof typeof users)[]) {
      expect((await call(name, "GET", "/api/me")).status).toBe(200);
    }

    const created = await call("owner", "POST", "/api/projects", { name: "Roadmap" });
    expect(created).toMatchObject({ status: 201, body: { name: "Roadmap", role: "owner" } });
    const pid: string = created.body.id;
    const base = `/api/projects/${pid}`;

    // Invite by email (case-insensitive).
    expect(
      (
        await call("owner", "POST", `${base}/members`, {
          email: "EDITOR@scribble.test",
          role: "editor",
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await call("owner", "POST", `${base}/members`, {
          email: "viewer@scribble.test",
          role: "viewer",
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await call("owner", "POST", `${base}/members`, {
          email: "viewer@scribble.test",
          role: "editor",
        })
      ).body.error.code,
    ).toBe("already_member");

    // Visibility.
    expect((await call("outsider", "GET", base)).status).toBe(404);
    expect((await call("outsider", "GET", "/api/projects")).body).toEqual([]);
    expect((await call("viewer", "GET", base)).body).toMatchObject({ role: "viewer" });
    expect((await call("viewer", "GET", `${base}/members`)).body).toHaveLength(3);

    // Pages: viewers read, editors write.
    const pages = await call("viewer", "GET", `${base}/pages`);
    expect(pages.body.map((p: { name: string }) => p.name)).toEqual(["Страница 1"]);
    expect((await call("viewer", "POST", `${base}/pages`, { name: "Nope" })).status).toBe(403);
    const second = await call("editor", "POST", `${base}/pages`, { name: "Flows" });
    expect(second).toMatchObject({ status: 201, body: { name: "Flows", position: 1 } });

    const reordered = await call("editor", "PUT", `${base}/pages/order`, {
      ids: [second.body.id, pages.body[0].id],
    });
    expect(reordered.body.map((p: { name: string }) => p.name)).toEqual(["Flows", "Страница 1"]);

    // Components: same rules; soft delete hides them and closes the master doc.
    expect((await call("viewer", "POST", `${base}/components`, { name: "Card" })).status).toBe(403);
    const component = await call("editor", "POST", `${base}/components`, { name: "Card" });
    expect(component.status).toBe(201);
    // Listed with its master once its document is stored (by the collab server).
    const master = { id: "m", type: "rect", x: 0, y: 0, width: 160, height: 64, text: "Card" };
    await createDocumentStore(pool).store(
      `component:${component.body.id}`,
      nodesState([master]),
      undefined,
      { master },
    );
    expect((await call("viewer", "GET", `${base}/components`)).body).toMatchObject([
      { id: component.body.id, name: "Card", master },
    ]);
    expect((await call("editor", "DELETE", `${base}/components/${component.body.id}`)).status).toBe(
      204,
    );
    expect(notifier.closeDocuments).toHaveBeenLastCalledWith([`component:${component.body.id}`]);
    expect((await call("viewer", "GET", `${base}/components`)).body).toEqual([]);

    // Owner-only actions.
    expect((await call("editor", "PATCH", base, { name: "Mine" })).status).toBe(403);
    expect(
      (await call("editor", "PATCH", `${base}/members/${users.viewer?.id}`, { role: "editor" }))
        .status,
    ).toBe(403);
    expect((await call("owner", "PATCH", base, { name: "Roadmap 2026" })).body.name).toBe(
      "Roadmap 2026",
    );

    // Invariants.
    expect(
      (await call("owner", "PATCH", `${base}/members/${users.owner?.id}`, { role: "viewer" })).body
        .error.code,
    ).toBe("last_owner");
    expect((await call("editor", "DELETE", `${base}/pages/${second.body.id}`)).status).toBe(204);
    expect(notifier.closeDocuments).toHaveBeenLastCalledWith([`page:${second.body.id}`]);
    expect(
      (await call("editor", "DELETE", `${base}/pages/${pages.body[0].id}`)).body.error.code,
    ).toBe("last_page");

    // Leaving and removal re-authorize open collab connections.
    expect((await call("viewer", "DELETE", `${base}/members/${users.viewer?.id}`)).status).toBe(
      204,
    );
    expect((await call("viewer", "GET", base)).status).toBe(404);

    // Deleting the project.
    expect((await call("editor", "DELETE", base)).status).toBe(403);
    expect((await call("owner", "DELETE", base)).status).toBe(204);
    expect((await call("owner", "GET", base)).status).toBe(404);
  });

  it("exports the stored project with the same content as before", async () => {
    const call = api();
    const owner = users.owner as AuthUser;
    const pid: string = (await call("owner", "POST", "/api/projects", { name: "Q4 roadmap" })).body
      .id;
    const [page] = (await call("owner", "GET", `/api/projects/${pid}/pages`)).body;
    const second = (await call("owner", "POST", `/api/projects/${pid}/pages`, { name: "Empty" }))
      .body;
    const nodes = [
      { id: "f", type: "frame", x: 0, y: 0, width: 400, height: 300, text: "PROD" },
      { id: "a", type: "rect", x: 16, y: 16, width: 96, height: 48, parent: "f", icons: ["i"] },
    ];
    const state = nodesState(nodes);
    await createDocumentStore(pool).store(`page:${page.id}`, state);
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const asset = await createAsset(pool, pid, "pg.svg", "image/svg+xml", svg, owner.id);
    const style = {
      strokeColor: "ink",
      strokeWidth: 2,
      strokeStyle: "solid",
      fillColor: "#e6eefb",
      fillStyle: "solid",
      gradientColor: "auto",
      gradientDirection: "south",
      radius: 0,
      shadow: false,
      startArrow: "none",
      endArrow: "none",
      routing: "straight",
      fontFamily: "sans",
      fontSize: 14,
      bold: false,
      italic: false,
      underline: false,
      textColor: "ink",
      textAlign: "center",
      verticalAlign: "middle",
    } as const;
    await createPreset(pool, pid, "Service", style, owner.id);
    await createColor(pool, pid, "#1e3a6e", owner.id);

    const response = await testApp().request(`/api/projects/${pid}/export`, {
      headers: { Authorization: "Bearer token:owner" },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("q4-roadmap.scribble");
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    const before = unzipSync(
      buildProjectFile({
        name: "Q4 roadmap",
        pages: [
          // As the export decoded stored pages before.
          { id: page.id, name: page.name, nodes: stateNodes(state) },
          { id: second.id, name: second.name, nodes: [] },
        ],
        assets: [{ id: asset.id, name: "pg.svg", mime: "image/svg+xml", data: svg }],
        presets: [{ name: "Service", style }],
        colors: ["#1e3a6e"],
      }),
    );
    const manifest = (bytes?: Uint8Array) => {
      const { exportedAt, ...rest } = JSON.parse(strFromU8(bytes as Uint8Array));
      expect(Date.parse(exportedAt)).not.toBeNaN();
      return rest;
    };
    expect(manifest(files["manifest.json"])).toEqual(manifest(before["manifest.json"]));
    const { "manifest.json": _, ...rest } = files;
    const { "manifest.json": __, ...restBefore } = before;
    expect(rest).toEqual(restBefore);
  });

  it("refuses an export past MAX_EXPORT_MB by the stored sizes, before reading it", async () => {
    const call = api();
    const pid: string = (await call("owner", "POST", "/api/projects", { name: "Big" })).body.id;
    const [page] = (await call("owner", "GET", `/api/projects/${pid}/pages`)).body;
    const small = (await call("owner", "POST", `/api/projects/${pid}/pages`, { name: "Small" }))
      .body;
    const docs = createDocumentStore(pool);
    // One state: its length varies with the document's random client id.
    const smallState = nodesState([]);
    await docs.store(`page:${page.id}`, new Uint8Array(1536 * 1024).fill(1));
    await docs.store(`page:${small.id}`, smallState);
    const app = testApp({ ...DEFAULT_WORKERS, maxExportMb: 1 });
    const get = (query = "") =>
      app.request(`/api/projects/${pid}/export${query}`, {
        headers: { Authorization: "Bearer token:owner" },
      });
    const refused = await get();
    expect(refused.status).toBe(409);
    const { error } = (await refused.json()) as {
      error: { code: string; details: Record<string, number> };
    };
    expect(error.code).toBe("export_limit");
    expect(error.details).toEqual({
      limit: 1024 * 1024,
      bytes: 1536 * 1024 + smallState.length,
    });
    // One page within it goes through.
    const one = await get(`?page=${small.id}`);
    expect(one.status).toBe(200);
    expect(Object.keys(unzipSync(new Uint8Array(await one.arrayBuffer())))).toContain(
      "pages/1.json",
    );
  });

  it("refuses an export whose pages grew past MAX_EXPORT_MB after it was planned", async () => {
    const call = api();
    const pid: string = (await call("owner", "POST", "/api/projects", { name: "Grown" })).body.id;
    const [page] = (await call("owner", "GET", `/api/projects/${pid}/pages`)).body;
    const docs = createDocumentStore(pool);
    await docs.store(`page:${page.id}`, nodesState([]));
    const store = createPgStore(pool);
    let grow = true;
    // Saved again, at 1.5 MB, once the export is planned (by the small size).
    const app = testApp(
      { ...DEFAULT_WORKERS, maxExportMb: 1 },
      {
        ...store,
        async planExport(projectId, options) {
          const plan = await store.planExport(projectId, options);
          if (grow) await docs.store(`page:${page.id}`, new Uint8Array(1536 * 1024).fill(1));
          return plan;
        },
      },
    );
    const get = () =>
      app.request(`/api/projects/${pid}/export`, {
        headers: { Authorization: "Bearer token:owner" },
      });
    const refused = await get();
    expect(refused.status).toBe(409);
    const { error } = (await refused.json()) as {
      error: { code: string; details: Record<string, number> };
    };
    expect(error).toMatchObject({
      code: "export_limit",
      details: { limit: 1024 * 1024, bytes: 1536 * 1024 },
    });
    expect(liveWorkers()).toBe(0);
    // Its place is free again; back within the limit, it goes through.
    grow = false;
    await docs.store(`page:${page.id}`, nodesState([]));
    const next = await get();
    expect(next.status).toBe(200);
    await next.arrayBuffer();
  });

  it("creates nothing when the client goes away while its file is unpacked", async () => {
    const owned = async () =>
      (
        await pool.query<{ n: number }>(
          "select count(*)::int as n from projects where created_by = $1",
          [users.viewer?.id],
        )
      ).rows[0]?.n;
    const before = await owned();
    const file = (nodes: unknown[]) =>
      buildProjectFile({
        name: "Imported",
        pages: [{ name: "P", nodes: nodes as never[] }],
        assets: [],
        presets: [],
        colors: [],
      }) as Uint8Array<ArrayBuffer>;
    const app = testApp();
    const post = (body: Uint8Array<ArrayBuffer>, signal?: AbortSignal) =>
      app.request("/api/projects/import", {
        method: "POST",
        headers: { Authorization: "Bearer token:viewer", "Content-Type": "application/zip" },
        body,
        ...(signal && { signal }),
      });
    const abort = new AbortController();
    const gone = post(
      file(Array.from({ length: 20_000 }, (_, i) => ({ id: `n${i}`, text: "x".repeat(500) }))),
      abort.signal,
    );
    await vi.waitFor(() => expect(liveWorkers()).toBe(1), { interval: 1 });
    abort.abort("Client connection prematurely closed.");
    expect((await gone).status).toBe(400);
    expect(liveWorkers()).toBe(0);
    expect(await owned()).toBe(before);

    // The place is free at once: the next import goes through.
    const next = await post(file([]));
    expect(next.status).toBe(200);
    expect((await next.text()).trim().split("\n").at(-1)).toContain('"done":true');
    expect(await owned()).toBe((before ?? 0) + 1);
  }, 60_000);

  it("turns away a page past the project's limit with page_limit", async () => {
    const call = api();
    const created = await call("owner", "POST", "/api/projects", { name: "Full" });
    const pid: string = created.body.id;
    await pool.query(
      `insert into pages (project_id, name, position, created_by)
       select $1, 'P' || n, n, $2 from generate_series(1, $3::int - 1) n`,
      [pid, users.owner?.id, MAX_PAGES],
    );
    const refused = await call("owner", "POST", `/api/projects/${pid}/pages`, { name: "More" });
    expect(refused).toMatchObject({ status: 409, body: { error: { code: "page_limit" } } });
  });
});
