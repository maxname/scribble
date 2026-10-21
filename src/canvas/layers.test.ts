import { describe, expect, it } from "vitest";
import type { StyledNode } from "./doc";
import { parseEr } from "./er-diagram";
import { diagramRows, layerName, layerRows, pageTree, revealSelection } from "./layers";
import { DEFAULT_STYLE } from "./style";

const shape = (
  id: string,
  type: "rect" | "frame",
  x: number,
  y: number,
  size: number,
  extra: Partial<StyledNode> = {},
): StyledNode =>
  ({
    id,
    type,
    x,
    y,
    width: size,
    height: size,
    style: DEFAULT_STYLE,
    text: "",
    ...extra,
  }) as StyledNode;

const line = (id: string, from: string, to: string): StyledNode =>
  ({
    id,
    type: "line",
    x1: 9999,
    y1: 9999,
    x2: 9999,
    y2: 9999,
    startBinding: { nodeId: from, side: null },
    endBinding: { nodeId: to, side: null },
    style: DEFAULT_STYLE,
    text: "",
  }) as StyledNode;

describe("layerRows", () => {
  const nodes = [
    shape("f", "frame", 0, 0, 400, { text: "Контур PROD\nвторая строка" }),
    shape("a", "rect", 16, 16, 64, { parent: "f", text: "API" }),
    shape("b", "rect", 200, 16, 64, { parent: "f" }),
    line("l", "a", "b"),
    shape("c", "rect", 600, 0, 64),
  ];

  it("lists topmost first, frame content indented under the frame", () => {
    const rows = layerRows(nodes, pageTree(nodes));
    expect(rows.map((row) => [row.id, row.depth])).toEqual([
      ["c", 0],
      ["f", 0],
      ["l", 1],
      ["b", 1],
      ["a", 1],
    ]);
    expect(rows.find((row) => row.id === "f")).toMatchObject({ name: "Контур PROD", count: 3 });
  });

  it("hides the content of folded frames", () => {
    expect(layerRows(nodes, pageTree(nodes), new Set()).map((row) => row.id)).toEqual(["c", "f"]);
    expect(layerRows(nodes, pageTree(nodes), new Set(["f"]))).toHaveLength(5);
  });

  it("unfolds the frames holding the selection", () => {
    expect(revealSelection(nodes, pageTree(nodes), ["l", "c"])).toEqual({
      open: ["f"],
      target: "l",
    });
    expect(revealSelection(nodes, pageTree(nodes), ["gone"])).toEqual({ open: [], target: null });
  });

  it("names unlabelled nodes by type", () => {
    expect(layerName(nodes[2] as StyledNode)).toBe("Прямоугольник");
    expect(layerName(nodes[3] as StyledNode)).toBe("Линия");
    expect(layerName(nodes[1] as StyledNode)).toBe("API");
  });
});

describe("layerRows with groups", () => {
  const etl = { id: "g", name: "ETL" };
  const inner = { id: "h", name: "БД" };
  const nodes = [
    shape("a", "rect", 0, 0, 32, { text: "Nginx" }),
    shape("b", "rect", 0, 64, 32, { text: "Airflow", groups: [etl] }),
    shape("c", "rect", 0, 128, 32, { text: "Postgres", groups: [etl, inner] }),
    shape("d", "rect", 0, 192, 32, { text: "ClickHouse", groups: [etl, inner] }),
    shape("e", "rect", 0, 256, 32, { text: "BI" }),
  ];

  it("shows groups at their topmost member with their members inside", () => {
    const rows = layerRows(nodes, pageTree(nodes));
    expect(rows.map((row) => [row.name, row.depth, row.count])).toEqual([
      ["BI", 0, 0],
      ["ETL", 0, 2],
      ["БД", 1, 2],
      ["ClickHouse", 2, 0],
      ["Postgres", 2, 0],
      ["Airflow", 1, 0],
      ["Nginx", 0, 0],
    ]);
    expect(rows[1]).toMatchObject({ type: "group", members: ["b", "c", "d"], groups: [] });
    expect(rows[3]?.groups).toEqual(["g", "h"]);
  });

  it("folds groups", () => {
    const rows = layerRows(nodes, pageTree(nodes), new Set());
    expect(rows.map((row) => row.name)).toEqual(["BI", "ETL", "Nginx"]);
    expect(layerRows(nodes, pageTree(nodes), new Set(["g"])).map((row) => row.name)).toEqual([
      "BI",
      "ETL",
      "БД",
      "Airflow",
      "Nginx",
    ]);
  });

  it("unfolds the groups holding the selection, not a group selected whole", () => {
    const tree = pageTree(nodes);
    expect(revealSelection(nodes, tree, ["c"])).toEqual({ open: ["g", "h"], target: "c" });
    expect(revealSelection(nodes, tree, ["c", "d"])).toEqual({ open: ["g"], target: "h" });
    expect(revealSelection(nodes, tree, ["b", "c", "d"])).toEqual({ open: [], target: "g" });
  });
});

describe("diagramRows", () => {
  it("lists a sequence's participants (names from their blocks) and numbered messages", () => {
    const block = shape("b", "rect", 0, 0, 96, { text: "Postgres Pro" });
    const diagram = {
      ...shape("q", "rect", 200, 0, 300),
      type: "sequence",
      sequence: {
        participants: [
          { id: "u", name: "Клиент", kind: "actor", tone: "orange" },
          { id: "p", name: "Postgres", kind: "database", tone: "blue", ref: "b" },
        ],
        items: [
          { type: "message", id: "m1", from: "u", to: "p", text: "SELECT", kind: "sync" },
          { type: "note", id: "n1", over: "u", text: "заметка" },
          { type: "message", id: "m2", from: "p", to: "u", text: "", kind: "reply" },
        ],
      },
    } as StyledNode;
    const rows = diagramRows(diagram, [block, diagram]);
    expect(rows.map((row) => [row.name, row.depth, row.count])).toEqual([
      ["Участники", 0, 2],
      ["Клиент", 1, 0],
      ["Postgres Pro", 1, 0],
      ["Сообщения", 0, 2],
      ["1 · SELECT", 1, 0],
      ["2 · сообщение", 1, 0],
    ]);
    expect(rows.map((row) => row.pick)).toEqual([
      null,
      { participant: "u" },
      { participant: "p" },
      null,
      { item: "m1" },
      { item: "m2" },
    ]);
  });

  it("leaves the numbers out when the diagram has none", () => {
    const diagram = {
      ...shape("q", "rect", 0, 0, 300),
      type: "sequence",
      sequence: {
        participants: [{ id: "u", name: "Клиент", kind: "actor", tone: "orange" }],
        items: [{ type: "message", id: "m1", from: "u", to: "u", text: "шаг()", kind: "sync" }],
        numbered: false,
      },
    } as StyledNode;
    expect(diagramRows(diagram, [diagram]).at(-1)?.name).toBe("шаг()");
  });

  it("lists a map's tree, folded branches folded", () => {
    const diagram = {
      ...shape("m", "rect", 0, 0, 300),
      type: "mindmap",
      mindmap: {
        root: {
          id: "r",
          text: "Тема",
          children: [
            { id: "a", text: "Цели", children: [{ id: "a1", text: "Рост", children: [] }] },
            {
              id: "b",
              text: "",
              collapsed: true,
              children: [{ id: "b1", text: "Скрыто", children: [] }],
            },
          ],
        },
      },
    } as StyledNode;
    expect(
      diagramRows(diagram, [diagram]).map((row) => [row.name, row.depth, row.count, row.pick]),
    ).toEqual([
      ["Тема", 0, 2, { node: "r" }],
      ["Цели", 1, 1, { node: "a" }],
      ["Рост", 2, 0, { node: "a1" }],
      ["Без названия", 1, 1, { node: "b" }],
    ]);
  });

  it("lists a data model's tables with their column counts, then «Связи»", () => {
    const er = parseEr({
      tables: [
        {
          id: "fact",
          table: {
            name: "fact_sales",
            columns: [
              { id: "s", name: "sale_id" },
              { id: "c", name: "client_id", fk: { table: "dim", column: "id" } },
            ],
          },
        },
        { id: "dim", table: { name: "dim_client", columns: [{ id: "id", name: "client_id" }] } },
      ],
      relations: [
        { id: "loose", from: { table: "dim" }, to: { table: "fact" }, cardinality: "n:n" },
      ],
    });
    const diagram = { ...shape("m", "rect", 0, 0, 300), type: "datamodel", er } as StyledNode;
    expect(
      diagramRows(diagram, [diagram]).map((row) => [row.name, row.depth, row.count, row.pick]),
    ).toEqual([
      ["fact_sales", 0, 2, { table: "fact" }],
      ["dim_client", 0, 1, { table: "dim" }],
      ["Связи", 0, 2, null],
      ["dim_client → fact_sales", 1, 0, { relation: "loose" }],
      ["client_id → dim_client", 1, 0, { relation: "fk:fact:c" }],
    ]);
  });
});
