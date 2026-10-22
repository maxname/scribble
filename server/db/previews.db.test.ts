import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type PagePreview, PREVIEW_VERSION } from "../../shared/preview.ts";
import { formatDocumentName } from "../documents.ts";
import { nodesState } from "../page-doc.ts";
import { createDocumentStore } from "../storage.ts";
import { createPage } from "./pages.ts";
import { backfillPreviews } from "./previews.ts";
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

const FRAME = { id: "f", type: "frame", x: 0, y: 0, width: 400, height: 300, text: "Вход" };

async function preview(pageId: string): Promise<PagePreview | null> {
  const { rows } = await pool.query<{ preview: PagePreview | null }>(
    "select preview from pages where id = $1",
    [pageId],
  );
  return rows[0]?.preview ?? null;
}

describe("backfillPreviews", () => {
  it("computes missing and older thumbnails again, from the pages read converted", async () => {
    const user = { id: "sub-previews", name: "dev", email: "previews@scribble.test" };
    await upsertUser(pool, user);
    const { project, firstPage } = await createProject(pool, user.id, "Board");
    const docs = createDocumentStore(pool);
    // Stored before thumbnails had versions: a typed frame, its thumbnail
    // computed then (it said the type).
    const old = firstPage;
    await docs.store(
      formatDocumentName("page", old.id),
      nodesState([{ ...FRAME, frameType: "sequence" }], 0),
    );
    await pool.query("update pages set preview = $2::jsonb where id = $1", [
      old.id,
      JSON.stringify({
        aspect: 1,
        shapes: [],
        frames: [{ id: "f", name: "Вход", type: "sequence" }],
      }),
    ]);
    // Stored without a thumbnail at all.
    const bare = await createPage(pool, project.id, "Bare", user.id);
    await docs.store(formatDocumentName("page", bare.id), nodesState([FRAME]));
    await pool.query("update pages set preview = null where id = $1", [bare.id]);
    // Up to date: left as it is.
    const fresh = await createPage(pool, project.id, "Fresh", user.id);
    await docs.store(formatDocumentName("page", fresh.id), nodesState([FRAME]));
    const current = { aspect: 2, shapes: [], frames: [], version: PREVIEW_VERSION };
    await pool.query("update pages set preview = $2::jsonb where id = $1", [
      fresh.id,
      JSON.stringify(current),
    ]);
    // Never stored: nothing to compute it from.
    const empty = await createPage(pool, project.id, "Empty", user.id);

    // A batch of one: every page is still visited once.
    expect(await backfillPreviews(pool, 1)).toBe(2);
    for (const id of [old.id, bare.id]) {
      const computed = await preview(id);
      expect(computed?.version).toBe(PREVIEW_VERSION);
      expect(computed?.frames?.map((frame) => frame.name)).toEqual(["Вход"]);
      expect(computed?.frames?.[0]).not.toHaveProperty("type");
    }
    expect(await preview(fresh.id)).toEqual(current);
    expect(await preview(empty.id)).toBeNull();
    // Done: nothing more to do.
    expect(await backfillPreviews(pool)).toBe(0);
  });

  it("gives an undecodable document an empty thumbnail, once", async () => {
    const user = { id: "sub-broken", name: "dev", email: "broken@scribble.test" };
    await upsertUser(pool, user);
    const { firstPage } = await createProject(pool, user.id, "Broken");
    await createDocumentStore(pool).store(
      formatDocumentName("page", firstPage.id),
      new Uint8Array([255, 255, 255]),
    );
    expect(await backfillPreviews(pool)).toBe(1);
    expect(await preview(firstPage.id)).toEqual({
      aspect: 1,
      shapes: [],
      frames: [],
      version: PREVIEW_VERSION,
    });
    expect(await backfillPreviews(pool)).toBe(0);
  });
});
