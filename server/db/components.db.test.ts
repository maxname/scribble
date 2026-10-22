import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nodesState } from "../page-doc.ts";
import { createDocumentStore } from "../storage.ts";
import { backfillMasters, createComponent, deleteComponent, listComponents } from "./components.ts";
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

const BLOCK = { id: "m", type: "shape", kind: "database", x: 0, y: 0, width: 96, height: 80 };

describe("component masters", () => {
  it("are saved with the component's document and listed with it", async () => {
    const user = { id: "sub-masters", name: "dev", email: "masters@scribble.test" };
    await upsertUser(pool, user);
    const { project } = await createProject(pool, user.id, "Board");
    const component = await createComponent(pool, project.id, "Postgres", user.id);
    expect(component.master).toBeNull();
    const docs = createDocumentStore(pool);
    const master = { ...BLOCK, text: "Postgres" };
    await docs.store(`component:${component.id}`, nodesState([master]), undefined, { master });
    expect((await listComponents(pool, project.id))[0]?.master).toEqual(master);
    // Emptied: computed, no block (JSON null), not computed again.
    await docs.store(`component:${component.id}`, nodesState([]), undefined, { master: null });
    expect((await listComponents(pool, project.id))[0]?.master).toBeNull();
    expect(await backfillMasters(pool)).toBe(0);
    // A deleted component's document still saves (instances keep their copies).
    await deleteComponent(pool, project.id, component.id);
    expect(await listComponents(pool, project.id)).toEqual([]);
  });

  it("are backfilled from stored documents, once", async () => {
    const user = { id: "sub-backfill", name: "dev", email: "backfill@scribble.test" };
    await upsertUser(pool, user);
    const { project } = await createProject(pool, user.id, "Board");
    const docs = createDocumentStore(pool);
    const stored = await createComponent(pool, project.id, "Kafka", user.id);
    // Stored before masters were kept: the first block (the frame skipped).
    await docs.store(
      `component:${stored.id}`,
      nodesState([
        { id: "f", type: "frame", x: 0, y: 0, width: 400, height: 300, text: "Лист" },
        { ...BLOCK, kind: "queue", text: "Kafka" },
      ]),
    );
    const empty = await createComponent(pool, project.id, "Empty", user.id);
    await docs.store(`component:${empty.id}`, nodesState([]));
    // Never stored: nothing to compute from.
    const bare = await createComponent(pool, project.id, "Bare", user.id);

    expect(await backfillMasters(pool, 1)).toBe(2);
    const listed = new Map((await listComponents(pool, project.id)).map((c) => [c.id, c.master]));
    expect(listed.get(stored.id)).toMatchObject({ id: "m", kind: "queue", text: "Kafka" });
    expect(listed.get(empty.id)).toBeNull();
    expect(listed.get(bare.id)).toBeNull();
    // Both are computed now (the empty one as JSON null): nothing to do.
    expect(await backfillMasters(pool)).toBe(0);
  });
});
