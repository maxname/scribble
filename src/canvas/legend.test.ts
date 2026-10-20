import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addNode, readNodes } from "./doc";
import { frameTree } from "./frames";
import { gatherLegend, legendRows, parseLegend, repeatedLegend } from "./legend";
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
  const contour = { fillColor: "#edf2fc", strokeColor: "#7fa0da", fillStyle: "solid" as const };
  addNode(
    doc,
    { type: "frame", ...box(10, 10), parent: "sheet", text: "DEV · разработка", style: contour },
    "dev",
  );
  addNode(
    doc,
    { type: "frame", ...box(300, 10), parent: "sheet", text: "DEV 2", style: contour },
    "dev2",
  );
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
      ["links", "Синхронный вызов", 1],
      ["links", "Асинхронно", 2],
      ["elements", "Витрины данных", 1],
    ]);
    // Each sheet gathers its own.
    expect(gatherLegend("empty", nodes, tree, [preset])).toEqual([]);
  });

  it("leaves hidden rows out and keeps frozen ones", () => {
    const { nodes, tree } = page();
    const rows = gatherLegend("sheet", nodes, tree, []);
    expect(
      legendRows({ corner: "left", hidden: ["line:async"] }, rows).map((row) => row.key),
    ).toEqual([rows[0]?.key, "line:sync"]);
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
});
