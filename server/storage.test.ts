import { describe, expect, it, vi } from "vitest";
import { createDocumentStore } from "./storage.ts";

function fakePool(rows: unknown[] = []) {
  const query = vi.fn(async (..._args: unknown[]) => ({ rows }));
  return { pool: { query } as never, query };
}

describe("createDocumentStore", () => {
  it("returns the stored state for a known document", async () => {
    const data = Buffer.from([1, 2, 3]);
    const { pool, query } = fakePool([{ data }]);
    await expect(createDocumentStore(pool).fetch("room-1")).resolves.toBe(data);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("where name = $1"), ["room-1"]);
  });

  it("returns null for an unknown document", async () => {
    const { pool } = fakePool([]);
    await expect(createDocumentStore(pool).fetch("missing")).resolves.toBeNull();
  });

  const ID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
  const state = new Uint8Array([9, 8, 7]);

  it("upserts a page document only while its page exists", async () => {
    const { pool, query } = fakePool();
    await createDocumentStore(pool).store(`page:${ID}`, state);
    const [sql, params] = query.mock.calls[0] ?? [];
    expect(sql).toMatch(/where exists \(select 1 from pages where id = \$3\)/);
    expect(sql).toMatch(/on conflict \(name\) do update/);
    expect(params).toEqual([`page:${ID}`, state, ID]);
  });

  it("saves a page's thumbnail and block index with it, and a component's neither", async () => {
    const { pool, query } = fakePool();
    const blocks = { version: 9, blocks: [] };
    await createDocumentStore(pool).store(`page:${ID}`, state, null, { blocks });
    expect(query.mock.calls.slice(1).map(([sql, params]) => [String(sql), params])).toEqual([
      [expect.stringMatching(/update pages set preview/), [ID, "null"]],
      [expect.stringMatching(/update pages set blocks/), [ID, JSON.stringify(blocks)]],
    ]);
    query.mockClear();
    await createDocumentStore(pool).store(`component:${ID}`, state, undefined, undefined);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("checks the components table for component documents", async () => {
    const { pool, query } = fakePool();
    await createDocumentStore(pool).store(`component:${ID}`, state);
    expect(String(query.mock.calls[0]?.[0])).toMatch(/from components where id = \$3/);
  });

  it("never persists documents with unknown names", async () => {
    const { pool, query } = fakePool();
    await createDocumentStore(pool).store("shared-note", state);
    await createDocumentStore(pool).store("page:not-a-uuid", state);
    expect(query).not.toHaveBeenCalled();
  });

  it("neither stores nor loads the project presence document", async () => {
    const { pool, query } = fakePool();
    const store = createDocumentStore(pool);
    await store.store(`project:${ID}`, state);
    expect(await store.fetch(`project:${ID}`)).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });
});
