import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { parseDdl } from "../diagram/ddl";
import { parseMermaidEr } from "../diagram/er-mermaid";
import { readClipboard, serializeNodes } from "./clipboard";
import { addNode, readNodes, updateNode } from "./doc";
import {
  erColumns,
  erFromModel,
  erFromTables,
  erHit,
  erRelationPath,
  layoutEr,
  parseEr,
  starterEr,
} from "./er-diagram";
import { DEFAULT_STYLE } from "./style";

const present = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error("Expected fixture value");
  return value;
};
const ids = () => {
  let n = 0;
  return () => `id-${++n}`;
};
const ddl = `CREATE TABLE customers (id bigint PRIMARY KEY, name text);
CREATE TABLE profiles (id bigint PRIMARY KEY, customer_id bigint UNIQUE REFERENCES customers(id));`;

describe("data model diagram", () => {
  it("preserves a one-to-one foreign key from SQL in one persisted diagram", () => {
    const er = erFromModel(parseDdl(ddl).model, ids());
    expect(er.tables).toHaveLength(2);
    expect(er.relations).toHaveLength(1);
    expect(er.relations[0]?.cardinality).toBe("1:1");
    const doc = new Y.Doc();
    addNode(doc, { type: "datamodel", x: 120, y: 80, ...layoutEr(er), er, scale: 1.5 }, "diagram");
    const node = readNodes(doc)[0];
    expect(node).toMatchObject({ type: "datamodel", er, scale: 1.5 });
    const copied = readClipboard(serializeNodes([present(node)])).nodes;
    expect(copied[0]).toMatchObject({ er, scale: 1.5 });
    doc.destroy();
  });
  it("retains Mermaid table-level relations and many-to-many cardinality", () => {
    const { model, errors } = parseMermaidEr(
      "erDiagram\n  users {\n    bigint id PK\n  }\n  roles {\n    bigint id PK\n  }\n  users }o--o{ roles : membership",
    );
    expect(errors).toEqual([]);
    const er = erFromModel(model, ids());
    expect(er.relations).toHaveLength(1);
    expect(er.relations[0]).toMatchObject({ cardinality: "n:n", label: "membership" });
    expect(erRelationPath(er, present(er.relations[0]), { x: 0, y: 0 })).toHaveLength(4);
  });
  it("converts legacy tables without mutating their coordinates or references", () => {
    const originals = [
      {
        id: "a",
        x: 400,
        y: 200,
        width: 240,
        table: {
          name: "users",
          columns: [{ id: "id", name: "id", type: "bigint", pk: true as const }],
        },
      },
      {
        id: "b",
        x: 800,
        y: 220,
        width: 240,
        table: {
          name: "posts",
          columns: [
            { id: "fk", name: "user_id", type: "bigint", fk: { table: "a", column: "id" } },
          ],
        },
      },
    ];
    const snapshot = structuredClone(originals),
      er = erFromTables(originals);
    expect(originals).toEqual(snapshot);
    expect(er.tables.map((t) => [t.x, t.y])).toEqual([
      [0, 0],
      [400, 20],
    ]);
    expect(er.relations[0]).toMatchObject({
      from: { table: "b", column: "fk" },
      to: { table: "a", column: "id" },
    });
  });
  it("filters keys without changing data, and hits displayed column rows", () => {
    const er = erFromModel(parseDdl(ddl).model, ids());
    const full = layoutEr(er),
      keys = { ...er, keysOnly: true };
    const users = present(keys.tables.find((t) => t.table.name === "customers"));
    expect(erColumns(keys, users).map((c) => c.name)).toEqual(["id"]);
    expect(users.table.columns).toHaveLength(2);
    const laid = present(layoutEr(keys).tables.find((t) => t.id === users.id));
    expect(laid.box.height).toBeLessThan(
      present(full.tables.find((t) => t.id === users.id)).box.height,
    );
    expect(erHit(keys, { x: 0, y: 0 }, { x: laid.box.x + 30, y: laid.box.y + 46 })).toEqual({
      table: users.id,
      column: present(users.table.columns[0]).id,
    });
  });
  it("drops stale FK and relation ends after a remote table or column deletion", () => {
    const er = erFromModel(parseDdl(ddl).model, ids());
    const users = present(er.tables.find((t) => t.table.name === "customers"));
    const next = parseEr({ ...er, tables: er.tables.filter((t) => t.id !== users.id) });
    expect(next.relations).toEqual([]);
    expect(next.tables.flatMap((t) => t.table.columns).every((c) => !c.fk)).toBe(true);
  });
  it("rejects duplicate ids, malformed coordinates and invalid foreign keys", () => {
    const er = starterEr(ids()),
      table = present(er.tables[0]);
    const parsed = parseEr({
      ...er,
      tables: [{ ...table, x: Infinity, y: -20 }, table, { id: "" }],
      relations: [
        { id: "bad", from: { table: table.id, column: "absent" }, to: { table: table.id } },
      ],
    });
    expect(parsed.tables).toHaveLength(1);
    expect(parsed.tables[0]).toMatchObject({ x: 0, y: 0 });
    expect(parsed.relations).toEqual([]);
  });
  it("keeps settings and table data across collaborative updates", () => {
    const doc = new Y.Doc(),
      er = starterEr(ids());
    addNode(
      doc,
      { type: "datamodel", x: 0, y: 0, width: 320, height: 180, er, style: DEFAULT_STYLE },
      "diagram",
    );
    updateNode(doc, "diagram", { er: { ...er, notation: "uml", showTypes: false } });
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
    expect(readNodes(copy)[0]).toMatchObject({ er: { ...er, notation: "uml", showTypes: false } });
    doc.destroy();
    copy.destroy();
  });
});
