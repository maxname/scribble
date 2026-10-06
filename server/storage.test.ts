import { describe, expect, it, vi } from "vitest";
import { createDocumentStore } from "./storage.ts";

function fakePool(rows: unknown[] = []) {
  const query = vi.fn(async (..._args: unknown[]) => ({ rows }));
  return { pool: { query } as never, query };
}

describe("createDocumentStore", () => {
  it("creates the documents table idempotently", async () => {
    const { pool, query } = fakePool();
    await createDocumentStore(pool).init();
    expect(String(query.mock.calls[0]?.[0])).toMatch(/create table if not exists documents/);
  });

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

  it("upserts the state by document name", async () => {
    const { pool, query } = fakePool();
    const state = new Uint8Array([9, 8, 7]);
    await createDocumentStore(pool).store("room-1", state);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("on conflict (name) do update"), [
      "room-1",
      state,
    ]);
  });
});
