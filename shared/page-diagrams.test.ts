import { describe, expect, it } from "vitest";
import {
  MAX_PAGE_DIAGRAMS,
  MAX_TEMPLATE_BYTES,
  PAGE_DIAGRAMS_VERSION,
  pageDiagrams,
  storedPageDiagrams,
  templateSummary,
} from "./page-diagrams.ts";

const seq = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "sequence",
  x: 0,
  y: 0,
  width: 600,
  height: 300,
  text: "Последовательность",
  sequence: { participants: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }], items: [] },
  ...extra,
});

describe("pageDiagrams", () => {
  it("names, counts and places each diagram", () => {
    const nodes = [
      { id: "sheet", type: "frame", text: "Контур PROD\nвторая" },
      { id: "inner", type: "frame", text: "Оплата заказа", parent: "sheet" },
      seq("pay", { parent: "inner" }),
      seq("own", { text: "Репликация Postgres", parent: "sheet" }),
      {
        id: "map",
        type: "mindmap",
        text: "Карта мыслей",
        mindmap: {
          root: {
            id: "r",
            text: "Карта работ",
            children: [{ id: "a", text: "A", children: [{ id: "b", text: "B", children: [] }] }],
          },
        },
      },
      {
        id: "starter",
        type: "mindmap",
        text: "Карта мыслей",
        mindmap: { root: { id: "r", text: "Тема", children: [] } },
      },
      { id: "er", type: "datamodel", text: "", er: { tables: [{}, {}] } },
      { id: "block", type: "rect", text: "Сервис" },
    ];
    expect(pageDiagrams(nodes).map(templateSummary)).toEqual([
      { id: "pay", kind: "sequence", name: "Оплата заказа", count: 4, frame: "Контур PROD" },
      { id: "own", kind: "sequence", name: "Репликация Postgres", count: 4, frame: "Контур PROD" },
      { id: "map", kind: "mindmap", name: "Карта работ", count: 3, frame: null },
      { id: "starter", kind: "mindmap", name: "Карта мыслей", count: 1, frame: null },
      { id: "er", kind: "datamodel", name: "Модель данных", count: 2, frame: null },
    ]);
  });

  it("keeps the node as stored, the first of an id, and survives parent cycles", () => {
    const loop = [
      { id: "f1", type: "frame", text: "", parent: "f2" },
      { id: "f2", type: "frame", text: "Второй", parent: "f1" },
    ];
    const first = seq("s", { parent: "f1" });
    const [entry, ...rest] = pageDiagrams([...loop, first, seq("s", { text: "Другая" })]);
    expect(rest).toEqual([]);
    expect(entry?.node).toBe(first);
    expect(entry?.name).toBe("Последовательность");
    expect(entry?.frame).toBe("Второй");
  });

  it("leaves out diagrams too big to copy and stops at the page's cap", () => {
    const big = seq("big", { padding: "x".repeat(MAX_TEMPLATE_BYTES) });
    expect(pageDiagrams([big])).toEqual([]);
    const many = Array.from({ length: MAX_PAGE_DIAGRAMS + 5 }, (_, i) => seq(`s${i}`));
    expect(pageDiagrams(many)).toHaveLength(MAX_PAGE_DIAGRAMS);
  });

  it("is stored at the current version", () => {
    expect(storedPageDiagrams([])).toEqual({ version: PAGE_DIAGRAMS_VERSION, diagrams: [] });
  });
});
