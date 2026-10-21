import { describe, expect, it } from "vitest";
import type { StyledNode } from "../canvas/doc";
import { MAX_ER_TABLES } from "../canvas/er-diagram";
import { DEFAULT_STYLE } from "../canvas/style";
import { detectFormat, isBlockFormat } from "./detect";
import { readPaste } from "./paste";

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

describe("a pasted data model", () => {
  it("is one object, and tells what the limits leave out", () => {
    const text = (count: number) =>
      Array.from({ length: count }, (_, i) => `CREATE TABLE t${i} (id bigint PRIMARY KEY);`).join(
        "\n",
      );
    const few = readPaste(text(3), [], counter());
    expect(few).toMatchObject({ kind: "datamodel", notice: null });
    const many = readPaste(text(MAX_ER_TABLES + 1), [], counter());
    expect(many.kind).toBe("datamodel");
    if (many.kind !== "datamodel") return;
    expect(many.er.tables).toHaveLength(MAX_ER_TABLES);
    expect(many.notice).toBe(`Взяты первые ${MAX_ER_TABLES} таблиц из ${MAX_ER_TABLES + 1}.`);
  });
});
