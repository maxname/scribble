import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addNode, readNodes } from "./doc";
import { frameTree } from "./frames";
import { gatherLegend, legendRows, parseLegend } from "./legend";
import { LINE_KIND_INFO } from "./line-kinds";

function page() {
  const doc = new Y.Doc();
  const box = (x: number, y: number) => ({ x, y, width: 100, height: 60 });
  addNode(doc, { type: "frame", ...box(0, 0), width: 1000, height: 800, text: "Лист" }, "sheet");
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
  addNode(doc, { type: "legend", ...box(10, 700), parent: "sheet", legend: {} }, "legend");
  const nodes = readNodes(doc);
  return {
    nodes,
    tree: frameTree(nodes),
    legend: nodes.find((node) => node.id === "legend") as never,
  };
}

describe("legend", () => {
  it("gathers the frame's contours by colour, the kinds of its lines and its named styles", () => {
    const { nodes, tree, legend } = page();
    const preset = {
      id: "p1",
      name: "Витрины данных",
      style: { fillColor: "#fcf3d2", strokeColor: "#d2ae3c" },
    };
    const rows = gatherLegend(legend, nodes, tree, [preset]);
    expect(rows.map((row) => [row.section, row.label, row.count])).toEqual([
      ["contours", "DEV · разработка", 2],
      ["links", "Синхронный вызов", 1],
      ["links", "Асинхронно", 2],
      ["elements", "Витрины данных", 1],
    ]);
  });

  it("leaves hidden rows out and keeps frozen ones", () => {
    const { nodes, tree, legend } = page();
    const rows = gatherLegend(legend, nodes, tree, []);
    expect(legendRows({ hidden: ["line:async"] }, rows).map((row) => row.key)).toEqual([
      rows[0]?.key,
      "line:sync",
    ]);
    const frozen = parseLegend({ rows: [rows[0]], narrow: true, junk: 1 });
    expect(frozen.narrow).toBe(true);
    expect(legendRows(frozen, rows)).toEqual([rows[0]]);
  });
});
