import { describe, expect, it } from "vitest";
import {
  columnY,
  layoutTables,
  newColumnName,
  parseTable,
  relationMarks,
  TABLE_HEADER,
  TABLE_ROW,
  TABLE_TONES,
  tableHeight,
  tableRelations,
  tableTone,
  visibleColumns,
} from "./er";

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

  it("tells facts from dimensions", () => {
    expect(tableTone(fact)).toBe(TABLE_TONES.fact);
    expect(tableTone(dim)).toBe(TABLE_TONES.dim);
  });
});

describe("rows", () => {
  const many = parseTable({
    name: "t",
    columns: Array.from({ length: 14 }, (_, i) => ({ id: `c${i}`, name: `c${i}`, type: "text" })),
    shown: 5,
  });

  it("shows some columns and «ещё N» for the rest", () => {
    expect(visibleColumns(many)).toMatchObject({ more: 9 });
    expect(tableHeight(many)).toBe(TABLE_HEADER + 6 * TABLE_ROW);
    expect(visibleColumns({ ...many, shown: 13 }).more).toBe(0);
  });

  it("folds to the header", () => {
    expect(tableHeight({ ...many, collapsed: true })).toBe(TABLE_HEADER + TABLE_ROW);
    expect(
      columnY({ x: 0, y: 0, width: 240, height: 58 }, { ...many, collapsed: true }, "c3"),
    ).toBe(17);
  });

  it("names new columns", () => {
    expect(newColumnName(many)).toBe("column_15");
  });
});

describe("tableRelations", () => {
  const tables = [
    { id: "fact", box: { x: 0, y: 0, width: 240, height: 106 }, table: fact },
    { id: "dim", box: { x: 400, y: 100, width: 240, height: 58 }, table: dim },
  ];

  it("runs from the key's row to the referenced row", () => {
    const [relation, ...rest] = tableRelations(tables);
    expect(rest).toEqual([]);
    expect(relation?.path).toEqual([
      { x: 240, y: 70 },
      { x: 320, y: 70 },
      { x: 320, y: 146 },
      { x: 400, y: 146 },
    ]);
    expect(relation && relationMarks(relation)).toHaveLength(5);
  });

  it("goes round the right sides when the tables are stacked", () => {
    const stacked = [
      tables[0],
      { id: "dim", box: { x: 0, y: 200, width: 240, height: 58 }, table: dim },
    ] as typeof tables;
    expect(tableRelations(stacked)[0]?.path[1]?.x).toBe(264);
  });
});

describe("layoutTables", () => {
  it("puts facts left of the tables they refer to", () => {
    const placed = layoutTables([
      { id: "fact", width: 240, height: 100, refs: ["dim"] },
      { id: "dim", width: 240, height: 60, refs: [] },
    ]);
    expect((placed.get("dim")?.x ?? 0) > (placed.get("fact")?.x ?? 0)).toBe(true);
  });
});
