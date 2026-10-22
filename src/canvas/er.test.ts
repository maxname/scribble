import { describe, expect, it } from "vitest";
import { layoutTables, monoWidth, newColumnName, parseTable, TABLE_TONES, tableTone } from "./er";

const fact = parseTable({
  name: "fact_sales",
  schema: "dm",
  columns: [
    { id: "s", name: "sale_id", type: "bigint", pk: true },
    { id: "c", name: "client_id", type: "bigint", fk: { table: "dim", column: "id" } },
    { id: "x", name: "lost_id", type: "bigint", fk: { table: "gone", column: "id" } },
  ],
});
const dim = parseTable({
  name: "dim_client",
  columns: [{ id: "id", name: "client_id", type: "bigint", pk: true }],
});

describe("parseTable", () => {
  it("keeps columns, keys and the schema", () => {
    expect(fact.columns[1]?.fk).toEqual({ table: "dim", column: "id" });
    expect(fact.schema).toBe("dm");
    expect(parseTable(null)).toEqual({ name: "table", columns: [] });
  });

  it("drops repeated and nameless columns' ids, keeps folding and how many show", () => {
    const table = parseTable({
      name: "  t ",
      columns: [{ id: "a" }, { id: "a" }, { name: "no id" }, null],
      collapsed: true,
      shown: 3,
    });
    expect(table).toEqual({
      name: "t",
      columns: [{ id: "a", name: "", type: "" }],
      collapsed: true,
      shown: 3,
    });
    expect(parseTable({ collapsed: "yes", shown: 0 })).toEqual({ name: "table", columns: [] });
  });

  it("tells facts from dimensions", () => {
    expect(tableTone(fact)).toBe(TABLE_TONES.fact);
    expect(tableTone(dim)).toBe(TABLE_TONES.dim);
  });

  it("names new columns", () => {
    expect(newColumnName(fact)).toBe("column_4");
    expect(newColumnName({ name: "t", columns: [{ id: "a", name: "column_2", type: "" }] })).toBe(
      "column_3",
    );
  });
});

describe("monoWidth", () => {
  it("measures words the same everywhere: 0.6 em a glyph, wide ones two", () => {
    expect(monoWidth("sale_id", 10)).toBe(42);
    expect(monoWidth("клиент", 10)).toBe(36);
    expect(monoWidth("表", 10)).toBe(12);
    expect(monoWidth("", 10)).toBe(0);
  });
});

describe("layoutTables", () => {
  it("puts facts left of the tables they refer to", () => {
    const placed = layoutTables([
      { id: "fact", width: 240, height: 100, refs: ["dim"] },
      { id: "dim", width: 240, height: 60, refs: [] },
    ]);
    expect((placed.get("dim")?.x ?? 0) > (placed.get("fact")?.x ?? 0)).toBe(true);
    expect(Math.min(...[...placed.values()].map((p) => p.x))).toBe(0);
  });
});
