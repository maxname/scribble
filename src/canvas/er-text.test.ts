import { describe, expect, it } from "vitest";
import { parseDdl } from "../diagram/ddl";
import { type ErSettings, erFromModel, MAX_ER_TABLES, parseEr } from "./er-diagram";
import { parseErDdl, toErDdl } from "./er-text";

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("missing ER fixture value");
  return value;
}

function fixture(): ErSettings {
  let n = 0;
  const settings = erFromModel(
    parseDdl(
      "CREATE TABLE users (id bigint PRIMARY KEY, name text); CREATE TABLE profiles (id bigint PRIMARY KEY, user_id bigint UNIQUE REFERENCES users(id));",
    ).model,
    () => `id-${++n}`,
  );
  return parseEr({
    ...settings,
    notation: "uml",
    tables: settings.tables.map((t, i) =>
      i === 0 ? { ...t, x: 500, y: 180, table: { ...t.table, collapsed: true } } : t,
    ),
  });
}

// The relations sorted by id (comments come back after the keys).
const byId = (settings: ErSettings) =>
  [...settings.relations].sort((a, b) => a.id.localeCompare(b.id));

describe("data model DDL text", () => {
  it("keeps places, folding, ids, keys and cardinality on a text round trip", () => {
    const before = fixture();
    const { text, lines } = toErDdl(before);
    expect(text).toContain("UNIQUE");
    expect(text).not.toContain("-- Связь");
    const table = required(before.tables[0]);
    expect(lines[table.id]).toBe(1);
    expect(lines[required(table.table.columns[0]).id]).toBe(2);
    const result = parseErDdl(text, before);
    expect(result.errors).toEqual([]);
    expect(result.notice).toBeNull();
    expect(result.settings).toEqual(before);
  });

  it("renames a table and a column without replacing their ids or place", () => {
    const before = fixture();
    const text = toErDdl(before)
      .text.replaceAll("users", "accounts")
      .replace("name text", "title varchar(120)");
    const { settings, errors } = parseErDdl(text, before);
    expect(errors).toEqual([]);
    const original = required(before.tables[0]);
    expect(settings.tables[0]).toMatchObject({
      id: original.id,
      x: 500,
      y: 180,
      table: { name: "accounts" },
    });
    expect(required(settings.tables[0]).table.columns[1]).toMatchObject({
      id: required(original.table.columns[1]).id,
      name: "title",
      type: "varchar(120)",
    });
    expect(settings.relations).toEqual(before.relations);
  });

  // What DDL cannot say is written as comments and read back from them.
  it("keeps relations without keys, many-to-many and their words through the text", () => {
    const before = fixture();
    const [users, profiles] = before.tables.map((t) => t.id) as [string, string];
    const name = required(before.tables[0]?.table.columns[1]).id;
    const profileId = required(before.tables[1]?.table.columns[0]).id;
    const extra = parseEr({
      ...before,
      relations: [
        ...before.relations,
        {
          id: "tables",
          from: { table: users },
          to: { table: profiles },
          cardinality: "n:n",
          label: "membership",
        },
        {
          id: "columns",
          from: { table: users, column: name },
          to: { table: profiles, column: profileId },
          cardinality: "1:1",
        },
      ],
    });
    const { text, lines } = toErDdl(extra);
    expect(text).toContain("-- Связь: users n:n profiles «membership»");
    expect(text).toContain("-- Связь: users(name) 1:1 profiles(id)");
    expect(lines.tables).toBe(
      text.split("\n").indexOf("-- Связь: users n:n profiles «membership»") + 1,
    );
    const back = parseErDdl(text, extra);
    expect(back.errors).toEqual([]);
    expect(byId(back.settings)).toEqual(byId(extra));
    // Edited elsewhere in the text, they stay; their table gone, they go.
    const edited = parseErDdl(text.replace("name text", "name varchar(80)"), extra);
    expect(byId(edited.settings).map((r) => r.id)).toEqual(byId(extra).map((r) => r.id));
    const gone = parseErDdl("CREATE TABLE users (id bigint PRIMARY KEY);", edited.settings);
    expect(gone.settings.tables).toHaveLength(1);
    expect(gone.settings.relations).toEqual([]);
  });

  it("keeps a key's cardinality its column does not say, and a quoted name", () => {
    const before = parseEr({
      tables: [
        {
          id: "a",
          x: 0,
          y: 0,
          width: 240,
          table: {
            name: "Order Lines",
            schema: "dm",
            columns: [
              { id: "k", name: "id", type: "bigint", pk: true, fk: { table: "b", column: "bk" } },
            ],
          },
        },
        {
          id: "b",
          x: 400,
          y: 0,
          width: 240,
          table: { name: "b", columns: [{ id: "bk", name: "id", type: "bigint", pk: true }] },
        },
      ],
    });
    expect(before.relations).toEqual([
      {
        id: "fk:a:k",
        from: { table: "a", column: "k" },
        to: { table: "b", column: "bk" },
        cardinality: "n:1",
      },
    ]);
    const { text } = toErDdl(before);
    expect(text).toContain('-- Связь: dm."Order Lines"(id) n:1 b(id)');
    expect(parseErDdl(text, before).settings).toEqual(before);
  });

  it("never replaces a model with a partial, invalid or empty script", () => {
    const previous = fixture();
    expect(parseErDdl("CREATE TABLE users (", previous)).toMatchObject({
      settings: previous,
      errors: expect.any(Array),
    });
    expect(parseErDdl("nonsense", previous).errors).not.toHaveLength(0);
    // Cleared to be retyped: nothing changes until something reads.
    expect(parseErDdl("", previous)).toEqual({ settings: previous, errors: [], notice: null });
    expect(parseErDdl("  \n ", previous).settings).toBe(previous);
  });

  it("tells what the limits leave out", () => {
    const text = Array.from(
      { length: MAX_ER_TABLES + 2 },
      (_, i) => `CREATE TABLE t${i} (id bigint PRIMARY KEY);`,
    ).join("\n");
    const result = parseErDdl(text, fixture());
    expect(result.settings.tables).toHaveLength(MAX_ER_TABLES);
    expect(result.notice).toBe(`Взяты первые ${MAX_ER_TABLES} таблиц из ${MAX_ER_TABLES + 2}.`);
  });
});
