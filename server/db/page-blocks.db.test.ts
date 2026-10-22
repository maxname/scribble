import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PAGE_BLOCKS_VERSION, type StoredPageBlocks } from "../../shared/page-blocks.ts";
import { pageDoc } from "../../shared/page-doc.ts";
import { PAGE_SCHEMA } from "../../shared/page-schema.ts";
import { formatDocumentName } from "../documents.ts";
import { buildProjectFile } from "../export.ts";
import { readProjectFile } from "../import.ts";
import { nodesState, stateNodes } from "../page-doc.ts";
import { documentBlocks } from "../preview.ts";
import { createDocumentStore } from "../storage.ts";
import { importProject } from "./import.ts";
import { backfillPageBlocks, listProjectBlocks } from "./page-blocks.ts";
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

const SHEET = { id: "sheet", type: "frame", x: 0, y: 0, width: 400, height: 300, text: "PROD" };
const DB = {
  id: "db",
  type: "shape",
  kind: "database",
  x: 32,
  y: 32,
  width: 96,
  height: 80,
  text: "Postgres",
  parent: "sheet",
};

async function stored(pageId: string): Promise<StoredPageBlocks | null> {
  const { rows } = await pool.query<{ blocks: StoredPageBlocks | null }>(
    "select blocks from pages where id = $1",
    [pageId],
  );
  return rows[0]?.blocks ?? null;
}

let users = 0;
async function newUser() {
  const user = { id: `sub-blocks-${++users}`, name: "dev", email: `blocks${users}@scribble.test` };
  await upsertUser(pool, user);
  return user;
}

describe("page block index", () => {
  it("is stored with a page document and listed for the project in page order", async () => {
    const user = await newUser();
    const { project, firstPage } = await createProject(pool, user.id, "Index");
    const second = await createPage(pool, project.id, "Сценарии", user.id);
    const doc = pageDoc([SHEET, DB]);
    await createDocumentStore(pool).store(
      formatDocumentName("page", firstPage.id),
      nodesState([SHEET, DB]),
      undefined,
      { blocks: documentBlocks(doc) },
    );
    doc.destroy();
    expect(await stored(firstPage.id)).toEqual({
      version: PAGE_BLOCKS_VERSION,
      blocks: [{ id: "db", name: "Postgres", form: "database", frame: "PROD" }],
    });
    expect(await listProjectBlocks(pool, project.id)).toEqual([
      {
        id: firstPage.id,
        name: firstPage.name,
        blocks: [{ id: "db", name: "Postgres", form: "database", frame: "PROD" }],
      },
      { id: second.id, name: "Сценарии", blocks: [] },
    ]);
    // Another project's pages are not listed.
    const other = await createProject(pool, user.id, "Other");
    expect((await listProjectBlocks(pool, other.project.id)).map((page) => page.id)).toEqual([
      other.firstPage.id,
    ]);
  });

  it("is computed at startup for pages stored without one or with an older one", async () => {
    const user = await newUser();
    const { project, firstPage } = await createProject(pool, user.id, "Backfill");
    const docs = createDocumentStore(pool);
    await docs.store(formatDocumentName("page", firstPage.id), nodesState([SHEET, DB]));
    const old = await createPage(pool, project.id, "Old", user.id);
    // Saved at schema 0: read converted.
    await docs.store(formatDocumentName("page", old.id), nodesState([DB], 0));
    await pool.query("update pages set blocks = $2::jsonb where id = $1", [
      old.id,
      JSON.stringify({ version: 0, blocks: [] }),
    ]);
    const fresh = await createPage(pool, project.id, "Fresh", user.id);
    await docs.store(formatDocumentName("page", fresh.id), nodesState([DB]));
    const current = { version: PAGE_BLOCKS_VERSION, blocks: [] };
    await pool.query("update pages set blocks = $2::jsonb where id = $1", [
      fresh.id,
      JSON.stringify(current),
    ]);
    const broken = await createPage(pool, project.id, "Broken", user.id);
    await docs.store(formatDocumentName("page", broken.id), new Uint8Array([255, 255]));
    const never = await createPage(pool, project.id, "Never", user.id);

    expect(await backfillPageBlocks(pool, 1)).toBeGreaterThanOrEqual(3);
    expect((await stored(firstPage.id))?.blocks.map((block) => block.id)).toEqual(["db"]);
    expect(await stored(old.id)).toMatchObject({ version: PAGE_BLOCKS_VERSION });
    expect((await stored(old.id))?.blocks).toHaveLength(1);
    expect(await stored(fresh.id)).toEqual(current);
    expect(await stored(broken.id)).toEqual({ version: PAGE_BLOCKS_VERSION, blocks: [] });
    expect(await stored(never.id)).toBeNull();
    expect(await backfillPageBlocks(pool)).toBe(0);
  });

  it("is written by an import, whose cross-page participants follow their pages", async () => {
    const user = await newUser();
    const participant = { id: "p", name: "Postgres", kind: "database", tone: "green" };
    const file = readProjectFile(
      buildProjectFile({
        name: "Порт",
        pages: [
          { id: "old-1", name: "Схема", nodes: [SHEET, DB], schema: PAGE_SCHEMA },
          {
            id: "old-2",
            name: "Сценарий",
            schema: PAGE_SCHEMA,
            nodes: [
              {
                id: "seq",
                type: "sequence",
                x: 0,
                y: 0,
                width: 600,
                height: 300,
                sequence: {
                  participants: [{ ...participant, ref: "db", refPage: "old-1" }],
                  items: [],
                },
              },
            ],
          },
        ],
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
    const index = await listProjectBlocks(pool, result.projectId);
    expect(index[0]).toEqual({
      id: pages[0]?.id,
      name: "Схема",
      blocks: [{ id: "db", name: "Postgres", form: "database", frame: "PROD" }],
    });
    const { rows } = await pool.query<{ data: Buffer }>(
      "select data from documents where name = $1",
      [`page:${pages[1]?.id}`],
    );
    const seq = stateNodes(rows[0]?.data as Buffer).find((node) => node.id === "seq");
    expect(seq).toMatchObject({
      sequence: { participants: [{ ...participant, ref: "db", refPage: pages[0]?.id }] },
    });
  });
});
