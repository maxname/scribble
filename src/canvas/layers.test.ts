import { describe, expect, it } from "vitest";
import type { StyledNode } from "./doc";
import { parseEr } from "./er-diagram";
import {
  diagramCount,
  diagramRows,
  foldIdLives,
  layerName,
  layerRows,
  pageTree,
  revealSelection,
  sheetPartRow,
  shownParts,
} from "./layers";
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

  it("lists in reading order, frame content indented, lines last in a folder", () => {
    const rows = layerRows(nodes, pageTree(nodes));
    expect(rows.map((row) => [row.id, row.depth, row.name])).toEqual([
      ["f", 0, "Контур PROD"],
      ["a", 1, "API"],
      ["b", 1, "Прямоугольник"],
      ["lines:f", 1, "Линии"],
      ["l", 2, "API → Прямоугольник"],
      ["c", 0, "Прямоугольник"],
    ]);
    // A frame counts its units, not its lines (they have the folder).
    expect(rows[0]).toMatchObject({ count: 2, foldable: true });
    expect(rows[3]).toMatchObject({ type: "lines", count: 1, members: ["l"], foldable: true });
    expect(rows[4]).toMatchObject({ folder: "lines:f" });
  });

  it("hides the content of folded frames and folders", () => {
    expect(layerRows(nodes, pageTree(nodes), new Set()).map((row) => row.id)).toEqual(["f", "c"]);
    expect(layerRows(nodes, pageTree(nodes), new Set(["f"])).map((row) => row.id)).toEqual([
      "f",
      "a",
      "b",
      "lines:f",
      "c",
    ]);
    expect(layerRows(nodes, pageTree(nodes), new Set(["f", "lines:f"]))).toHaveLength(6);
  });

  it("reads a grid row by row, a few pixels off a row still on it", () => {
    const grid = [
      shape("d", "frame", 500, 504, 400, { text: "4" }),
      shape("c", "frame", 0, 500, 400, { text: "3" }),
      shape("b", "frame", 500, 8, 400, { text: "2" }),
      shape("a", "frame", 0, 0, 400, { text: "1" }),
    ];
    expect(layerRows(grid, pageTree(grid)).map((row) => row.name)).toEqual(["1", "2", "3", "4"]);
  });

  it("unfolds the frames and the folder holding the selection", () => {
    expect(revealSelection(nodes, pageTree(nodes), ["l", "c"])).toEqual({
      open: ["lines:f", "f"],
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

describe("lines in the outline", () => {
  const kafka = shape("k", "rect", 0, 0, 64, { text: "Kafka" });
  // Containers on the page: twins on one sheet.
  const prod = {
    ...shape("p", "rect", 0, 200, 400, { text: "PROD · Продуктивный контур" }),
    type: "container",
  } as StyledNode;
  const dev = {
    ...shape("d", "rect", 500, 200, 400, { text: "DEV · Контур разработки" }),
    type: "container",
  } as StyledNode;
  const nginxProd = shape("np", "rect", 16, 216, 64, { parent: "p", text: "Nginx" });
  const nginxDev = shape("nd", "rect", 516, 216, 64, { parent: "d", text: "Nginx" });
  const billing = shape("b", "rect", 200, 0, 64, { text: "billing" });
  const nodes = [kafka, prod, dev, nginxProd, nginxDev, billing];
  const names = (extra: StyledNode[]) => {
    const all = [...nodes, ...extra];
    return layerRows(all, pageTree(all)).filter((row) => row.depth === 0 || row.type === "line");
  };

  it("names a line by its label, else by its ends, a twin's with its frame", () => {
    const labelled = { ...line("x", "k", "b"), text: "события\nвторая" } as StyledNode;
    const rows = names([labelled, line("y", "k", "np"), line("z", "nd", "b")]);
    expect(rows.filter((row) => row.type === "line").map((row) => row.name)).toEqual([
      "события",
      "Kafka → Nginx (PROD)",
      "Nginx (DEV) → billing",
    ]);
  });

  it("names a loose end «…»", () => {
    const loose = { ...line("x", "k", "b"), endBinding: undefined } as StyledNode;
    expect(names([loose]).find((row) => row.id === "x")?.name).toBe("Kafka → …");
  });

  it("calls a folder «Связи» when its lines share a block, «Пучок · X» for one bundle", () => {
    const fan = [line("x", "k", "b"), line("y", "k", "np"), line("z", "k", "nd")];
    expect(names(fan).find((row) => row.type === "lines")?.name).toBe("Связи");
    const bundled = fan.map((link) => ({ ...link, bundle: "k" }) as StyledNode);
    expect(names(bundled).find((row) => row.type === "lines")).toMatchObject({
      name: "Пучок · Kafka",
      count: 3,
    });
    const apart = [line("x", "k", "b"), line("y", "np", "nd")];
    expect(names(apart).find((row) => row.type === "lines")?.name).toBe("Линии");
  });
});

describe("foldIdLives", () => {
  const nodes = [
    shape("f", "frame", 0, 0, 400),
    shape("a", "rect", 0, 0, 32, { groups: [{ id: "g", name: "G" }] }),
  ];
  it("keeps nodes, groups, folders of live levels and parts of live diagrams", () => {
    const lives = foldIdLives(nodes);
    expect(["f", "g", "lines:page", "lines:f", "lines:g", "f:participants"].every(lives)).toBe(
      true,
    );
    expect(["gone", "lines:gone", "gone:messages"].some(lives)).toBe(false);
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

  it("shows groups where their members read, with their members inside", () => {
    const rows = layerRows(nodes, pageTree(nodes));
    expect(rows.map((row) => [row.name, row.depth, row.count])).toEqual([
      ["Nginx", 0, 0],
      ["ETL", 0, 2],
      ["Airflow", 1, 0],
      ["БД", 1, 2],
      ["Postgres", 2, 0],
      ["ClickHouse", 2, 0],
      ["BI", 0, 0],
    ]);
    expect(rows[1]).toMatchObject({ type: "group", members: ["b", "c", "d"], groups: [] });
    expect(rows[4]?.groups).toEqual(["g", "h"]);
  });

  it("folds groups", () => {
    const rows = layerRows(nodes, pageTree(nodes), new Set());
    expect(rows.map((row) => row.name)).toEqual(["Nginx", "ETL", "BI"]);
    expect(layerRows(nodes, pageTree(nodes), new Set(["g"])).map((row) => row.name)).toEqual([
      "Nginx",
      "ETL",
      "Airflow",
      "БД",
      "BI",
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

  it("leaves empty groups out", () => {
    const diagram = {
      ...shape("q", "rect", 0, 0, 300),
      type: "sequence",
      sequence: { participants: [], items: [] },
    } as StyledNode;
    expect(diagramRows(diagram, [diagram])).toEqual([]);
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

describe("diagrams in the outline", () => {
  const sequence = {
    ...shape("q", "rect", 0, 0, 300),
    type: "sequence",
    sequence: {
      participants: [
        { id: "u", name: "Клиент", kind: "actor", tone: "orange" },
        { id: "s", name: "API", kind: "service", tone: "blue" },
      ],
      items: [
        { type: "message", id: "m1", from: "u", to: "s", text: "pay()", kind: "sync" },
        { type: "note", id: "n1", over: "u", text: "заметка" },
      ],
    },
  } as StyledNode;
  const map = {
    ...shape("m", "rect", 0, 400, 300),
    type: "mindmap",
    mindmap: {
      root: {
        id: "r",
        text: "Тема",
        children: [
          { id: "a", text: "Цели", children: [{ id: "a1", text: "Рост", children: [] }] },
          { id: "b", text: "Сроки", children: [] },
        ],
      },
    },
  } as StyledNode;

  it("counts participants and messages, a map's nodes under its centre", () => {
    expect(diagramCount(sequence)).toBe(3);
    expect(diagramCount(map)).toBe(3);
    const rows = layerRows([sequence, map], pageTree([sequence, map]));
    expect(rows.map((row) => [row.name, row.count, row.foldable])).toEqual([
      ["Последовательность", 3, true],
      ["Карта мыслей", 3, true],
    ]);
  });

  it("shows sequence headings and a map's centre unfolded, the rest folded", () => {
    const none = () => false;
    expect(shownParts(diagramRows(sequence, [sequence]), none, null).map((p) => p.name)).toEqual([
      "Участники",
      "Клиент",
      "API",
      "Сообщения",
      "1 · pay()",
    ]);
    const parts = diagramRows(map, [map]);
    expect(shownParts(parts, none, null).map((p) => [p.name, p.foldable, p.unfolded])).toEqual([
      ["Тема", true, true],
      ["Цели", true, false],
      ["Сроки", false, false],
    ]);
    // Toggled: the centre folds, a branch unfolds.
    expect(shownParts(parts, (key) => key === "r", null).map((p) => p.name)).toEqual(["Тема"]);
    expect(shownParts(parts, (key) => key === "a", null).map((p) => p.name)).toEqual([
      "Тема",
      "Цели",
      "Рост",
      "Сроки",
    ]);
    // The picked part's rows above are unfolded whatever was toggled, the
    // picked one too unless it was folded.
    expect(shownParts(parts, (key) => key === "r", "a1").map((p) => p.name)).toContain("Рост");
    expect(shownParts(parts, none, "a").map((p) => p.name)).toContain("Рост");
    expect(shownParts(parts, (key) => key === "a", "a").map((p) => p.name)).not.toContain("Рост");
  });
});

describe("lines in containers", () => {
  const nodes = [
    shape("f", "frame", 0, 0, 800, { text: "Лист" }),
    { ...shape("c", "rect", 16, 16, 400, { parent: "f", text: "Контур" }), type: "container" },
    shape("a", "rect", 32, 32, 64, { parent: "c", text: "A" }),
    shape("b", "rect", 32, 200, 64, { parent: "c", text: "B" }),
    shape("d", "rect", 500, 32, 64, { parent: "f", text: "D" }),
    line("ab", "a", "b"),
    line("ad", "a", "d"),
  ] as StyledNode[];

  it("lists them with the sheet's lines, the container listing none", () => {
    const rows = layerRows(nodes, pageTree(nodes));
    expect(rows.map((row) => [row.name, row.depth])).toEqual([
      ["Лист", 0],
      ["Контур", 1],
      ["A", 2],
      ["B", 2],
      ["D", 1],
      ["Связи", 1],
      ["A → D", 2],
      ["A → B", 2],
    ]);
    expect(rows[1]?.count).toBe(2);
    expect(revealSelection(nodes, pageTree(nodes), ["ab"]).open).toEqual(["lines:f", "c", "f"]);
  });
});

describe("sheet parts and whole folders", () => {
  const nodes = [
    shape("f", "frame", 0, 0, 400, {
      text: "Лист",
      legend: { corner: "left" },
      stamp: { corner: "right" },
    } as Partial<StyledNode>),
    shape("a", "rect", 16, 16, 64, { parent: "f" }),
    shape("b", "rect", 200, 16, 64, { parent: "f" }),
    shape("c", "rect", 200, 200, 64, { parent: "f" }),
    line("l1", "a", "b"),
    line("l2", "a", "c"),
  ];

  it("lists a sheet's legend and stamp after its content", () => {
    const rows = layerRows(nodes, pageTree(nodes));
    expect(rows.slice(-2)).toMatchObject([
      { id: sheetPartRow("f", "legend"), type: "legend", name: "Легенда", depth: 1, frame: "f" },
      { id: sheetPartRow("f", "stamp"), type: "stamp", name: "Штамп", depth: 1, frame: "f" },
    ]);
    const bare = [shape("g", "frame", 0, 0, 100, { text: "Пустой" })];
    expect(layerRows(bare, pageTree(bare))).toMatchObject([{ id: "g", foldable: false }]);
  });

  it("keeps a folder folded when all its lines, and only they, are selected", () => {
    const tree = pageTree(nodes);
    expect(revealSelection(nodes, tree, ["l1", "l2"])).toEqual({
      open: ["f"],
      target: "lines:f",
    });
    expect(revealSelection(nodes, tree, ["l1"]).open).toContain("lines:f");
    expect(revealSelection(nodes, tree, ["l1", "l2", "a"]).open).toContain("lines:f");
  });
});
