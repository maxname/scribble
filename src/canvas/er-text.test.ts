import { describe, expect, it } from "vitest";
import { parseDdl } from "../diagram/ddl";
import { erFromModel, parseEr } from "./er-diagram";
import { parseErDdl, toErDdl } from "./er-text";

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("missing ER fixture value");
  return value;
}

function fixture() {
  let n = 0;
  const settings = erFromModel(
    parseDdl(
      "CREATE TABLE users (id bigint PRIMARY KEY, name text); CREATE TABLE profiles (id bigint PRIMARY KEY, user_id bigint UNIQUE REFERENCES users(id));",
    ).model,
    () => `id-${++n}`,
  );
  settings.notation = "uml";
  const table = required(settings.tables[0]);
  table.x = 500;
  table.y = 180;
  return settings;
}

describe("data model DDL text", () => {
  it("keeps table positions, stable ids, keys and cardinality on a text round trip", () => {
    const before = fixture();
    const { text, lines } = toErDdl(before);
    expect(text).toContain("UNIQUE");
    const table = required(before.tables[0]);
    expect(lines[table.id]).toBe(1);
    expect(lines[required(table.table.columns[0]).id]).toBe(2);
    const result = parseErDdl(text, before);
    expect(result.errors).toEqual([]);
    expect(result.settings).toEqual(before);
  });
  it("renames a table and a column without replacing their ids or position", () => {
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
  it("keeps a Mermaid-only relation while editing SQL and removes it if its table is deleted", () => {
    const before = fixture();
    before.relations.push({
      id: "many",
      from: { table: required(before.tables[0]).id },
      to: { table: required(before.tables[1]).id },
      cardinality: "n:n",
      label: "membership",
    });
    const { settings } = parseErDdl(
      toErDdl(before).text.replace("name text", "name varchar(80)"),
      before,
    );
    expect(settings.relations).toContainEqual(before.relations[1]);
    const deleted = parseErDdl("CREATE TABLE users (id bigint PRIMARY KEY);", settings);
    expect(deleted.settings.tables).toHaveLength(1);
    expect(deleted.settings.relations).toEqual([]);
  });
  it("never replaces a model with a partial or invalid script", () => {
    const previous = fixture();
    expect(parseErDdl("CREATE TABLE users (", previous)).toMatchObject({
      settings: previous,
      errors: expect.any(Array),
    });
    expect(parseErDdl("nonsense", previous).errors).not.toHaveLength(0);
    expect(parseErDdl("", previous)).toEqual({
      settings: parseEr({ ...previous, tables: [], relations: [] }),
      errors: [],
    });
  });
});
