import { randomBytes, randomUUID } from "node:crypto";
import { strToU8, zipSync } from "fflate";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { PAGE_SCHEMA, pageSchema } from "../../shared/page-schema.ts";
import { type PagePreview, PREVIEW_VERSION } from "../../shared/preview.ts";
import type { AuthUser } from "../auth.ts";
import { formatDocumentName } from "../documents.ts";
import { buildProjectFile, exportLimits, joinChunks, packProjectFile } from "../export.ts";
import { readProjectFile } from "../import.ts";
import { nodesState, stateNodes } from "../page-doc.ts";
import { createDocumentStore } from "../storage.ts";
import { getDocumentAccess, listProjectDocumentNames } from "./access.ts";
import {
  deleteConversation,
  getConversation,
  listConversations,
  saveConversation,
} from "./agent.ts";
import { createAsset, deleteAsset, getAssetFile, listAssets, MAX_ASSETS } from "./assets.ts";
import { createColor, deleteColor, listColors } from "./colors.ts";
import {
  createComponent,
  deleteComponent,
  listComponents,
  MAX_COMPONENTS,
  renameComponent,
} from "./components.ts";
import { StoreError } from "./errors.ts";
import { planExport, readAssets, readPageDocument } from "./export.ts";
import { ImportCancelled, importProject } from "./import.ts";
import { changeMember, getProjectRole, listMembers } from "./members.ts";
import {
  createPage,
  deletePage,
  getPage,
  listPages,
  MAX_PAGES,
  renamePage,
  reorderPages,
} from "./pages.ts";
import { createPreset, deletePreset, listPresets, MAX_PRESETS } from "./presets.ts";
import {
  createProject,
  deleteProject,
  getProject,
  listProjects,
  renameProject,
} from "./projects.ts";
import { createTestDatabase, type TestDatabase } from "./testing.ts";
import { findUserByEmail, upsertUser } from "./users.ts";

let db: TestDatabase;
let pool: pg.Pool;

beforeAll(async () => {
  db = await createTestDatabase();
  pool = db.pool;
}, 30_000);

afterAll(async () => {
  await db?.drop();
});

let seq = 0;
async function newUser(label = "user"): Promise<AuthUser> {
  seq++;
  const user = {
    id: `sub-${label}-${seq}`,
    name: `${label}${seq}`,
    email: `${label}${seq}@scribble.test`,
  };
  await upsertUser(pool, user);
  return user;
}

async function newProject(owner: AuthUser) {
  return createProject(pool, owner.id, "Board");
}

async function expectStoreError(promise: Promise<unknown>, code: StoreError["code"]) {
  await expect(promise).rejects.toSatisfy(
    (error: unknown) => error instanceof StoreError && error.code === code,
  );
}

describe("users", () => {
  it("inserts, updates and finds users by email case-insensitively", async () => {
    const user = await newUser("alice");
    await upsertUser(pool, { ...user, name: "Alice Renamed" });

    const found = await findUserByEmail(pool, user.email.toUpperCase());
    expect(found).toEqual({ id: user.id, name: "Alice Renamed", email: user.email });
    expect(await findUserByEmail(pool, "nobody@scribble.test")).toBeNull();
  });

  it("rejects a second account with the same email", async () => {
    const user = await newUser("bob");
    await expectStoreError(
      upsertUser(pool, { id: "another-sub", name: "Bob 2", email: user.email.toUpperCase() }),
      "email_taken",
    );
  });
});

describe("projects", () => {
  it("creates a project with its creator as owner and a first page", async () => {
    const owner = await newUser();
    const { project, firstPage } = await newProject(owner);

    expect(project).toMatchObject({ name: "Board", role: "owner" });
    expect(firstPage).toMatchObject({ projectId: project.id, name: "Страница 1", position: 0 });
    expect(await getProjectRole(pool, project.id, owner.id)).toBe("owner");
    expect(await listPages(pool, project.id)).toHaveLength(1);
  });

  it("only shows projects to their members", async () => {
    const owner = await newUser();
    const outsider = await newUser();
    const { project } = await newProject(owner);

    expect((await listProjects(pool, owner.id)).map((p) => p.id)).toContain(project.id);
    expect((await listProjects(pool, outsider.id)).map((p) => p.id)).not.toContain(project.id);
    expect(await getProject(pool, project.id, outsider.id)).toBeNull();
    expect(await getProject(pool, project.id, owner.id)).toMatchObject({ role: "owner" });
  });

  it("caps the projects a user owns, also when creating them at once", async () => {
    const owner = await newUser();
    const limit = { maxOwned: 3 };
    await createProject(pool, owner.id, "One", limit);
    // Five at once for the last two places.
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) => createProject(pool, owner.id, `P${i}`, limit)),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    for (const result of results) {
      if (result.status === "rejected") {
        expect(result.reason).toMatchObject({ code: "project_limit", details: { limit: 3 } });
      }
    }
    expect(await listProjects(pool, owner.id)).toHaveLength(3);
    // Others' projects they are only a member of do not count; 0 is no limit.
    const other = await newUser();
    const { project } = await createProject(pool, other.id, "Theirs");
    await changeMember(
      pool,
      project.id,
      { type: "add", userId: owner.id, role: "editor" },
      other.id,
    );
    const owned = (await listProjects(pool, owner.id)).filter((p) => p.role === "owner");
    expect(owned).toHaveLength(3);
    await deleteProject(pool, owned[0]?.id ?? "");
    expect((await createProject(pool, owner.id, "Again", limit)).project.role).toBe("owner");
    await createProject(pool, owner.id, "Unlimited", { maxOwned: 0 });
    await expectStoreError(createProject(pool, owner.id, "Over", limit), "project_limit");
  });

  it("renames a project", async () => {
    const owner = await newUser();
    const { project } = await newProject(owner);
    expect(await renameProject(pool, project.id, "Renamed")).toBe(true);
    expect(await getProject(pool, project.id, owner.id)).toMatchObject({ name: "Renamed" });
    expect(await renameProject(pool, randomUUID(), "x")).toBe(false);
  });

  it("deletes a project with its pages, components, members and documents", async () => {
    const owner = await newUser();
    const { project, firstPage } = await newProject(owner);
    const component = await createComponent(pool, project.id, "Button", owner.id);
    const docs = createDocumentStore(pool);
    await docs.store(formatDocumentName("page", firstPage.id), new Uint8Array([1]));
    await docs.store(formatDocumentName("component", component.id), new Uint8Array([2]));

    const names = await deleteProject(pool, project.id);

    expect(names.sort()).toEqual(
      [
        formatDocumentName("page", firstPage.id),
        formatDocumentName("component", component.id),
        formatDocumentName("project", project.id),
      ].sort(),
    );
    expect(await docs.fetch(formatDocumentName("page", firstPage.id))).toBeNull();
    expect(await docs.fetch(formatDocumentName("component", component.id))).toBeNull();
    expect(await getProjectRole(pool, project.id, owner.id)).toBeNull();
    expect(await listPages(pool, project.id)).toEqual([]);
  });
});

describe("members", () => {
  it("adds, re-roles and removes members", async () => {
    const owner = await newUser("owner");
    const member = await newUser("member");
    const { project } = await newProject(owner);

    const added = await changeMember(
      pool,
      project.id,
      { type: "add", userId: member.id, role: "viewer" },
      owner.id,
    );
    expect(added).toEqual({
      userId: member.id,
      name: member.name,
      email: member.email,
      role: "viewer",
    });

    await changeMember(
      pool,
      project.id,
      { type: "update", userId: member.id, role: "editor" },
      owner.id,
    );
    expect((await listMembers(pool, project.id)).map((m) => [m.userId, m.role])).toEqual([
      [owner.id, "owner"],
      [member.id, "editor"],
    ]);

    const removed = await changeMember(
      pool,
      project.id,
      { type: "remove", userId: member.id },
      owner.id,
    );
    expect(removed).toBeNull();
    expect(await getProjectRole(pool, project.id, member.id)).toBeNull();
  });

  it("rejects invalid membership changes", async () => {
    const owner = await newUser();
    const stranger = await newUser();
    const { project } = await newProject(owner);

    await expectStoreError(
      changeMember(pool, project.id, { type: "add", userId: owner.id, role: "viewer" }, owner.id),
      "already_member",
    );
    await expectStoreError(
      changeMember(pool, project.id, { type: "remove", userId: stranger.id }, owner.id),
      "not_member",
    );
    await expectStoreError(
      changeMember(
        pool,
        project.id,
        { type: "update", userId: owner.id, role: "editor" },
        owner.id,
      ),
      "last_owner",
    );
    await expectStoreError(
      changeMember(pool, project.id, { type: "remove", userId: owner.id }, owner.id),
      "last_owner",
    );
    await expectStoreError(
      changeMember(pool, randomUUID(), { type: "remove", userId: owner.id }, owner.id),
      "not_found",
    );
  });

  it("never loses the last owner under concurrent demotions", async () => {
    const a = await newUser("a");
    const b = await newUser("b");
    const { project } = await newProject(a);
    await changeMember(pool, project.id, { type: "add", userId: b.id, role: "owner" }, a.id);

    const results = await Promise.allSettled([
      changeMember(pool, project.id, { type: "update", userId: a.id, role: "viewer" }, a.id),
      changeMember(pool, project.id, { type: "update", userId: b.id, role: "viewer" }, b.id),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected");
    expect(rejected?.status === "rejected" && (rejected.reason as StoreError).code).toBe(
      "last_owner",
    );
    const owners = (await listMembers(pool, project.id)).filter((m) => m.role === "owner");
    expect(owners).toHaveLength(1);
  });
});

describe("pages", () => {
  it("appends pages, also under concurrent creates", async () => {
    const owner = await newUser();
    const { project } = await newProject(owner);

    await Promise.all(
      ["A", "B", "C", "D", "E"].map((name) => createPage(pool, project.id, name, owner.id)),
    );

    const pages = await listPages(pool, project.id);
    expect(pages.map((p) => p.position)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(pages[0]?.name).toBe("Страница 1");
  });

  it("renames a page only within its own project", async () => {
    const owner = await newUser();
    const { project, firstPage } = await newProject(owner);
    const { project: other } = await newProject(owner);

    expect(await renamePage(pool, other.id, firstPage.id, "Hijack")).toBeNull();
    expect(await renamePage(pool, project.id, firstPage.id, "Intro")).toMatchObject({
      name: "Intro",
    });
    expect(await getPage(pool, other.id, firstPage.id)).toBeNull();
  });

  it("reorders pages and rejects an incomplete order", async () => {
    const owner = await newUser();
    const { project, firstPage } = await newProject(owner);
    const second = await createPage(pool, project.id, "Second", owner.id);
    const third = await createPage(pool, project.id, "Third", owner.id);

    const reordered = await reorderPages(pool, project.id, [third.id, firstPage.id, second.id]);
    expect(reordered.map((p) => [p.name, p.position])).toEqual([
      ["Third", 0],
      ["Страница 1", 1],
      ["Second", 2],
    ]);

    await expectStoreError(
      reorderPages(pool, project.id, [third.id, firstPage.id]),
      "order_mismatch",
    );
    await expectStoreError(
      reorderPages(pool, project.id, [third.id, firstPage.id, second.id, randomUUID()]),
      "order_mismatch",
    );
  });

  it("refuses a page past the project's limit until one is deleted", async () => {
    const owner = await newUser();
    const { project } = await newProject(owner);
    // The first page is there; the rest up to the limit directly.
    await pool.query(
      `insert into pages (project_id, name, position, created_by)
       select $1, 'P' || n, n, $2 from generate_series(1, $3::int - 1) n`,
      [project.id, owner.id, MAX_PAGES],
    );

    await expectStoreError(createPage(pool, project.id, "One too many", owner.id), "page_limit");
    const pages = await listPages(pool, project.id);
    expect(pages).toHaveLength(MAX_PAGES);

    await deletePage(pool, project.id, pages[1]?.id as string);
    await expect(createPage(pool, project.id, "Again", owner.id)).resolves.toMatchObject({
      name: "Again",
      position: MAX_PAGES,
    });
  });

  it("deletes a page with its document but keeps the last page", async () => {
    const owner = await newUser();
    const { project, firstPage } = await newProject(owner);
    const second = await createPage(pool, project.id, "Second", owner.id);
    const docs = createDocumentStore(pool);
    const name = formatDocumentName("page", second.id);
    await docs.store(name, new Uint8Array([7]));

    expect(await deletePage(pool, project.id, second.id)).toBe(name);
    expect(await docs.fetch(name)).toBeNull();

    await expectStoreError(deletePage(pool, project.id, firstPage.id), "last_page");
    await expectStoreError(deletePage(pool, project.id, randomUUID()), "not_found");
  });
});

describe("components", () => {
  it("creates, lists, renames and soft-deletes components", async () => {
    const owner = await newUser();
    const { project } = await newProject(owner);
    const card = await createComponent(pool, project.id, "card", owner.id);
    await createComponent(pool, project.id, "Button", owner.id);

    expect((await listComponents(pool, project.id)).map((c) => c.name)).toEqual(["Button", "card"]);
    expect(await renameComponent(pool, project.id, card.id, "Card")).toMatchObject({
      name: "Card",
    });

    expect(await deleteComponent(pool, project.id, card.id)).toBe(true);
    expect(await deleteComponent(pool, project.id, card.id)).toBe(false);
    expect((await listComponents(pool, project.id)).map((c) => c.name)).toEqual(["Button"]);
    expect(await renameComponent(pool, project.id, card.id, "Again")).toBeNull();
  });

  it("caps the components a project has, deleted ones included, also when created at once", async () => {
    const owner = await newUser();
    const { project } = await newProject(owner);
    // Three places left, one of them taken by a deleted component.
    await pool.query(
      `insert into components (project_id, name, created_by)
       select $1, 'C' || n, $2 from generate_series(1, $3) n`,
      [project.id, owner.id, MAX_COMPONENTS - 3],
    );
    const gone = await createComponent(pool, project.id, "Gone", owner.id);
    await deleteComponent(pool, project.id, gone.id);
    // Ten creates at once for the last two places.
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        createComponent(pool, project.id, `Late ${i}`, owner.id),
      ),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    for (const result of results) {
      if (result.status === "rejected") {
        expect(result.reason).toMatchObject({
          code: "component_limit",
          details: { limit: MAX_COMPONENTS },
        });
      }
    }
    const { rows } = await pool.query<{ n: number }>(
      "select count(*)::int as n from components where project_id = $1",
      [project.id],
    );
    expect(rows[0]?.n).toBe(MAX_COMPONENTS);
    expect(await listComponents(pool, project.id)).toHaveLength(MAX_COMPONENTS - 1);
    // Another project has its own places; one that does not exist is not found.
    expect(
      (await createComponent(pool, (await newProject(owner)).project.id, "A", owner.id)).name,
    ).toBe("A");
    await expectStoreError(createComponent(pool, randomUUID(), "X", owner.id), "not_found");
  });
});

describe("document access", () => {
  it("returns the member's role for page documents", async () => {
    const owner = await newUser();
    const viewer = await newUser();
    const outsider = await newUser();
    const { project, firstPage } = await newProject(owner);
    await changeMember(
      pool,
      project.id,
      { type: "add", userId: viewer.id, role: "viewer" },
      owner.id,
    );
    const ref = { kind: "page", id: firstPage.id } as const;

    expect(await getDocumentAccess(pool, ref, owner.id)).toEqual({
      role: "owner",
      projectId: project.id,
      deleted: false,
    });
    expect(await getDocumentAccess(pool, ref, viewer.id)).toMatchObject({ role: "viewer" });
    expect(await getDocumentAccess(pool, ref, outsider.id)).toBeNull();
    expect(await getDocumentAccess(pool, { kind: "page", id: randomUUID() }, owner.id)).toBeNull();
  });

  it("flags soft-deleted components and lists all project documents", async () => {
    const owner = await newUser();
    const { project, firstPage } = await newProject(owner);
    const component = await createComponent(pool, project.id, "Icon", owner.id);
    const ref = { kind: "component", id: component.id } as const;

    expect(await getDocumentAccess(pool, ref, owner.id)).toMatchObject({ deleted: false });
    await deleteComponent(pool, project.id, component.id);
    expect(await getDocumentAccess(pool, ref, owner.id)).toMatchObject({ deleted: true });
    const presence = { kind: "project", id: project.id } as const;
    expect(await getDocumentAccess(pool, presence, owner.id)).toMatchObject({
      role: "owner",
      projectId: project.id,
    });
    expect(await getDocumentAccess(pool, presence, (await newUser()).id)).toBeNull();

    expect((await listProjectDocumentNames(pool, project.id)).sort()).toEqual(
      [
        formatDocumentName("component", component.id),
        formatDocumentName("page", firstPage.id),
        formatDocumentName("project", project.id),
      ].sort(),
    );
  });
});

describe("document store", () => {
  it("does not resurrect the document of a deleted page", async () => {
    const owner = await newUser();
    const { project } = await newProject(owner);
    const page = await createPage(pool, project.id, "Doomed", owner.id);
    const docs = createDocumentStore(pool);
    const name = formatDocumentName("page", page.id);

    await docs.store(name, new Uint8Array([1, 2]));
    expect(await docs.fetch(name)).toEqual(Buffer.from([1, 2]));

    await deletePage(pool, project.id, page.id);
    // A late, debounced store from a connection that was still open.
    await docs.store(name, new Uint8Array([3]));
    expect(await docs.fetch(name)).toBeNull();
  });
});

describe("project import", () => {
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  const file = () =>
    readProjectFile(
      buildProjectFile({
        name: "Q4",
        pages: [
          {
            name: "Схема",
            nodes: [
              { id: "f", type: "frame", x: 0, y: 0, width: 200, height: 100 },
              {
                id: "a",
                type: "rect",
                x: 8,
                y: 8,
                width: 32,
                height: 32,
                parent: "f",
                icons: ["i1", "lost"],
                iconLooks: { i1: { badge: "circle", scale: 60 } },
              },
            ],
          },
          { name: "Пусто", nodes: [] },
        ],
        assets: [{ id: "i1", name: "pg.svg", mime: "image/svg+xml", data: svg }],
        presets: [{ name: "broken", style: { fillColor: 42 } }],
        colors: ["#e6eefb"],
      }),
    );

  it("creates the whole project with the importer as owner", async () => {
    const owner = await newUser();
    const events: string[] = [];
    const result = await importProject(
      pool,
      owner.id,
      file(),
      "Q4 (импорт)",
      (e) => events.push(e.stage),
      () => false,
    );
    expect(result).toMatchObject({ pages: 2, frames: 1, icons: 1, iconsReplaced: 1 });
    expect(events).toEqual(["icons", "pages", "pages", "styles"]);
    expect(await getProjectRole(pool, result.projectId, owner.id)).toBe("owner");
    const pages = await listPages(pool, result.projectId);
    expect(pages.map((page) => page.name)).toEqual(["Схема", "Пусто"]);
    const [asset] = await listAssets(pool, result.projectId);
    const doc = await pool.query<{ data: Buffer }>("select data from documents where name = $1", [
      `page:${pages[0]?.id}`,
    ]);
    const nodes = stateNodes(doc.rows[0]?.data as Buffer);
    expect(nodes.find((node) => node.id === "a")?.icons).toEqual([asset?.id, "lost"]);
    expect(nodes.find((node) => node.id === "a")?.iconLooks).toEqual({
      [asset?.id ?? ""]: { badge: "circle", scale: 60 },
    });
    expect(await listPresets(pool, result.projectId)).toEqual([]);
    expect((await listColors(pool, result.projectId)).map((c) => c.color)).toEqual(["#e6eefb"]);
  });

  it("keeps the file's order of icons in the library", async () => {
    const owner = await newUser();
    const names = ["n.svg", "pg.svg", "af.svg", "ch.svg", "gl.svg", "gf.svg"];
    const result = await importProject(
      pool,
      owner.id,
      readProjectFile(
        buildProjectFile({
          name: "Icons",
          presets: [],
          colors: [],
          pages: [{ name: "Схема", nodes: [] }],
          assets: names.map((name, i) => ({
            id: `i${i}`,
            name,
            mime: "image/svg+xml",
            data: svg,
          })),
        }),
      ),
      "Icons",
      () => {},
      () => false,
    );
    expect((await listAssets(pool, result.projectId)).map((asset) => asset.name)).toEqual(names);
  });

  // A version 1 file (before page schemas): its pages are schema 0, stored
  // converted, with their thumbnails at the current version.
  it("converts the pages of a version 1 file", async () => {
    const owner = await newUser();
    const manifest = {
      format: "scribble",
      version: 1,
      exportedAt: "",
      project: { name: "Old" },
      pages: [{ name: "Схема", file: "pages/1.json" }],
      assets: [],
      presets: [],
      colors: [],
    };
    const frame = { id: "f", type: "frame", x: 0, y: 0, width: 200, height: 100, text: "Вход" };
    const legacy = zipSync({
      "manifest.json": strToU8(JSON.stringify(manifest)),
      "pages/1.json": strToU8(JSON.stringify({ nodes: [{ ...frame, frameType: "sequence" }] })),
    });
    const result = await importProject(
      pool,
      owner.id,
      readProjectFile(legacy),
      "Old",
      () => {},
      () => false,
    );
    expect(result).toMatchObject({ pages: 1, frames: 1 });
    const [page] = await listPages(pool, result.projectId);
    const doc = await pool.query<{ data: Buffer }>("select data from documents where name = $1", [
      `page:${page?.id}`,
    ]);
    const stored = new Y.Doc();
    Y.applyUpdate(stored, doc.rows[0]?.data as Buffer);
    expect(pageSchema(stored)).toBe(PAGE_SCHEMA);
    expect(stateNodes(doc.rows[0]?.data as Buffer)).toEqual([frame]);
    const preview = await pool.query<{ preview: PagePreview }>(
      "select preview from pages where id = $1",
      [page?.id],
    );
    expect(preview.rows[0]?.preview.version).toBe(PREVIEW_VERSION);
    expect(preview.rows[0]?.preview.frames?.[0]).not.toHaveProperty("type");
  });

  it("refuses a page whose document would be over the document limit", async () => {
    const owner = await newUser();
    await expect(
      importProject(
        pool,
        owner.id,
        file(),
        "Q4",
        () => {},
        () => false,
        { maxDocumentBytes: 100 },
      ),
    ).rejects.toMatchObject({ code: "unpacked_too_large" });
    const { rows } = await pool.query("select 1 from projects where created_by = $1", [owner.id]);
    expect(rows).toEqual([]);
  });

  it("counts against the projects the importer may own", async () => {
    const owner = await newUser();
    await createProject(pool, owner.id, "One");
    await expect(
      importProject(
        pool,
        owner.id,
        file(),
        "Q4",
        () => {},
        () => false,
        { maxOwned: 1 },
      ),
    ).rejects.toMatchObject({ code: "project_limit" });
    const { rows } = await pool.query("select name from projects where created_by = $1", [
      owner.id,
    ]);
    expect(rows).toEqual([{ name: "One" }]);
  });

  it("leaves nothing behind when cancelled", async () => {
    const owner = await newUser();
    let calls = 0;
    await expect(
      importProject(
        pool,
        owner.id,
        file(),
        "Q4",
        () => {},
        () => ++calls > 2,
      ),
    ).rejects.toBeInstanceOf(ImportCancelled);
    const { rows } = await pool.query("select 1 from projects where created_by = $1", [owner.id]);
    expect(rows).toEqual([]);
  });
});

describe("project export", () => {
  it("round trips masters, nested icons, cross-page references and new canvas entities", async () => {
    const owner = await newUser();
    const { project, firstPage } = await newProject(owner);
    const second = await createPage(pool, project.id, "Ссылки", owner.id);
    const component = await createComponent(pool, project.id, "Компонент", owner.id);
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"></svg>',
    );
    const asset = await createAsset(pool, project.id, "a.svg", "image/svg+xml", svg, owner.id);
    const block = randomUUID(),
      frame = randomUUID(),
      master = randomUUID();
    const docs = createDocumentStore(pool);
    await docs.store(
      `page:${firstPage.id}`,
      nodesState([
        { id: frame, type: "frame", x: 0, y: 0, width: 800, height: 600 },
        {
          id: block,
          type: "rect",
          text: "Source",
          x: 40,
          y: 60,
          width: 120,
          height: 80,
          parent: frame,
          icons: [asset.id],
        },
      ]),
    );
    const entities = [
      {
        id: "er",
        type: "datamodel",
        er: {
          tables: [
            {
              id: "table",
              table: {
                name: "users",
                columns: [{ id: "column", name: "id", type: "uuid", pk: true }],
              },
            },
          ],
          relations: [],
          notation: "uml",
          showTypes: true,
          keysOnly: false,
        },
      },
      {
        id: "container",
        type: "container",
        container: { layout: "treemap", showWeight: true, treemapWeight: "edges" },
      },
      {
        id: "bundle",
        type: "rect",
        bundle: { mode: "tree", edges: ["edge"], radius: 10 },
        parent: "container",
      },
    ];
    await docs.store(
      `page:${second.id}`,
      nodesState([
        {
          id: "seq",
          type: "sequence",
          sequence: {
            participants: [
              {
                id: "participant",
                name: "Source",
                ref: block,
                refPage: firstPage.id,
                icons: [asset.id],
              },
            ],
            items: [],
          },
        },
        {
          id: "copy",
          type: "rect",
          componentRef: component.id,
          text: "Cached component",
          icons: [asset.id],
          iconLooks: { [asset.id]: { scale: 80 } },
        },
        {
          id: "mind",
          type: "mindmap",
          mindmap: {
            root: {
              id: "root",
              text: "Link",
              children: [
                { id: "child", text: "Target", link: { page: firstPage.id, frame }, children: [] },
              ],
            },
          },
        },
        ...entities,
      ]),
    );
    await docs.store(
      `component:${component.id}`,
      nodesState([{ id: master, type: "rect", text: "Master", icons: [asset.id] }]),
    );
    await deleteComponent(pool, project.id, component.id);
    const plan = await planExport(pool, project.id, { icons: true, styles: true });
    if (!plan) throw new Error("missing export plan");
    expect(plan.components).toMatchObject([{ id: component.id, deleted: true }]);
    const archive = readProjectFile(
      joinChunks(
        await packProjectFile(
          plan,
          {
            page: (id, room, each) => readPageDocument(pool, id, room, each),
            component: (id, room, each) =>
              readPageDocument(pool, id, room, each, undefined, "component"),
            assets: (ids, room) => readAssets(pool, project.id, ids, room),
          },
          { limits: exportLimits(20) },
        ),
      ),
    );
    expect(archive.manifest.version).toBe(3);
    const imported = await importProject(
      pool,
      owner.id,
      archive,
      "Portable",
      () => {},
      () => false,
    );
    const pages = await listPages(pool, imported.projectId);
    const icons = await listAssets(pool, imported.projectId);
    const newPage = pages[0]?.id,
      newIcon = icons[0]?.id;
    const masters = await pool.query<{ id: string; deleted: boolean }>(
      "select id, deleted_at is not null as deleted from components where project_id = $1",
      [imported.projectId],
    );
    const newComponent = masters.rows[0]?.id;
    expect(newComponent).not.toBe(component.id);
    expect(masters.rows[0]?.deleted).toBe(true);
    const document = async (name: string) =>
      stateNodes(
        (await pool.query<{ data: Buffer }>("select data from documents where name = $1", [name]))
          .rows[0]?.data as Buffer,
      );
    const nodes = await document(`page:${pages[1]?.id}`);
    expect(nodes.find((n) => n.id === "seq")).toMatchObject({
      sequence: {
        participants: [{ id: "participant", ref: block, refPage: newPage, icons: [newIcon] }],
      },
    });
    expect(nodes.find((n) => n.id === "copy")).toMatchObject({
      componentRef: newComponent,
      icons: [newIcon],
      iconLooks: { [newIcon ?? ""]: { scale: 80 } },
    });
    expect(nodes.find((n) => n.id === "mind")).toMatchObject({
      mindmap: { root: { children: [{ link: { page: newPage, frame } }] } },
    });
    expect(await document(`component:${newComponent}`)).toEqual([
      { id: master, type: "rect", text: "Master", icons: [newIcon] },
    ]);
    // Its master is derived on import, as the collab store would.
    const stored = await pool.query<{ master: unknown }>(
      "select master from components where id = $1",
      [newComponent],
    );
    expect(stored.rows[0]?.master).toEqual({
      id: master,
      type: "rect",
      text: "Master",
      icons: [newIcon],
    });
    for (const entity of entities) expect(nodes.find((n) => n.id === entity.id)).toEqual(entity);
    expect(imported.iconsReplaced).toBe(0);
  });

  it("plans with the stored sizes, reads big documents in slices from one snapshot", async () => {
    const owner = await newUser();
    const { project, firstPage } = await newProject(owner);
    const empty = await createPage(pool, project.id, "Empty", owner.id);
    const docs = createDocumentStore(pool);
    const name = formatDocumentName("page", firstPage.id);
    const state = new Uint8Array(randomBytes(10_000));
    await docs.store(name, state);
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const asset = await createAsset(pool, project.id, "a.svg", "image/svg+xml", svg, owner.id);

    expect(await planExport(pool, project.id, { icons: true, styles: true })).toEqual({
      name: "Board",
      pages: [
        { id: firstPage.id, name: firstPage.name, bytes: 10_000 },
        { id: empty.id, name: "Empty", bytes: 0 },
      ],
      assets: [{ id: asset.id, name: "a.svg", mime: "image/svg+xml", bytes: svg.length }],
      presets: [],
      colors: [],
    });
    expect(
      await planExport(pool, project.id, { pageId: empty.id, icons: false, styles: false }),
    ).toMatchObject({ pages: [{ id: empty.id, bytes: 0 }], assets: [] });
    expect(
      await planExport(pool, project.id, { pageId: randomUUID(), icons: true, styles: true }),
    ).toBeNull();

    // 4 KB at a time; the page is stored again once the first slice is read.
    const slices: Uint8Array[] = [];
    const room = 1024 * 1024;
    expect(
      await readPageDocument(
        pool,
        firstPage.id,
        room,
        async (slice, size) => {
          expect(size).toBe(10_000);
          slices.push(slice.slice());
          if (slices.length === 1) await docs.store(name, new Uint8Array(20_000).fill(7));
        },
        4096,
      ),
    ).toBe(10_000);
    expect(slices.map((slice) => slice.length)).toEqual([4096, 4096, 1808]);
    expect(Buffer.concat(slices).equals(state)).toBe(true);
    // Small enough: whole, at once.
    const whole: Uint8Array[] = [];
    await readPageDocument(pool, firstPage.id, room, async (slice) => {
      whole.push(slice);
    });
    expect(whole.map((slice) => slice.length)).toEqual([20_000]);
    // No document: nothing.
    const none = vi.fn();
    expect(await readPageDocument(pool, empty.id, room, none)).toBe(0);
    expect(none).not.toHaveBeenCalled();

    const read = await readAssets(pool, project.id, [asset.id, randomUUID()], room);
    expect(read.bytes).toBe(svg.length);
    expect([...read.files.keys()]).toEqual([asset.id]);
    expect(Buffer.from(read.files.get(asset.id) as Uint8Array).equals(svg)).toBe(true);
    // Another project's icons are not read.
    const other = (await newProject(owner)).project;
    expect(await readAssets(pool, other.id, [asset.id], room)).toEqual({
      bytes: 0,
      files: new Map(),
    });
  });

  it("reads a page or a batch of icons only when it fits the room left, by its size where it is read from", async () => {
    const owner = await newUser();
    const { project, firstPage } = await newProject(owner);
    const docs = createDocumentStore(pool);
    const name = formatDocumentName("page", firstPage.id);
    await docs.store(name, new Uint8Array(randomBytes(10_000)));
    const none = vi.fn();
    // Past the room, whole or in slices: its size, nothing of it read.
    expect(await readPageDocument(pool, firstPage.id, 9_999, none)).toBe(10_000);
    expect(await readPageDocument(pool, firstPage.id, 9_999, none, 4096)).toBe(10_000);
    // Saved again, bigger, after its size was first looked at and before
    // its slices are read: refused by its size in the snapshot the slices
    // would have come from.
    const saving = new Proxy(pool, {
      get(target, key) {
        if (key === "connect") {
          return async () => {
            await docs.store(name, new Uint8Array(20_000).fill(7));
            return target.connect();
          };
        }
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    expect(await readPageDocument(saving, firstPage.id, 15_000, none, 4096)).toBe(20_000);
    expect(none).not.toHaveBeenCalled();
    // Within it: read.
    const slices: Uint8Array[] = [];
    expect(
      await readPageDocument(
        pool,
        firstPage.id,
        20_000,
        async (slice) => {
          slices.push(slice);
        },
        4096,
      ),
    ).toBe(20_000);
    expect(slices.reduce((sum, slice) => sum + slice.length, 0)).toBe(20_000);

    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const a = await createAsset(pool, project.id, "a.svg", "image/svg+xml", svg, owner.id);
    const b = await createAsset(pool, project.id, "b.svg", "image/svg+xml", svg, owner.id);
    // Together past the room: their size, none of them read.
    expect(await readAssets(pool, project.id, [a.id, b.id], 2 * svg.length - 1)).toEqual({
      bytes: 2 * svg.length,
      files: new Map(),
    });
    expect((await readAssets(pool, project.id, [a.id, b.id], 2 * svg.length)).files.size).toBe(2);
  });
});

describe("project colours", () => {
  it("saves each colour once, lists and deletes them per project", async () => {
    const owner = await newUser();
    const { project } = await newProject(owner);
    const other = (await newProject(owner)).project;

    const first = await createColor(pool, project.id, "#E6EEFB", owner.id);
    expect(first.color).toBe("#e6eefb");
    expect((await createColor(pool, project.id, "#e6eefb", owner.id)).id).toBe(first.id);
    await createColor(pool, project.id, "#1e3a6e80", owner.id);
    expect((await listColors(pool, project.id)).map((c) => c.color)).toEqual([
      "#e6eefb",
      "#1e3a6e80",
    ]);
    expect(await listColors(pool, other.id)).toEqual([]);

    expect(await deleteColor(pool, other.id, first.id)).toBe(false);
    expect(await deleteColor(pool, project.id, first.id)).toBe(true);
    expect(await listColors(pool, project.id)).toHaveLength(1);
  });
});

describe("style presets", () => {
  const style = {
    strokeColor: "ink",
    strokeWidth: 2,
    strokeStyle: "solid",
    fillColor: "#dae8fc",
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

  it("creates, lists and deletes presets per project", async () => {
    const owner = await newUser();
    const { project } = await newProject(owner);
    const { project: other } = await newProject(owner);
    const preset = await createPreset(pool, project.id, "Service", style, owner.id);
    expect(preset).toMatchObject({ name: "Service", style });
    expect((await listPresets(pool, project.id)).map((p) => p.id)).toEqual([preset.id]);
    expect(await listPresets(pool, other.id)).toEqual([]);
    expect(await deletePreset(pool, other.id, preset.id)).toBe(false);
    expect(await deletePreset(pool, project.id, preset.id)).toBe(true);
    expect(await listPresets(pool, project.id)).toEqual([]);
  });

  it("caps the number of presets per project", async () => {
    const owner = await newUser();
    const { project } = await newProject(owner);
    await pool.query(
      `insert into style_presets (project_id, name, style, created_by)
       select $1, 'p' || n, '{}'::jsonb, $2 from generate_series(1, $3) n`,
      [project.id, owner.id, MAX_PRESETS],
    );
    await expectStoreError(
      createPreset(pool, project.id, "one more", style, owner.id),
      "preset_limit",
    );
  });
});

describe("image library (assets)", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

  it("stores files per project and serves their bytes", async () => {
    const owner = await newUser();
    const { project } = await newProject(owner);
    const { project: other } = await newProject(owner);
    const asset = await createAsset(pool, project.id, "db.png", "image/png", png, owner.id);
    expect(asset).toMatchObject({ name: "db.png", mime: "image/png", size: png.length });
    expect((await listAssets(pool, project.id)).map((a) => a.id)).toEqual([asset.id]);
    expect(await listAssets(pool, other.id)).toEqual([]);
    const file = await getAssetFile(pool, project.id, asset.id);
    expect(file?.mime).toBe("image/png");
    expect(new Uint8Array(file?.data ?? [])).toEqual(png);
    expect(await getAssetFile(pool, other.id, asset.id)).toBeNull();
    expect(await deleteAsset(pool, other.id, asset.id)).toBe(false);
    expect(await deleteAsset(pool, project.id, asset.id)).toBe(true);
    expect(await listAssets(pool, project.id)).toEqual([]);
  });

  it("never lets uploads at once go past the cap", async () => {
    const owner = await newUser();
    const { project } = await newProject(owner);
    await pool.query(
      `insert into assets (project_id, name, mime, data, size, created_by)
       select $1, 'i' || n || '.png', 'image/png', $2, $3, $4 from generate_series(1, $5) n`,
      [project.id, Buffer.from(png), png.length, owner.id, MAX_ASSETS - 2],
    );
    // Ten uploads at once for the last two places.
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        createAsset(pool, project.id, `late${i}.png`, "image/png", png, owner.id),
      ),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    for (const result of results) {
      if (result.status === "rejected") {
        expect(result.reason).toMatchObject({ code: "asset_limit" });
      }
    }
    expect(await listAssets(pool, project.id)).toHaveLength(MAX_ASSETS);
    // A project that does not exist is not found.
    await expectStoreError(
      createAsset(pool, randomUUID(), "x.png", "image/png", png, owner.id),
      "not_found",
    );
  });
});

describe("agent conversations", () => {
  it("are the project's: listed with author, page and outcome, filtered, deleted by the author", async () => {
    const owner = await newUser("agent");
    const other = await newUser("agent-other");
    const { project } = await newProject(owner);
    await changeMember(
      pool,
      project.id,
      { type: "add", userId: other.id, role: "editor" },
      owner.id,
    );
    const [page] = await listPages(pool, project.id);
    const pageId = (page as { id: string }).id;
    const second = await createPage(pool, project.id, "Milestones", owner.id);
    const id = randomUUID();
    const base = { id, projectId: project.id, pageId, userId: owner.id, revision: 0 };
    const first = {
      title: "PROD как DEV",
      messages: [{ id: "m1", role: "user", text: "Сделай PROD как DEV" }],
      outcome: "edits" as const,
      edits: 6,
    };
    expect(await saveConversation(pool, base, () => first)).toEqual({
      status: "saved",
      revision: 1,
    });
    // Another member continues it; the author stays.
    expect(
      await saveConversation(pool, { ...base, userId: other.id, revision: 1 }, (stored) => ({
        ...first,
        messages: [...(stored?.messages ?? []), { id: "m2" }],
        outcome: "rolledback",
      })),
    ).toEqual({ status: "saved", revision: 2 });
    await saveConversation(
      pool,
      { ...base, id: randomUUID(), pageId: second.id, userId: other.id },
      () => ({
        title: "Схема из docker-compose",
        messages: [{ id: "m1", role: "user", text: "Нарисуй compose" }],
        outcome: "answer",
        edits: 0,
      }),
    );
    const list = await listConversations(pool, project.id);
    expect(list.map((item) => item.title)).toEqual(["Схема из docker-compose", "PROD как DEV"]);
    expect(list[1]).toMatchObject({
      author: { id: owner.id, name: owner.name },
      pageId,
      pageName: (page as { name: string }).name,
      messages: 2,
      outcome: "rolledback",
      edits: 6,
    });
    expect((await listConversations(pool, project.id, { userId: owner.id })).length).toBe(1);
    expect((await listConversations(pool, project.id, { pageId: second.id })).length).toBe(1);
    expect((await listConversations(pool, project.id, { query: "PROD как" })).length).toBe(1);
    expect((await listConversations(pool, project.id, { query: "50%_" })).length).toBe(0);
    expect(await getConversation(pool, project.id, id)).toMatchObject({
      content: [{ id: "m1" }, { id: "m2" }],
      revision: 2,
    });

    // Not in another project.
    const { project: foreign } = await newProject(owner);
    expect(await getConversation(pool, foreign.id, id)).toBeNull();
    expect(
      await saveConversation(pool, { ...base, projectId: foreign.id, revision: 2 }, () => first),
    ).toEqual({ status: "missing" });

    expect(await deleteConversation(pool, project.id, other.id, id)).toBe(false);
    expect(await deleteConversation(pool, project.id, owner.id, id)).toBe(true);

    await deletePage(pool, project.id, second.id);
    expect(await listConversations(pool, project.id)).toEqual([]);
  });

  it("are saved on the revision they were read at, one save at a time", async () => {
    const owner = await newUser("agent-rev");
    const { project } = await newProject(owner);
    const [page] = await listPages(pool, project.id);
    const input = {
      id: randomUUID(),
      projectId: project.id,
      pageId: (page as { id: string }).id,
      userId: owner.id,
      revision: 0,
    };
    const said = (text: string) => () => ({
      title: text,
      messages: [{ id: text, role: "user", text }],
      outcome: "answer" as const,
      edits: 0,
    });
    expect(await saveConversation(pool, input, said("a"))).toEqual({
      status: "saved",
      revision: 1,
    });
    // A new one with the same id, or a save on an older revision, conflicts
    // and changes nothing.
    const untouched = vi.fn(said("b"));
    expect(await saveConversation(pool, input, untouched)).toEqual({
      status: "conflict",
      revision: 1,
    });
    expect(await saveConversation(pool, { ...input, revision: 7 }, untouched)).toEqual({
      status: "conflict",
      revision: 1,
    });
    expect(untouched).not.toHaveBeenCalled();
    // Two saves on the same revision at once: the second waits for the first
    // (row lock), then conflicts.
    const results = await Promise.all([
      saveConversation(pool, { ...input, revision: 1 }, said("c")),
      saveConversation(pool, { ...input, revision: 1 }, said("d")),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(["conflict", "saved"]);
    expect((await getConversation(pool, project.id, input.id))?.revision).toBe(2);
    // So do two creations at once.
    const fresh = { ...input, id: randomUUID() };
    const created = await Promise.all([
      saveConversation(pool, fresh, said("e")),
      saveConversation(pool, fresh, said("f")),
    ]);
    expect(created).toContainEqual({ status: "saved", revision: 1 });
    expect(created).toContainEqual({ status: "conflict", revision: 1 });
    // A change that throws stores nothing.
    await expect(
      saveConversation(pool, { ...input, revision: 2 }, () => {
        throw new Error("too big");
      }),
    ).rejects.toThrow("too big");
    expect((await getConversation(pool, project.id, input.id))?.revision).toBe(2);
  });
});
