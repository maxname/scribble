import { tablesIntoDataModels } from "@shared/datamodel";
import { pageDoc } from "@shared/page-doc";
import { migratePage } from "@shared/page-schema";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { parseDdl } from "../diagram/ddl";
import { parseMermaidEr } from "../diagram/er-mermaid";
import { readClipboard, serializeNodes } from "./clipboard";
import { addNode, readNodes, updateNode } from "./doc";
import {
  DEFAULT_SHOWN,
  monoWidth,
  TABLE_FONT,
  TABLE_HEADER,
  TABLE_MAX_WIDTH,
  TABLE_ROW,
  TABLE_WIDTH,
} from "./er";
import {
  addErColumn,
  addErTable,
  arrangeEr,
  connectEr,
  ER_PAD,
  ER_TRACK,
  type ErSettings,
  type ErTable,
  erFromModel,
  erHighlights,
  erHit,
  erKeepPick,
  erRelationName,
  erRows,
  erSchemaOptions,
  erTableHeight,
  erTableRelations,
  erTableWidth,
  erTabPick,
  erTruncation,
  erTypeOptions,
  erWrite,
  layoutEr,
  MAX_ER_TABLES,
  matchingOptions,
  moveErColumn,
  normalizeEr,
  parseEr,
  placeErTable,
  removeErColumn,
  removeErTable,
  setErColumn,
  setErTable,
  starterEr,
} from "./er-diagram";
import { GRID } from "./geometry";
import { DEFAULT_STYLE } from "./style";

const present = <T>(value: T | undefined | null): T => {
  if (value === undefined || value === null) throw new Error("Expected fixture value");
  return value;
};
const ids = () => {
  let n = 0;
  return () => `id-${++n}`;
};
const ddl = `CREATE TABLE customers (id bigint PRIMARY KEY, name text);
CREATE TABLE profiles (id bigint PRIMARY KEY, customer_id bigint UNIQUE REFERENCES customers(id));`;

const column = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: id,
  type: "text",
  ...extra,
});
const table = (
  id: string,
  x: number,
  y: number,
  columns: Record<string, unknown>[],
  extra: Record<string, unknown> = {},
) => ({ id, x, y, width: TABLE_WIDTH, table: { name: id, columns, ...extra } });
// fact → dim (client) and fact → product, the fact on the left.
const shop = () =>
  parseEr({
    tables: [
      table("fact", 0, 0, [
        column("sale_id", { pk: true, type: "bigint" }),
        column("client_id", { type: "bigint", fk: { table: "dim", column: "dim_id" } }),
        column("product_id", { type: "bigint", fk: { table: "product", column: "product_pk" } }),
        column("amount", { type: "numeric(14,2)" }),
      ]),
      table("dim", 400, 0, [column("dim_id", { pk: true }), column("name")]),
      table("product", 400, 160, [column("product_pk", { pk: true })]),
    ],
  });
const columns = (n: number) => Array.from({ length: n }, (_, i) => column(`c${i}`));

describe("reading a data model", () => {
  it("keeps a one-to-one foreign key from SQL in one stored object", () => {
    const er = erFromModel(parseDdl(ddl).model, ids());
    expect(er.tables).toHaveLength(2);
    expect(er.relations).toHaveLength(1);
    expect(er.relations[0]?.cardinality).toBe("1:1");
    const doc = new Y.Doc();
    const room = { x: 0, y: 0, width: 1200, height: 800 };
    addNode(doc, { type: "datamodel", x: 120, y: 80, ...layoutEr(er), er, room }, "diagram");
    const node = readNodes(doc)[0];
    expect(node).toMatchObject({ type: "datamodel", er, room });
    const copied = readClipboard(serializeNodes([present(node)])).nodes;
    expect(copied[0]).toMatchObject({ er, room });
    doc.destroy();
  });

  it("keeps Mermaid's table-level relations and many-to-many", () => {
    const { model, errors } = parseMermaidEr(
      "erDiagram\n  users {\n    bigint id PK\n  }\n  roles {\n    bigint id PK\n  }\n  users }o--o{ roles : membership",
    );
    expect(errors).toEqual([]);
    const er = erFromModel(model, ids());
    expect(er.relations).toEqual([
      expect.objectContaining({ cardinality: "n:n", label: "membership" }),
    ]);
    expect(layoutEr(er).routes[0]?.path).toHaveLength(4);
  });

  it("gives a foreign key no relation starts from its own, once", () => {
    const er = shop();
    expect(er.relations.map((r) => r.id)).toEqual(["fk:fact:client_id", "fk:fact:product_id"]);
    // Read again: the same relations, no copies.
    expect(parseEr(er)).toEqual(er);
    // A relation of its own from the column: the key adds none.
    const own = parseEr({
      ...er,
      relations: [
        {
          id: "mine",
          from: { table: "fact", column: "client_id" },
          to: { table: "dim", column: "dim_id" },
          cardinality: "1:1",
        },
      ],
    });
    expect(own.relations.map((r) => r.id)).toEqual(["mine", "fk:fact:product_id"]);
  });

  it("drops keys and relation ends that point at nothing", () => {
    const er = erFromModel(parseDdl(ddl).model, ids());
    const customers = present(er.tables.find((t) => t.table.name === "customers"));
    const next = parseEr({ ...er, tables: er.tables.filter((t) => t.id !== customers.id) });
    expect(next.relations).toEqual([]);
    expect(next.tables.flatMap((t) => t.table.columns).every((c) => !c.fk)).toBe(true);
  });

  it("rejects repeated ids, bad coordinates and relations to missing columns", () => {
    const er = starterEr(ids());
    const first = present(er.tables[0]);
    const parsed = parseEr({
      ...er,
      tables: [{ ...first, x: Number.POSITIVE_INFINITY, y: -20, width: 2 }, first, { id: "" }],
      relations: [
        { id: "bad", from: { table: first.id, column: "absent" }, to: { table: first.id } },
      ],
    });
    expect(parsed.tables).toHaveLength(1);
    expect(parsed.tables[0]).toMatchObject({ x: 0, y: 0, width: 128 });
    expect(parsed.relations).toEqual([]);
    expect(parseEr("nonsense")).toEqual({
      tables: [],
      relations: [],
      notation: "crow",
      showTypes: true,
      keysOnly: false,
    });
  });

  it("keeps its settings across collaborative updates", () => {
    const doc = new Y.Doc();
    const er = starterEr(ids());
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

  it("reads what the conversion of old tables made (shared/datamodel.ts)", () => {
    const doc = pageDoc(
      [
        { id: "f", type: "frame", x: 0, y: 0, width: 1200, height: 800, text: "Витрина" },
        {
          id: "dim",
          type: "table",
          x: 496,
          y: 96,
          width: 240,
          height: 58,
          parent: "f",
          table: { name: "dim", columns: [column("id", { pk: true })] },
        },
        {
          id: "fact",
          type: "table",
          x: 96,
          y: 128,
          width: 256,
          height: 82,
          parent: "f",
          table: {
            name: "fact",
            columns: [column("dim_id", { fk: { table: "dim", column: "id" } })],
          },
        },
      ],
      0,
    );
    migratePage(doc, { steps: [{ to: 1, name: "tables", run: tablesIntoDataModels }] });
    const node = readNodes(doc).find((n) => n.type === "datamodel");
    if (node?.type !== "datamodel" || !node.er) throw new Error("no data model");
    expect(node.parent).toBe("f");
    expect(node.er.relations).toEqual([
      expect.objectContaining({
        from: { table: "fact", column: "dim_id" },
        to: { table: "dim", column: "id" },
      }),
    ]);
    // Every table where it was in the world.
    const world = node.er.tables.map((t) => [t.id, node.x + ER_PAD + t.x, node.y + ER_PAD + t.y]);
    expect(world).toEqual([
      ["dim", 496, 96],
      ["fact", 96, 128],
    ]);
    expect(present(node.er.tables[1]).width).toBe(256);
    doc.destroy();
  });
});

describe("rows", () => {
  const settings = parseEr({});
  const many = { name: "t", columns: columns(14).map((c) => ({ ...c, type: "text" })) };

  it("shows the first columns and «+ ещё N» for the rest, one left over shown instead", () => {
    expect(erRows(settings, many)).toMatchObject({ more: 14 - DEFAULT_SHOWN, folded: false });
    expect(erRows(settings, many).columns).toHaveLength(DEFAULT_SHOWN);
    expect(erRows(settings, { ...many, shown: 13 })).toMatchObject({ more: 0 });
    expect(erRows(settings, { ...many, shown: 13 }).columns).toHaveLength(14);
    expect(erTableHeight(settings, { ...many, shown: 5 })).toBe(TABLE_HEADER + 6 * TABLE_ROW);
  });

  it("folds to the header and «N колонок · развернуть»", () => {
    const folded = { ...many, collapsed: true as const };
    expect(erRows(settings, folded)).toEqual({ columns: [], more: 0, folded: true });
    expect(erTableHeight(settings, folded)).toBe(TABLE_HEADER + TABLE_ROW);
  });

  it("shows only keys when the model does, «Нет колонок» taking a row", () => {
    const keys = { ...settings, keysOnly: true };
    const t = { name: "t", columns: [column("a", { pk: true }), column("b"), column("c")] };
    expect(erRows(keys, t).columns.map((c) => c.id)).toEqual(["a"]);
    expect(erTableHeight(keys, { name: "t", columns: [column("b")] })).toBe(
      TABLE_HEADER + TABLE_ROW,
    );
  });

  // The picked column is drawn whatever hides it; the stored box never
  // counts it (its layout is the one without a pick).
  it("draws the picked column though it is hidden", () => {
    expect(erRows(settings, many, "c10").columns.map((c) => c.id)).toEqual([
      ...columns(DEFAULT_SHOWN).map((c) => c.id),
      "c10",
    ]);
    expect(erRows(settings, many, "c10").more).toBe(14 - DEFAULT_SHOWN - 1);
    const keys = { ...settings, keysOnly: true };
    const t = { name: "t", columns: [column("a", { pk: true }), column("b")] };
    expect(erRows(keys, t, "b")).toMatchObject({ more: 0 });
    expect(erRows(keys, t, "b").columns.map((c) => c.id)).toEqual(["a", "b"]);
    expect(erRows(settings, { ...many, collapsed: true }, "c2").columns.map((c) => c.id)).toEqual([
      "c2",
    ]);
  });
});

describe("table widths", () => {
  const er = parseEr({});
  const t = (name: string, cols: Record<string, unknown>[], extra = {}): ErTable =>
    parseEr({
      tables: [
        { id: "t", x: 0, y: 0, width: TABLE_WIDTH, table: { name, columns: cols, ...extra } },
      ],
    }).tables[0] as ErTable;

  it("is the table's own width while its words fit", () => {
    expect(erTableWidth(er, t("users", [column("id", { pk: true })]))).toBe(TABLE_WIDTH);
  });

  it("widens to a long name or type, on the grid, up to the widest", () => {
    const name = "customer_lifetime_value_by_segment";
    const wide = erTableWidth(er, t(name, [column("id")]));
    expect(wide).toBeGreaterThan(TABLE_WIDTH);
    expect(wide % GRID).toBe(0);
    expect(wide).toBeGreaterThanOrEqual(27 + monoWidth(name, TABLE_FONT.name) + 10);
    const typed = erTableWidth(
      er,
      t("t", [column("created_at", { type: "timestamp with time zone" })]),
    );
    expect(typed).toBeGreaterThan(TABLE_WIDTH);
    // Types hidden: no room for them.
    expect(
      erTableWidth(
        { ...er, showTypes: false },
        t("t", [column("created_at", { type: "timestamp with time zone" })]),
      ),
    ).toBe(TABLE_WIDTH);
    expect(erTableWidth(er, t("x".repeat(80), [column("id")]))).toBe(TABLE_MAX_WIDTH);
  });
});

describe("layout", () => {
  it("lays tables out from the corner past the padding, the box round them", () => {
    const laid = layoutEr(shop());
    expect(laid.tables.map((t) => [t.id, t.box.x, t.box.y])).toEqual([
      ["fact", ER_PAD, ER_PAD],
      ["dim", ER_PAD + 400, ER_PAD],
      ["product", ER_PAD + 400, ER_PAD + 160],
    ]);
    const right = Math.max(...laid.tables.map((t) => t.box.x + t.box.width));
    expect(laid.width).toBe(right + ER_PAD);
    // The same settings: the same layout, from any corner.
    expect(layoutEr(shop())).not.toBe(laid);
    const er = shop();
    expect(layoutEr(er)).toBe(layoutEr(er));
    expect(layoutEr(er, { x: 100, y: 50 }).tables[0]?.box).toMatchObject({
      x: 100 + ER_PAD,
      y: 50 + ER_PAD,
    });
  });

  it("runs a relation from the key's row to the referenced row", () => {
    const laid = layoutEr(shop());
    const client = present(laid.routes.find((r) => r.relation.from.column === "client_id"));
    const fact = present(laid.tables[0]);
    const dim = present(laid.tables[1]);
    expect(client.path[0]).toEqual({
      x: fact.box.x + fact.box.width,
      y: fact.box.y + TABLE_HEADER + TABLE_ROW * 1.5,
    });
    expect(client.path.at(-1)).toEqual({
      x: dim.box.x,
      y: dim.box.y + TABLE_HEADER + TABLE_ROW / 2,
    });
    expect([client.fromDir, client.toDir]).toEqual([1, -1]);
  });

  it("keeps relations leaving one side on tracks ER_TRACK apart", () => {
    const laid = layoutEr(shop());
    const [a, b] = laid.routes.map((r) => present(r.path[1]).x);
    expect(Math.abs((a ?? 0) - (b ?? 0))).toBe(ER_TRACK);
  });

  it("goes round the right sides of stacked tables, inside the box", () => {
    const er = parseEr({
      tables: [
        table("a", 0, 0, [column("b_id", { fk: { table: "b", column: "id" } })]),
        table("b", 0, 200, [column("id", { pk: true })]),
      ],
    });
    const laid = layoutEr(er);
    const x = present(laid.routes[0]?.path[1]).x;
    expect(x).toBe(ER_PAD + TABLE_WIDTH + 24);
    expect(laid.width).toBeGreaterThanOrEqual(x + ER_PAD);
  });

  it("hits a table's header (no column) and its rows", () => {
    const er = shop();
    const fact = present(layoutEr(er).tables[0]);
    const origin = { x: 1000, y: 500 };
    const at = (dy: number) => ({ x: origin.x + fact.box.x + 20, y: origin.y + fact.box.y + dy });
    expect(erHit(er, origin, at(10))).toEqual({ table: "fact", column: null });
    expect(erHit(er, origin, at(TABLE_HEADER + TABLE_ROW + 4))).toEqual({
      table: "fact",
      column: "client_id",
    });
    expect(erHit(er, origin, { x: origin.x, y: origin.y })).toBeNull();
  });

  it("lights a picked relation's columns in both tables", () => {
    const er = shop();
    expect(erHighlights(er, { table: "fact", column: "client_id" }).size).toBe(0);
    const lit = erHighlights(er, {
      table: "fact",
      column: "client_id",
      relation: "fk:fact:client_id",
    });
    expect([...lit].map(([t, cs]) => [t, [...cs]])).toEqual([
      ["fact", ["client_id"]],
      ["dim", ["dim_id"]],
    ]);
  });
});

describe("the object's box", () => {
  it("keeps no table above or left of its corner, which moves instead", () => {
    const er = {
      ...shop(),
      tables: shop().tables.map((t) => ({ ...t, x: t.x + 32, y: t.y + 48 })),
    };
    const { settings, dx, dy } = normalizeEr(er);
    expect([dx, dy]).toEqual([32, 48]);
    expect(settings.tables.map((t) => [t.x, t.y])).toEqual([
      [0, 0],
      [400, 0],
      [400, 160],
    ]);
    const written = erWrite(er, { x: 100, y: 100 });
    expect(written).toMatchObject({ x: 132, y: 148, room: undefined });
    expect(written.width).toBe(layoutEr(written.er).width);
    // The room the box was given stays where it was on the canvas, round
    // the tables: from the corner, now 32 and 48 further on.
    const room = { x: 0, y: 0, width: 2000, height: 1000 };
    const roomy = erWrite(er, { x: 100, y: 100 }, room);
    expect(roomy).toMatchObject({
      x: 100,
      y: 100,
      width: 2000,
      height: 1000,
      room: { x: -32, y: -48, width: 2000, height: 1000 },
    });
  });

  it("moves a dragged table on the world grid, the others staying where they are", () => {
    const er = shop();
    const node = { x: 96, y: 96 };
    const world = (settings: ErSettings, at: { x: number; y: number }, id: string) => {
      const t = present(settings.tables.find((t) => t.id === id));
      return [at.x + ER_PAD + t.x, at.y + ER_PAD + t.y];
    };
    // Dragged above and left of the corner (off the grid): the box grows.
    const placed = placeErTable(er, node, null, "dim", { x: 21, y: -7 });
    expect(world(placed.er, placed, "dim")).toEqual([16, 0]);
    expect(world(placed.er, placed, "fact")).toEqual(world(er, node, "fact"));
    expect(world(placed.er, placed, "product")).toEqual(world(er, node, "product"));
    expect({ x: placed.x, y: placed.y }).toEqual({ x: 16 - ER_PAD, y: -ER_PAD });
    // Back right: the box shrinks to the tables again.
    const back = placeErTable(placed.er, placed, null, "dim", { x: 512, y: 112 });
    expect({ x: back.x, y: back.y }).toEqual(node);
    expect(back.er).toEqual(er);
    // In a box with room: the tables from the content's corner, the box
    // holding them and the room.
    const room = { x: -64, y: 0, width: 3000, height: 2000 };
    const corner = { x: node.x + 64, y: node.y };
    const roomy = placeErTable(er, corner, room, "product", { x: 900, y: 600 });
    expect(world(roomy.er, corner, "product")).toEqual([896, 608]);
    expect(roomy).toMatchObject({ x: node.x, y: node.y, width: 3000, height: 2000, room });
  });
});

describe("edits", () => {
  it("renames, folds and unfolds a table, sets how many columns show", () => {
    const er = shop();
    const folded = setErTable(er, "dim", { collapsed: true, name: " clients ", schema: "dm" });
    expect(folded.tables[1]?.table).toMatchObject({
      name: "clients",
      schema: "dm",
      collapsed: true,
    });
    const open = setErTable(folded, "dim", { collapsed: false, shown: 1 });
    expect(open.tables[1]?.table).toEqual({
      name: "clients",
      schema: "dm",
      columns: er.tables[1]?.table.columns,
      shown: 1,
    });
    expect(setErTable(open, "dim", { schema: "" }).tables[1]?.table.schema).toBeUndefined();
  });

  it("changes a column; a new key replaces the relations from it", () => {
    const er = shop();
    const typed = setErColumn(er, "fact", "amount", { name: "total", type: "money", pk: true });
    expect(typed.tables[0]?.table.columns[3]).toEqual({
      id: "amount",
      name: "total",
      type: "money",
      pk: true,
    });
    const moved = setErColumn(er, "fact", "client_id", {
      fk: { table: "product", column: "product_pk" },
    });
    expect(moved.relations.map((r) => [r.id, r.to.table])).toEqual([
      ["fk:fact:product_id", "product"],
      ["fk:fact:client_id", "product"],
    ]);
    const plain = setErColumn(er, "fact", "client_id", { fk: null });
    expect(plain.relations.map((r) => r.id)).toEqual(["fk:fact:product_id"]);
    expect(plain.tables[0]?.table.columns[1]?.fk).toBeUndefined();
  });

  it("adds a column at the end, shown, the table unfolded", () => {
    const er = parseEr({ tables: [table("t", 0, 0, columns(8), { collapsed: true })] });
    const added = present(addErColumn(er, "t", () => "new"));
    const t = present(added.settings.tables[0]).table;
    expect(t.collapsed).toBeUndefined();
    expect(t.columns.at(-1)).toEqual({ id: "new", name: "column_9", type: "text" });
    expect(t.shown).toBe(9);
    expect(erRows(added.settings, t).columns.at(-1)?.id).toBe("new");
    expect(addErColumn(er, "missing")).toBeNull();
  });

  // «Только ключи» is the model's, everyone's: a new column does not switch
  // it off (it is drawn while it is picked).
  it("leaves «Только ключи» as it is", () => {
    const er = { ...shop(), keysOnly: true };
    const added = present(addErColumn(er, "fact", () => "new"));
    expect(added.settings.keysOnly).toBe(true);
    expect(added.settings.tables[0]?.table.shown).toBeUndefined();
  });

  it("adds a table right of the others on the grid, named after the first free number", () => {
    const er = parseEr({ tables: [table("table_1", 0, 0, [column("id")])] });
    const added = present(addErTable(er, ids()));
    const t = present(added.settings.tables.find((other) => other.id === added.table));
    expect(t).toMatchObject({ x: TABLE_WIDTH + 64, y: 0, table: { name: "table_2" } });
    expect(t.x % GRID).toBe(0);
    expect(t.table.columns).toEqual([
      { id: expect.any(String), name: "id", type: "bigint", pk: true },
    ]);
    const full = parseEr({
      tables: Array.from({ length: MAX_ER_TABLES }, (_, i) => table(`t${i}`, 0, 0, [])),
    });
    expect(addErTable(full)).toBeNull();
    expect(present(addErTable(parseEr({}), ids())).settings.tables[0]).toMatchObject({
      x: 0,
      y: 0,
    });
  });

  it("removes a table or a column with the keys and relations to them", () => {
    const er = shop();
    const noDim = removeErTable(er, "dim");
    expect(noDim.tables.map((t) => t.id)).toEqual(["fact", "product"]);
    expect(noDim.tables[0]?.table.columns[1]?.fk).toBeUndefined();
    expect(noDim.relations.map((r) => r.id)).toEqual(["fk:fact:product_id"]);
    const noKey = removeErColumn(er, "product", "product_pk");
    expect(noKey.relations.map((r) => r.id)).toEqual(["fk:fact:client_id"]);
  });

  it("moves a column up and down, not past the ends", () => {
    const er = shop();
    const down = moveErColumn(er, "fact", "sale_id", 1);
    expect(down.tables[0]?.table.columns.map((c) => c.id).slice(0, 2)).toEqual([
      "client_id",
      "sale_id",
    ]);
    expect(moveErColumn(er, "fact", "sale_id", -1)).toEqual(er);
  });

  it("makes a key of a column dragged onto another table's column", () => {
    const er = shop();
    const next = present(
      connectEr(er, { table: "dim", column: "name" }, { table: "product", column: "product_pk" }),
    );
    expect(next.tables[1]?.table.columns[1]?.fk).toEqual({
      table: "product",
      column: "product_pk",
    });
    expect(
      connectEr(er, { table: "dim", column: "name" }, { table: "dim", column: "dim_id" }),
    ).toBeNull();
    expect(
      connectEr(er, { table: "dim", column: null }, { table: "fact", column: "sale_id" }),
    ).toBeNull();
  });

  it("lays tables out by their relations on the grid, facts on the left", () => {
    const arranged = arrangeEr(shop());
    const x = (id: string) => present(arranged.tables.find((t) => t.id === id)).x;
    expect(x("fact")).toBeLessThan(x("dim"));
    for (const t of arranged.tables) {
      expect(t.x % GRID).toBe(0);
      expect(t.y % GRID).toBe(0);
    }
  });
});

describe("picking", () => {
  it("tabs through tables and the columns they draw, round and back", () => {
    const er = parseEr({ tables: [table("a", 0, 0, [column("a1")]), table("b", 400, 0, [])] });
    const order: (string | null)[][] = [];
    let pick = erTabPick(er, null, false);
    for (let i = 0; i < 4 && pick; i++) {
      order.push([pick.table, pick.column]);
      pick = erTabPick(er, pick, false);
    }
    expect(order).toEqual([
      ["a", null],
      ["a", "a1"],
      ["b", null],
      ["a", null],
    ]);
    expect(erTabPick(er, null, true)).toEqual({ table: "b", column: null });
    expect(erTabPick(parseEr({}), null, false)).toBeNull();
  });

  it("keeps what is picked while it is there", () => {
    const er = shop();
    const pick = { table: "fact", column: "client_id" };
    expect(erKeepPick(er, pick)).toBe(pick);
    expect(erKeepPick(removeErColumn(er, "fact", "client_id"), pick)).toEqual({
      table: "fact",
      column: null,
    });
    expect(erKeepPick(removeErTable(er, "fact"), pick)).toBeNull();
    expect(erKeepPick(er, { table: "x", column: null, relation: "fk:fact:product_id" })).toEqual({
      table: "fact",
      column: "product_id",
      relation: "fk:fact:product_id",
    });
  });

  it("tells a table's relations, from it first", () => {
    const er = shop();
    expect(erTableRelations(er, "fact")).toEqual([
      {
        id: "fk:fact:client_id",
        from: "client_id",
        to: "dim",
        cardinality: "N:1",
        incoming: false,
      },
      {
        id: "fk:fact:product_id",
        from: "product_id",
        to: "product",
        cardinality: "N:1",
        incoming: false,
      },
    ]);
    expect(erTableRelations(er, "dim")).toEqual([
      {
        id: "fk:fact:client_id",
        from: "fact.client_id",
        to: "dim_id",
        cardinality: "N:1",
        incoming: true,
      },
    ]);
    expect(erRelationName(er, present(er.relations[0]))).toBe("client_id → dim");
  });
});

describe("limits", () => {
  it("tells what a model read from text loses", () => {
    const wide = {
      name: "wide",
      columns: Array.from({ length: 205 }, (_, i) => ({ name: `c${i}`, type: "int" })),
    };
    expect(erTruncation({ tables: [wide], relations: [] })).toBe(
      "В таблице «wide» — первые 200 колонок из 205.",
    );
    const many = Array.from({ length: 103 }, (_, i) => ({ name: `t${i}`, columns: [] }));
    expect(erTruncation({ tables: many, relations: [] })).toBe("Взяты первые 100 таблиц из 103.");
    expect(erTruncation({ tables: [wide, wide, ...many], relations: [] })).toBe(
      "Взяты первые 100 таблиц из 105, в 2 таблицах — первые 200 колонок.",
    );
    expect(erTruncation({ tables: [], relations: [] })).toBeNull();
  });
});

describe("the fields' lists", () => {
  it("offers the model's types, most used first, then the usual ones", () => {
    const types = erTypeOptions(shop());
    expect(types.slice(0, 3)).toEqual(["bigint", "text", "numeric(14,2)"]);
    expect(types).toContain("uuid");
    expect(new Set(types).size).toBe(types.length);
  });

  it("offers the model's schemas, then public", () => {
    const model = parseEr({
      tables: [
        table("a", 0, 0, [], { schema: "dm" }),
        table("b", 0, 0, [], { schema: "core" }),
        table("c", 0, 0, []),
      ],
    });
    expect(erSchemaOptions(model)).toEqual(["core", "dm", "public"]);
    expect(
      erSchemaOptions(parseEr({ tables: [table("a", 0, 0, [], { schema: "public" })] })),
    ).toEqual(["public"]);
  });

  it("shows the whole list for an item or nothing, else what holds the words", () => {
    const items = ["bigint", "integer", "numeric(14,2)"];
    expect(matchingOptions(items, "")).toEqual(items);
    expect(matchingOptions(items, "BIGINT")).toEqual(items);
    expect(matchingOptions(items, "int")).toEqual(["bigint", "integer"]);
    expect(matchingOptions(items, "uuid")).toEqual([]);
  });
});
