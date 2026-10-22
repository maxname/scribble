import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { parseContainer } from "./container";
import { addNode, readNodes } from "./doc";
import { frameTree } from "./frames";
import {
  gatherLegend,
  LEGEND_SECTIONS,
  legendCaption,
  legendPanelRows,
  legendRows,
  parseLegend,
  repeatedLegend,
  rowsLabel,
} from "./legend";
import { LINE_KIND_INFO } from "./line-kinds";

function page() {
  const doc = new Y.Doc();
  const box = (x: number, y: number) => ({ x, y, width: 100, height: 60 });
  addNode(
    doc,
    {
      type: "frame",
      ...box(0, 0),
      width: 1000,
      height: 800,
      text: "Лист",
      legend: { corner: "left" },
    },
    "sheet",
  );
  // Two blue containers, one in the other.
  const blue = { color: "#7fa0da", ownColor: true };
  addNode(
    doc,
    {
      type: "container",
      ...box(10, 10),
      parent: "sheet",
      text: "DEV · разработка",
      container: parseContainer(blue),
    },
    "dev",
  );
  addNode(
    doc,
    {
      type: "container",
      ...box(300, 10),
      parent: "dev",
      text: "DEV 2",
      container: parseContainer({ ...blue, border: "dashed" }),
    },
    "dev2",
  );
  // A green one without fill or border, and a frame (no longer a contour).
  addNode(
    doc,
    {
      type: "container",
      ...box(600, 10),
      parent: "sheet",
      text: "Данные",
      container: parseContainer({ color: "#6fb08c", ownColor: true, fill: false, border: "none" }),
    },
    "data",
  );
  addNode(doc, { type: "frame", ...box(600, 300), parent: "sheet", text: "Вложенный" }, "inner");
  addNode(
    doc,
    {
      type: "rect",
      ...box(20, 20),
      parent: "dev",
      style: { fillColor: "#fcf3d2", strokeColor: "#d2ae3c" },
    },
    "a",
  );
  addNode(doc, { type: "rect", ...box(320, 20), parent: "dev2" }, "b");
  for (const [id, kind] of [
    ["l1", "async"],
    ["l2", "async"],
    ["l3", "sync"],
  ] as const) {
    addNode(
      doc,
      {
        type: "line",
        x1: 20,
        y1: 20,
        x2: 320,
        y2: 20,
        startBinding: { nodeId: "a", side: null },
        endBinding: { nodeId: "b", side: null },
        style: LINE_KIND_INFO[kind].style,
      },
      id,
    );
  }
  // Another sheet with nothing on it.
  addNode(doc, { type: "frame", ...box(1200, 0), text: "Пустой" }, "empty");
  const nodes = readNodes(doc);
  return { nodes, tree: frameTree(nodes) };
}

describe("legend", () => {
  it("gathers the frame's contours by colour, the kinds of its lines and its named styles", () => {
    const { nodes, tree } = page();
    const preset = {
      id: "p1",
      name: "Витрины данных",
      style: { fillColor: "#fcf3d2", strokeColor: "#d2ae3c" },
    };
    const rows = gatherLegend("sheet", nodes, tree, [preset]);
    expect(rows.map((row) => [row.section, row.label, row.count])).toEqual([
      ["contours", "DEV · разработка", 2],
      ["contours", "Данные", 1],
      ["links", "Синхронный вызов", 1],
      ["links", "Событие", 2],
      ["elements", "Витрины данных", 1],
    ]);
    // A container's colour on its tint (or white paper without a fill; its
    // fill for a border when it has none).
    expect(rows.slice(0, 2).map((row) => [row.key, row.swatch])).toEqual([
      ["contour:#7fa0da", { kind: "box", fill: "#f5f7fc", stroke: "#7fa0da", radius: 2 }],
      ["contour:#6fb08c", { kind: "box", fill: "#ffffff", stroke: "#ffffff", radius: 2 }],
    ]);
    expect(LEGEND_SECTIONS[0]).toEqual({ id: "contours", name: "Контейнеры" });
    // Each sheet gathers its own.
    expect(gatherLegend("empty", nodes, tree, [preset])).toEqual([]);
  });

  it("leaves hidden rows out and keeps frozen ones", () => {
    const { nodes, tree } = page();
    const rows = gatherLegend("sheet", nodes, tree, []);
    expect(
      legendRows({ corner: "left", hidden: ["line:async"] }, rows).map((row) => row.key),
    ).toEqual([rows[0]?.key, rows[1]?.key, "line:sync"]);
    const frozen = parseLegend({ corner: "right", rows: [rows[0]], junk: 1 });
    expect(frozen?.corner).toBe("right");
    expect(legendRows(frozen ?? { corner: "left" }, rows)).toEqual([rows[0]]);
  });

  it("reads the corner, the brief view and «На каждом листе»; nothing is none", () => {
    expect(parseLegend(null)).toBeNull();
    expect(parseLegend([])).toBeNull();
    expect(parseLegend({})).toEqual({ corner: "left" });
    expect(parseLegend({ corner: "right", view: "brief", repeat: true })).toEqual({
      corner: "right",
      view: "brief",
      repeat: true,
    });
    // A legend from before (stacked) reads as brief.
    expect(parseLegend({ narrow: true })).toEqual({ corner: "left", view: "brief" });
    expect(parseLegend({ view: "wide", repeat: "yes" })).toEqual({ corner: "left" });
  });

  it("shows the first sheet's legend «На каждом листе» on the others, without its frozen rows", () => {
    const row = {
      key: "port",
      section: "elements" as const,
      label: "Порт с номером",
      swatch: { kind: "port" as const },
      count: 1,
    };
    const sheets = [
      { id: "a" },
      {
        id: "b",
        legend: { corner: "right" as const, view: "brief" as const, repeat: true as const },
      },
      {
        id: "c",
        legend: { corner: "left" as const, repeat: true as const, rows: [row], hidden: ["x"] },
      },
    ];
    expect(repeatedLegend(sheets)).toEqual({
      from: "b",
      settings: { corner: "right", view: "brief", repeat: true },
    });
    expect(repeatedLegend([sheets[2] as (typeof sheets)[number]])).toEqual({
      from: "c",
      settings: { corner: "left", repeat: true, hidden: ["x"] },
    });
    expect(repeatedLegend([{ id: "a" }, { id: "d", legend: { corner: "left" } }])).toBeNull();
  });

  it("captions a picked legend with how it gathers and its rows", () => {
    const row = {
      key: "port",
      section: "elements" as const,
      label: "Порт с номером",
      swatch: { kind: "port" as const },
      count: 4,
    };
    const rows = Array.from({ length: 7 }, (_, i) => ({ ...row, key: `r${i}` }));
    expect(legendCaption({ corner: "left" }, rows)).toBe("Собрана автоматически · 7 строк");
    expect(legendCaption({ corner: "left", rows: [row] }, rows)).toBe("Свои строки · 1 строка");
    expect(rowsLabel(3)).toBe("3 строки");
  });
});

describe("the legend panel's rows", () => {
  it("folds the containers into one row and keeps the rest", () => {
    const swatch = { kind: "port" } as const;
    const rows = legendPanelRows([
      { key: "contour:#7fa0da", section: "contours", label: "DEV", swatch, count: 1 },
      { key: "contour:#6fb08c", section: "contours", label: "PROD", swatch, count: 2 },
      { key: "line:sync", section: "links", label: "Синхронный вызов", swatch, count: 2 },
    ]);
    expect(rows).toEqual([
      {
        key: "contours",
        label: "Контейнеры",
        count: 3,
        keys: ["contour:#7fa0da", "contour:#6fb08c"],
      },
      { key: "line:sync", label: "Синхронный вызов", count: 2, keys: ["line:sync"] },
    ]);
    expect(legendPanelRows([])).toEqual([]);
  });
});
