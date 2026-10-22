import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { DATAMODEL_NAME, DATAMODEL_PAD, tablesIntoDataModels } from "./datamodel.ts";
import { pageDoc, pageNodes } from "./page-doc.ts";
import { type MigrationStep, migratePage, pageSchema } from "./page-schema.ts";
import { uuidV5 } from "./uuid-v5.ts";

const step: MigrationStep = { to: 1, name: "tables into data models", run: tablesIntoDataModels };
// The same conversion twice in a row (the second finds nothing to do).
const twice: MigrationStep[] = [step, { ...step, to: 2 }];

const frame = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "frame",
  x: 0,
  y: 0,
  width: 1200,
  height: 800,
  text: id,
  ...extra,
});
const column = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: id,
  type: "bigint",
  ...extra,
});
const table = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id,
  type: "table",
  x,
  y,
  width: 240,
  height: 82,
  text: id,
  style: { fill: "#ffffff" },
  table: { name: id, columns: [column(`${id}.id`, { pk: true })] },
  ...extra,
});
const line = (id: string, start: string, end: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "line",
  x1: 0,
  y1: 0,
  x2: 100,
  y2: 100,
  text: "",
  startBinding: { nodeId: start, side: "right", order: 1, port: "p1" },
  endBinding: { nodeId: end, side: null },
  ...extra,
});

// The id the step gives the object of a holder (page-schema.ts' namespace).
const modelId = (holder: string) =>
  uuidV5(`1/${holder}/datamodel`, "0b6f3c1e-2f0d-5a5e-9c3b-5c7d1e2a4f60");

function converted(nodes: Record<string, unknown>[], steps: MigrationStep[] = [step]) {
  const doc = pageDoc(nodes, 0);
  migratePage(doc, { steps });
  const list = pageNodes(doc);
  doc.destroy();
  return { list, byId: new Map(list.map((node) => [node.id, node])) };
}

describe("tables into data models", () => {
  it("makes the tables of a sheet one object, where the first table was", () => {
    const { list, byId } = converted([
      frame("sheet"),
      { id: "note", type: "rect", x: 900, y: 40, width: 96, height: 48, parent: "sheet" },
      table("users", 96, 128, {
        parent: "sheet",
        table: { name: "users", collapsed: true, columns: [column("users.id", { pk: true })] },
      }),
      { id: "box", type: "rect", x: 0, y: 0, width: 32, height: 32, parent: "sheet" },
      table("posts", 432, 64, {
        parent: "sheet",
        width: 288,
        height: 130,
        table: {
          name: "posts",
          schema: "blog",
          shown: 2,
          columns: [
            column("posts.id", { pk: true }),
            column("posts.user", { fk: { table: "users", column: "users.id" } }),
          ],
        },
      }),
    ]);
    const id = modelId("sheet");
    expect(list.map((node) => node.id)).toEqual(["sheet", "note", id, "box"]);
    expect(byId.get(id)).toEqual({
      id,
      type: "datamodel",
      x: 96 - DATAMODEL_PAD,
      y: 64 - DATAMODEL_PAD,
      width: 432 + 288 - 96 + 2 * DATAMODEL_PAD,
      height: 128 + 82 - 64 + 2 * DATAMODEL_PAD,
      parent: "sheet",
      text: DATAMODEL_NAME,
      er: {
        tables: [
          {
            id: "users",
            x: 0,
            y: 64,
            width: 240,
            table: { name: "users", collapsed: true, columns: [column("users.id", { pk: true })] },
          },
          {
            id: "posts",
            x: 336,
            y: 0,
            width: 288,
            table: {
              name: "posts",
              schema: "blog",
              shown: 2,
              columns: [
                column("posts.id", { pk: true }),
                column("posts.user", { fk: { table: "users", column: "users.id" } }),
              ],
            },
          },
        ],
        relations: [],
        notation: "crow",
        showTypes: true,
        keysOnly: false,
      },
    });
  });

  it("gives every sheet (its top-level frame) and the page an object of their own", () => {
    const { list } = converted([
      frame("a"),
      frame("inner", { parent: "a", x: 100, y: 100, width: 400, height: 300 }),
      frame("b", { x: 2000 }),
      table("t1", 128, 128, { parent: "inner" }),
      table("t2", 2100, 100, { parent: "b" }),
      table("t3", -800, 0),
      table("t4", 600, 600, { parent: "a" }),
    ]);
    const models = list.filter((node) => node.type === "datamodel");
    expect(models.map((node) => [node.id, node.parent])).toEqual([
      [modelId("a"), "a"],
      [modelId("b"), "b"],
      [modelId("page"), undefined],
    ]);
    const tablesOf = (node: Record<string, unknown>) =>
      (node.er as { tables: { id: string }[] }).tables.map((t) => t.id);
    expect(models.map(tablesOf)).toEqual([["t1", "t4"], ["t2"], ["t3"]]);
    expect(list.some((node) => node.type === "table")).toBe(false);
  });

  // A key into another sheet's tables would point out of the object: the
  // column stays, a plain one.
  it("drops foreign keys to tables of another holder, and to missing columns", () => {
    const { byId } = converted([
      frame("a"),
      frame("b", { x: 2000 }),
      table("users", 2100, 100, { parent: "b" }),
      table("posts", 96, 96, {
        parent: "a",
        table: {
          name: "posts",
          columns: [
            column("cross", { fk: { table: "users", column: "users.id" } }),
            column("gone", { fk: { table: "posts", column: "nowhere" } }),
            column("self", { fk: { table: "posts", column: "cross" } }),
          ],
        },
      }),
    ]);
    const er = byId.get(modelId("a"))?.er as { tables: { table: { columns: unknown[] } }[] };
    expect(er.tables[0]?.table.columns).toEqual([
      column("cross"),
      column("gone"),
      column("self", { fk: { table: "posts", column: "cross" } }),
    ]);
  });

  it("binds lines to the object; a line between its own tables becomes its relation", () => {
    const { list, byId } = converted([
      frame("sheet"),
      table("users", 96, 96, { parent: "sheet" }),
      table("posts", 496, 96, { parent: "sheet" }),
      { id: "api", type: "rect", x: 900, y: 96, width: 96, height: 48, parent: "sheet" },
      line("toApi", "users", "api", { text: "reads" }),
      line("fromApi", "api", "posts"),
      line("inside", "posts", "users", { text: " writes " }),
      line("loop", "users", "users"),
    ]);
    const id = modelId("sheet");
    expect(byId.get("toApi")).toMatchObject({
      startBinding: { nodeId: id, side: null },
      endBinding: { nodeId: "api", side: null },
      text: "reads",
    });
    expect(byId.get("toApi")?.startBinding).toEqual({ nodeId: id, side: null });
    expect(byId.get("fromApi")?.endBinding).toEqual({ nodeId: id, side: null });
    expect(byId.has("inside")).toBe(false);
    expect(byId.has("loop")).toBe(false);
    expect((byId.get(id)?.er as { relations: unknown[] } | undefined)?.relations).toEqual([
      {
        id: uuidV5("1/inside/relation", "0b6f3c1e-2f0d-5a5e-9c3b-5c7d1e2a4f60"),
        from: { table: "posts" },
        to: { table: "users" },
        cardinality: "n:1",
        label: "writes",
      },
    ]);
    expect(list.map((node) => node.id)).toEqual(["sheet", id, "api", "toApi", "fromApi"]);
  });

  it("points stickers and callouts about a table at the object", () => {
    const { byId } = converted([
      table("users", 96, 96),
      {
        id: "s",
        type: "sticker",
        x: 0,
        y: 0,
        width: 160,
        height: 120,
        note: { attached: "users" },
      },
      {
        id: "c",
        type: "callout",
        x: 0,
        y: 0,
        width: 160,
        height: 60,
        callout: { target: "users" },
      },
    ]);
    expect(byId.get("s")?.note).toEqual({ attached: modelId("page") });
    expect(byId.get("c")?.callout).toEqual({ target: modelId("page") });
  });

  it("reads what older versions wrote: no settings, odd columns, a broken box, cycles", () => {
    const { list } = converted([
      frame("x", { parent: "y" }),
      frame("y", { parent: "x" }),
      table("bare", 0, 0, { table: undefined, parent: "x" }),
      table("odd", 300, 0, { table: { name: "odd", columns: "none" }, parent: "x" }),
      table("broken", 0, 0, { width: Number.NaN }),
      line("l", "broken", "bare"),
    ]);
    expect(list.map((node) => node.type)).toEqual(["frame", "frame", "datamodel", "line"]);
    const model = list[2] as { er: { tables: { id: string; table: unknown }[] }; parent: string };
    expect(model.er.tables).toEqual([
      { id: "bare", x: 0, y: 0, width: 240, table: { columns: [] } },
      { id: "odd", x: 300, y: 0, width: 240, table: { name: "odd", columns: [] } },
    ]);
    // A line from a table that was never drawn stays as it was there.
    expect(list[3]).toMatchObject({ startBinding: { nodeId: "broken" } });
  });

  it("does nothing the second time, and nothing to a page without tables", () => {
    const nodes = [frame("sheet"), table("a", 96, 96, { parent: "sheet" }), line("l", "a", "a")];
    expect(converted(nodes, twice).list).toEqual(converted(nodes).list);
    const plain = [frame("sheet"), { id: "r", type: "rect", x: 0, y: 0, width: 9, height: 9 }];
    expect(converted(plain).list).toEqual(plain);
  });

  it("gives the same page on two replicas converting at once", () => {
    const stored = pageDoc(
      [
        frame("sheet"),
        table("users", 96, 96, { parent: "sheet" }),
        table("posts", 496, 96, { parent: "sheet" }),
        line("inside", "posts", "users"),
        { id: "api", type: "rect", x: 900, y: 96, width: 96, height: 48 },
        line("out", "api", "posts"),
      ],
      0,
    );
    const replica = () => {
      const copy = new Y.Doc();
      Y.applyUpdate(copy, Y.encodeStateAsUpdate(stored));
      return copy;
    };
    const [a, b] = [replica(), replica()];
    migratePage(a, { steps: [step] });
    migratePage(b, { steps: [step] });
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(pageNodes(a)).toEqual(pageNodes(b));
    expect(pageSchema(a)).toBe(1);
    const alone = converted([...pageNodes(stored)]).list;
    expect(pageNodes(a)).toEqual(alone);
    for (const doc of [stored, a, b]) doc.destroy();
  });
});
