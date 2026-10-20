import { describe, expect, it } from "vitest";
import type { StyledNode } from "../canvas/doc";
import { TABLE_WIDTH, tableHeight } from "../canvas/er";
import { DEFAULT_STYLE } from "../canvas/style";
import { dataModel } from "./data-model";
import { detectFormat, isBlockFormat } from "./detect";
import { modelTables, placeTables, readPaste } from "./paste";

const counter = () => {
  let n = 0;
  return () => `id${++n}`;
};

const block = (id: string, text: string): StyledNode =>
  ({
    id,
    type: "rect",
    x: 0,
    y: 0,
    width: 160,
    height: 96,
    style: DEFAULT_STYLE,
    text,
  }) as StyledNode;

const DDL = `CREATE TABLE customers (
  id bigint PRIMARY KEY,
  email text NOT NULL
);

CREATE TABLE orders (
  id bigint PRIMARY KEY,
  customer_id bigint REFERENCES customers (id),
  total numeric(14,2)
);`;

describe("detectFormat", () => {
  it("tells block diagrams from diagram objects and data models", () => {
    expect(detectFormat("flowchart LR\n a-->b")).toBe("mermaid");
    expect(detectFormat("sequenceDiagram\n A->>B: hi")).toBe("sequence");
    expect(detectFormat("%% c\nsequenceDiagram")).toBe("sequence");
    expect(detectFormat("---\ntitle: x\n---\nsequenceDiagram")).toBe("sequence");
    expect(detectFormat("mindmap\n  Тема")).toBe("mindmap");
    expect(detectFormat("erDiagram\n  A ||--o{ B : has")).toBe("er");
    expect(detectFormat(DDL)).toBe("ddl");
    expect(detectFormat("-- схема\nCREATE TABLE t (id int);")).toBe("ddl");
    expect(detectFormat("@startuml\n@enduml")).toBe("plantuml");
    expect(detectFormat("<mxfile></mxfile>")).toBe("drawio");
    expect(detectFormat("Просто слова")).toBeNull();
    expect(detectFormat("SELECT 1;")).toBeNull();
  });

  it("sends only block diagrams to the paste bar", () => {
    expect(isBlockFormat("mermaid")).toBe(true);
    expect(isBlockFormat("plantuml")).toBe(true);
    expect(isBlockFormat("drawio")).toBe(true);
    expect(isBlockFormat("sequence")).toBe(false);
    expect(isBlockFormat("mindmap")).toBe(false);
    expect(isBlockFormat("er")).toBe(false);
    expect(isBlockFormat("ddl")).toBe(false);
  });
});

describe("readPaste", () => {
  it("leaves plain words as text", () => {
    expect(readPaste("Позвонить в банк", [])).toEqual({ kind: "text", failed: null });
  });

  it("leaves block diagrams to the paste bar", () => {
    expect(readPaste("graph TD\n a-->b", [])).toEqual({ kind: "blocks", format: "mermaid" });
  });

  it("reads a sequence, its participants standing for the page's blocks of their names", () => {
    const pasted = readPaste(
      "sequenceDiagram\n  autonumber\n  participant api as Order API\n  Клиент->>api: pay()\n  api-->>Клиент: ok",
      [block("api", "Order API")],
      counter(),
    );
    expect(pasted.kind).toBe("sequence");
    if (pasted.kind !== "sequence") return;
    expect(pasted.sequence.participants.map((p) => [p.name, p.ref])).toEqual([
      ["Order API", "api"],
      ["Клиент", undefined],
    ]);
    expect(pasted.sequence.items.map((item) => item.type)).toEqual(["message", "message"]);
  });

  it("reads a mind map", () => {
    const pasted = readPaste("mindmap\n  root((Тема))\n    Цели\n    Риски", [], counter());
    expect(pasted.kind).toBe("mindmap");
    if (pasted.kind !== "mindmap") return;
    expect(pasted.mindmap.root.text).toBe("Тема");
    expect(pasted.mindmap.root.children.map((child) => child.text)).toEqual(["Цели", "Риски"]);
  });

  it("reads DDL and erDiagram into tables joined by their keys", () => {
    for (const text of [
      DDL,
      "erDiagram\n  customers {\n    bigint id PK\n  }\n  orders {\n    bigint id PK\n    bigint customer_id FK\n  }\n  customers ||--o{ orders : places",
    ]) {
      const pasted = readPaste(text, [], counter());
      expect(pasted.kind).toBe("datamodel");
      if (pasted.kind !== "datamodel") continue;
      const customers = pasted.er.tables.find((table) => table.table.name === "customers");
      const orders = pasted.er.tables.find((table) => table.table.name === "orders");
      const key = orders?.table.columns.find((column) => column.name === "customer_id");
      expect(key?.fk).toEqual({
        table: customers?.id,
        column: customers?.table.columns.find((column) => column.name === "id")?.id,
      });
      // What refers to others stands on their left.
      expect(orders?.x ?? 0).toBeLessThan(customers?.x ?? 0);
    }
  });

  it("tells the first error's line of diagram code that does not read", () => {
    expect(readPaste("sequenceDiagram\n  A->>B: ok\n  это не сообщение\n  alt x", [])).toEqual({
      kind: "text",
      failed: 3,
    });
    expect(readPaste("mindmap\n  root((Тема)\n", [])).toEqual({ kind: "text", failed: 2 });
    expect(readPaste("erDiagram\n  A {\n    int\n  }", [])).toMatchObject({ kind: "text" });
    expect(readPaste("CREATE TABLE t (\n  id bigint,\n  name\n);", [])).toEqual({
      kind: "text",
      failed: 3,
    });
  });
});

describe("a data model as table nodes", () => {
  it("gives tables and columns ids and points foreign keys at them", () => {
    const tables = modelTables(
      dataModel([
        {
          name: "orders",
          schema: "sales",
          columns: [
            { name: "id", type: "bigint", pk: true },
            {
              name: "customer_id",
              type: "bigint",
              fk: { table: "customers", column: "id" },
            },
            { name: "lost_id", type: "int", fk: { table: "nowhere", column: "id" } },
          ],
        },
        { name: "customers", columns: [{ name: "id", type: "bigint", pk: true }] },
      ]),
      counter(),
    );
    expect(tables).toEqual([
      {
        id: "id1",
        table: {
          name: "orders",
          schema: "sales",
          columns: [
            { id: "id3", name: "id", type: "bigint", pk: true },
            { id: "id4", name: "customer_id", type: "bigint", fk: { table: "id2", column: "id6" } },
            { id: "id5", name: "lost_id", type: "int" },
          ],
        },
      },
      {
        id: "id2",
        table: {
          name: "customers",
          columns: [{ id: "id6", name: "id", type: "bigint", pk: true }],
        },
      },
    ]);
  });

  it("lays the tables out from the top-left, sized as the canvas draws them", () => {
    const tables = modelTables(
      dataModel([
        { name: "a", columns: [{ name: "b_id", type: "int", fk: { table: "b", column: "id" } }] },
        { name: "b", columns: [{ name: "id", type: "int", pk: true }] },
      ]),
      counter(),
    );
    const { tables: placed, width, height } = placeTables(tables);
    expect(Math.min(...placed.map((table) => table.x))).toBe(0);
    expect(Math.min(...placed.map((table) => table.y))).toBe(0);
    for (const table of placed) {
      expect(table.width).toBe(TABLE_WIDTH);
      expect(table.height).toBe(tableHeight(table.table));
    }
    expect(width).toBeGreaterThan(2 * TABLE_WIDTH);
    expect(height).toBeGreaterThan(0);
  });
});
