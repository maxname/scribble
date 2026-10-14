import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../auth.ts";
import { MAX_PAGES } from "../db/pages.ts";
import { createTestDatabase, type TestDatabase } from "../db/testing.ts";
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

function api() {
  const app = createApp({
    verifyToken: async (token) => {
      const user = users[token.replace(/^token:/, "")];
      if (!user) {
        throw new Error("unknown token");
      }
      return user;
    },
    store: createPgStore(pool),
    notifier,
    corsOrigins: ["http://localhost:5173"],
  });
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
