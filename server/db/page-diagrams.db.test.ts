import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PAGE_DIAGRAMS_VERSION, type StoredPageDiagrams } from "../../shared/page-diagrams.ts";
import { pageDoc } from "../../shared/page-doc.ts";
import { PAGE_SCHEMA } from "../../shared/page-schema.ts";
import { formatDocumentName } from "../documents.ts";
import { buildProjectFile } from "../export.ts";
import { readProjectFile } from "../import.ts";
import { nodesState } from "../page-doc.ts";
import { documentDiagrams } from "../preview.ts";
import { createDocumentStore } from "../storage.ts";
import { importProject } from "./import.ts";
import { backfillPageDiagrams, getProjectTemplate, listProjectTemplates } from "./page-diagrams.ts";
import { createPage, listPages } from "./pages.ts";
import { createProject } from "./projects.ts";
import { createTestDatabase, type TestDatabase } from "./testing.ts";
import { upsertUser } from "./users.ts";

let db: TestDatabase;
let pool: pg.Pool;

beforeAll(async () => {
  db = await createTestDatabase();
  pool = db.pool;
}, 30_000);

afterAll(async () => {
  await db?.drop();
});

const SHEET = { id: "sheet", type: "frame", x: 0, y: 0, width: 1200, height: 800, text: "PROD" };
const SEQ = {
  id: "seq",
  type: "sequence",
  x: 32,
  y: 32,
  width: 600,
  height: 300,
  text: "Оплата заказа",
  parent: "sheet",
  sequence: { participants: [{ id: "a", name: "A", kind: "service", tone: "blue" }], items: [] },
};
const MAP = {
  id: "map",
  type: "mindmap",
  x: 0,
  y: 0,
  width: 400,
  height: 200,
  text: "Карта мыслей",
  mindmap: { root: { id: "r", text: "Карта работ", children: [] } },
};

async function stored(pageId: string): Promise<StoredPageDiagrams | null> {
  const { rows } = await pool.query<{ diagrams: StoredPageDiagrams | null }>(
    "select diagrams from pages where id = $1",
    [pageId],
  );
  return rows[0]?.diagrams ?? null;
}

let users = 0;
async function newUser() {
  const user = { id: `sub-diagrams-${++users}`, name: "dev", email: `diag${users}@scribble.test` };
  await upsertUser(pool, user);
  return user;
}

describe("page diagram index (project templates)", () => {
  it("is stored with a page document, listed in page order and read one by one", async () => {
    const user = await newUser();
    const { project, firstPage } = await createProject(pool, user.id, "Templates");
    const second = await createPage(pool, project.id, "Карты", user.id);
    const docs = createDocumentStore(pool);
    for (const [page, nodes] of [
      [firstPage.id, [SHEET, SEQ]],
      [second.id, [MAP]],
    ] as const) {
      const doc = pageDoc([...nodes]);
      await docs.store(formatDocumentName("page", page), nodesState([...nodes]), undefined, {
        diagrams: documentDiagrams(doc),
      });
      doc.destroy();
    }
    expect(await stored(firstPage.id)).toMatchObject({ version: PAGE_DIAGRAMS_VERSION });
    expect(await listProjectTemplates(pool, project.id)).toEqual([
      {
        id: "seq",
        kind: "sequence",
        name: "Оплата заказа",
        count: 1,
        frame: "PROD",
        page: firstPage.id,
        pageName: firstPage.name,
      },
      {
        id: "map",
        kind: "mindmap",
        name: "Карта работ",
        count: 1,
        frame: null,
        page: second.id,
        pageName: "Карты",
      },
    ]);
    expect(await getProjectTemplate(pool, project.id, firstPage.id, "seq")).toMatchObject({
      id: "seq",
      type: "sequence",
      sequence: SEQ.sequence,
    });
    expect(await getProjectTemplate(pool, project.id, firstPage.id, "map")).toBeNull();
    // Another project sees neither the list nor the node.
    const other = await createProject(pool, user.id, "Other");
    expect(await listProjectTemplates(pool, other.project.id)).toEqual([]);
    expect(await getProjectTemplate(pool, other.project.id, firstPage.id, "seq")).toBeNull();
  });

  it("is computed at startup for pages stored without one or with an older one", async () => {
    const user = await newUser();
    const { project, firstPage } = await createProject(pool, user.id, "Backfill");
    const docs = createDocumentStore(pool);
    await docs.store(formatDocumentName("page", firstPage.id), nodesState([SHEET, SEQ]));
    const old = await createPage(pool, project.id, "Old", user.id);
    await docs.store(formatDocumentName("page", old.id), nodesState([MAP], 0));
    await pool.query("update pages set diagrams = $2::jsonb where id = $1", [
      old.id,
      JSON.stringify({ version: 0, diagrams: [] }),
    ]);
    const fresh = await createPage(pool, project.id, "Fresh", user.id);
    await docs.store(formatDocumentName("page", fresh.id), nodesState([MAP]));
    const current = { version: PAGE_DIAGRAMS_VERSION, diagrams: [] };
    await pool.query("update pages set diagrams = $2::jsonb where id = $1", [
      fresh.id,
      JSON.stringify(current),
    ]);
    const broken = await createPage(pool, project.id, "Broken", user.id);
    await docs.store(formatDocumentName("page", broken.id), new Uint8Array([255, 255]));
    const never = await createPage(pool, project.id, "Never", user.id);

    expect(await backfillPageDiagrams(pool, 1)).toBeGreaterThanOrEqual(3);
    expect((await stored(firstPage.id))?.diagrams.map((d) => d.id)).toEqual(["seq"]);
    expect((await stored(old.id))?.diagrams.map((d) => d.id)).toEqual(["map"]);
    expect(await stored(fresh.id)).toEqual(current);
    expect(await stored(broken.id)).toEqual({ version: PAGE_DIAGRAMS_VERSION, diagrams: [] });
    expect(await stored(never.id)).toBeNull();
    expect(await backfillPageDiagrams(pool)).toBe(0);
  });

  it("is written by an import", async () => {
    const user = await newUser();
    const file = readProjectFile(
      buildProjectFile({
        name: "Порт",
        pages: [{ id: "old-1", name: "Схема", nodes: [SHEET, SEQ], schema: PAGE_SCHEMA }],
        assets: [],
        presets: [],
        colors: [],
      }),
    );
    const result = await importProject(
      pool,
      user.id,
      file,
      "Порт",
      () => {},
      () => false,
    );
    const pages = await listPages(pool, result.projectId);
    expect(await listProjectTemplates(pool, result.projectId)).toEqual([
      expect.objectContaining({ id: "seq", name: "Оплата заказа", page: pages[0]?.id }),
    ]);
  });
});
