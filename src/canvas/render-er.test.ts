import { Text } from "pixi.js";
import { describe, expect, it } from "vitest";
import { erDrawnColumn, layoutEr, parseEr } from "./er-diagram";
import { ErDrawing } from "./render-er";

const er = parseEr({
  tables: [
    {
      id: "fact",
      x: 0,
      y: 0,
      table: {
        name: "fact_sales",
        schema: "dm",
        columns: [
          { id: "s", name: "sale_id", type: "bigint", pk: true },
          { id: "c", name: "client_id", type: "bigint", fk: { table: "dim", column: "id" } },
        ],
      },
    },
    {
      id: "dim",
      x: 400,
      y: 0,
      table: { name: "dim_client", columns: [{ id: "id", name: "client_id", type: "bigint" }] },
    },
  ],
});

const texts = (drawing: ErDrawing) =>
  drawing.root.children.flatMap((child) =>
    "children" in child ? child.children.filter((c): c is Text => c instanceof Text) : [],
  );

describe("a data model's drawing", () => {
  // Picking a column redraws the boxes, not the words: the same Text objects.
  it("keeps its words' texts across redraws that do not change them", () => {
    const drawing = new ErDrawing();
    drawing.draw(er, layoutEr(er), { x: 0, y: 0 }, 2, null);
    const before = texts(drawing);
    expect(before.map((t) => t.text)).toEqual(
      expect.arrayContaining([
        "fact_sales",
        "dm",
        "sale_id",
        "client_id",
        "PK",
        "FK",
        "dim_client",
      ]),
    );
    const pick = { table: "fact", column: "c" };
    drawing.draw(er, layoutEr(er, undefined, erDrawnColumn(pick)), { x: 32, y: 48 }, 2, pick);
    const after = texts(drawing);
    expect(after).toHaveLength(before.length);
    for (const text of after) expect(before).toContain(text);
    // Words that change are new ones, the rest stay.
    const renamed = parseEr({
      ...er,
      tables: er.tables.map((t) =>
        t.id === "dim" ? { ...t, table: { ...t.table, name: "clients" } } : t,
      ),
    });
    drawing.draw(renamed, layoutEr(renamed), { x: 0, y: 0 }, 2, null);
    const third = texts(drawing);
    expect(third.map((t) => t.text)).toContain("clients");
    expect(third.map((t) => t.text)).not.toContain("dim_client");
    expect(third.filter((t) => before.includes(t))).toHaveLength(before.length - 1);
    drawing.destroy();
  });
});
