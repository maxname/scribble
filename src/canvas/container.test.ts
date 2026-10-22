import { containerInk } from "@shared/containers";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { readClipboard, serializeNodes } from "./clipboard";
import {
  CAPTION_INSET,
  CONTAINER_PADDING,
  canContain,
  captionsBelow,
  capturedChildren,
  centerOf,
  childContainerBox,
  containerBoundaryMarks,
  containerBounds,
  containerCaption,
  containerCaptionWeights,
  containerCrossingCount,
  containerDepth,
  containerHeading,
  containerInfo,
  containerLayoutPatches,
  containerRows,
  containerScene,
  containerTagBox,
  containerWeight,
  copyHolder,
  holderAt,
  labelInMarks,
  laidOutChild,
  layoutsTouched,
  moveRowPatches,
  newLanes,
  nodeLookup,
  parseContainer,
  patchContainer,
  ROWS_HEADER,
  resizeRow,
  rowEdgeAt,
  rowHeaderAt,
  wrapPlan,
  zoneChipLabel,
} from "./container";
import { addNode, changedNodeIds, positionOf, readNodes, type StyledNode, updateNode } from "./doc";
import { ancestors, descendants, frameTree } from "./frames";
import { hitTest, type LineNode, type ShapeNode } from "./geometry";
import { layerRows } from "./layers";
import { deriveScene } from "./scene";
import { translateNode } from "./selection";
import { DEFAULT_STYLE } from "./style";

const box = (
  id: string,
  type: ShapeNode["type"] = "container",
  parent?: string,
  patch: Partial<ShapeNode> = {},
): StyledNode & ShapeNode => ({
  id,
  type,
  x: 0,
  y: 0,
  width: 800,
  height: 600,
  parent,
  style: DEFAULT_STYLE,
  text: id,
  ...(type === "container" && { container: parseContainer(null) }),
  ...patch,
});
const line = (id: string, from?: string, to?: string): StyledNode & LineNode => ({
  id,
  type: "line",
  x1: -20,
  y1: 100,
  x2: 900,
  y2: 100,
  style: DEFAULT_STYLE,
  text: "",
  ...(from && { startBinding: { nodeId: from, side: null } }),
  ...(to && { endBinding: { nodeId: to, side: null } }),
});
const lookup = (nodes: StyledNode[]) => nodeLookup(nodes);

// A page document with these nodes, and the editor's round: the scene it
// draws, and the layouts settled after a change (editor.ts settleLayouts).
function page(nodes: StyledNode[]): Y.Doc {
  const doc = new Y.Doc();
  for (const node of nodes) {
    const { id, ...fields } = node;
    addNode(doc, fields as never, id);
  }
  return doc;
}
const scene = (doc: Y.Doc) => deriveScene(readNodes(doc));
function settle(doc: Y.Doc): number {
  const { nodes, tree } = scene(doc);
  const patches = containerLayoutPatches(nodes, tree);
  doc.transact(() => {
    for (const [id, patch] of patches) updateNode(doc, id, patch);
  });
  return patches.size;
}
const shown = (doc: Y.Doc, id: string) =>
  scene(doc).nodes.find((node) => node.id === id) as StyledNode & ShapeNode;
const stored = (doc: Y.Doc, id: string) =>
  readNodes(doc).find((node) => node.id === id) as StyledNode & ShapeNode;

describe("container settings", () => {
  it("has safe defaults and validates remote settings", () => {
    expect(parseContainer(null)).toMatchObject({
      layout: "free",
      zone: "none",
      weight: 1,
      color: "#7fa0da",
      ownColor: false,
      encryption: { on: false, protocol: "TLS", lockMarks: true },
    });
    expect(
      parseContainer({
        layout: "weird",
        weight: Infinity,
        color: "url(x)",
        ownColor: true,
        zone: "unknown",
        encryption: { protocol: "FTP" },
      }),
    ).toEqual(parseContainer(null));
    expect(parseContainer({ weight: -5 }).weight).toBe(0);
  });
  it("takes its zone's colour until one is picked, then keeps that one", () => {
    const dmz = patchContainer(parseContainer(null), {
      zone: "dmz",
      encryption: { on: true, protocol: "mTLS" },
    });
    expect(dmz).toMatchObject({ color: "#de8a84", ownColor: false });
    expect(patchContainer(dmz, { zone: "internet" }).color).toBe("#a8a09b");
    const green = patchContainer(dmz, { color: "#6fb08c" });
    expect(green).toMatchObject({ color: "#6fb08c", ownColor: true });
    expect(patchContainer(green, { zone: "internal" }).color).toBe("#6fb08c");
    expect(patchContainer(dmz, { encryption: { lockMarks: false } }).encryption).toEqual({
      on: true,
      protocol: "mTLS",
      lockMarks: false,
    });
  });
  it("names itself in the panel, the chip and a treemap's captions", () => {
    expect(containerHeading("DMZ", parseContainer({ zone: "dmz" }))).toBe(
      "DMZ · зона безопасности",
    );
    expect(containerHeading("Платформа\nданных", parseContainer({ layout: "treemap" }))).toBe(
      "Платформа · тримап",
    );
    expect(containerHeading("", parseContainer(null))).toBe("Контейнер");
    expect(zoneChipLabel("DMZ", 1)).toBe("DMZ · 1 связь пересекает");
    expect(zoneChipLabel("DMZ", 3)).toBe("DMZ · 3 связи пересекают");
    expect(zoneChipLabel("DMZ", 11)).toBe("DMZ · 11 связей пересекают");
    expect(containerCaption("Ingest", 6)).toBe("Ingest · 6");
    expect(containerCaption("Ingest", 0)).toBe("Ingest · 0");
  });
  it("places a container's name where it is drawn, for routes to keep clear of", () => {
    const named = (patch: object) =>
      containerTagBox({ ...box("c"), text: "Поиск и CRM", x: 100, y: 200, ...patch } as StyledNode);
    // The corner: 10px in, 7px down, a 16px line as wide as its letters.
    expect(named({})).toMatchObject({ x: 110, y: 207, height: 16 });
    expect(named({})?.width).toBeGreaterThan(70);
    // A zone's tag sits over its top edge; a «Ряды» title in its band.
    expect(named({ container: parseContainer({ zone: "dmz" }) })).toMatchObject({
      x: 112,
      y: 190,
      height: 20,
    });
    expect(named({ container: parseContainer({ layout: "rows" }) })?.y).toBe(208);
    // Cut to a narrow container; none when the name is off, or for a block.
    expect(named({ width: 40 })?.width).toBe(24);
    expect(named({ container: parseContainer({ cornerLabel: false }) })).toBeNull();
    expect(containerTagBox(box("b", "rect"))).toBeNull();
  });
  it("round trips settings, parent and children through Yjs and the clipboard", () => {
    const doc = page([box("c"), box("child", "rect", "c")]);
    const read = readNodes(doc);
    expect(read[0]?.type).toBe("container");
    expect(frameTree(read).parent.get("child")).toBe("c");
    expect(readClipboard(serializeNodes(read)).nodes).toEqual(read);
  });
});

describe("the hierarchy", () => {
  it("orders nested containers and children as real layers", () => {
    const nodes = [
      box("sheet", "frame"),
      box("outer", "container", "sheet"),
      box("inner", "container", "outer"),
      box("block", "rect", "inner"),
    ];
    const tree = frameTree(nodes);
    expect(ancestors(tree, "block")).toEqual(["inner", "outer", "sheet"]);
    expect([...descendants(tree, ["outer"])]).toEqual(["inner", "block"]);
    expect(layerRows(nodes, tree).map((row) => [row.name, row.depth, row.count])).toEqual([
      ["sheet", 0, 1],
      ["outer", 1, 1],
      ["inner", 2, 1],
      ["block", 3, 0],
    ]);
  });
  it("prevents cycles and caps container depth at four, frames not counted", () => {
    const nodes = [
      box("sheet", "frame"),
      box("one", "container", "sheet"),
      box("two", "container", "one"),
      box("three", "container", "two"),
      box("four", "container", "three"),
      box("fifth"),
      box("block", "rect"),
    ];
    const tree = frameTree(nodes);
    const byId = lookup(nodes);
    expect(containerDepth(byId, tree, "four")).toBe(4);
    expect(containerDepth(byId, tree, "sheet")).toBe(0);
    expect(canContain(byId, tree, "four", ["fifth"])).toBe(false);
    expect(canContain(byId, tree, "four", ["block"])).toBe(true);
    expect(canContain(byId, tree, "four", ["one"])).toBe(false);
    expect(canContain(byId, tree, "three", ["fifth"])).toBe(true);
    const malformed = [box("a", "container", "b"), box("b", "container", "a")];
    expect(ancestors(frameTree(malformed), "a").length).toBeLessThan(2);
  });
  it("drops invalid remote fifth-level parents", () => {
    const nodes = [
      box("a"),
      box("b", "container", "a"),
      box("c", "container", "b"),
      box("d", "container", "c"),
      box("e", "container", "d"),
    ];
    expect(frameTree(nodes).parent.has("e")).toBe(false);
  });
  it("keeps frames on the page and diagrams on a sheet", () => {
    const nodes = [
      box("c"),
      box("sheet", "frame"),
      box("other", "frame"),
      box("seq", "sequence"),
      box("er", "datamodel"),
    ];
    const tree = frameTree(nodes);
    const byId = lookup(nodes);
    for (const id of ["sheet", "seq", "er"]) expect(canContain(byId, tree, "c", [id])).toBe(false);
    expect(canContain(byId, tree, "other", ["sheet"])).toBe(false);
    expect(canContain(byId, tree, null, ["sheet"])).toBe(true);
    expect(canContain(byId, tree, "other", ["seq"])).toBe(true);
  });
  it("takes a moved block by its centre: in while it is inside, out once it leaves", () => {
    const nodes = [
      box("sheet", "frame", undefined, { width: 1200, height: 900 }),
      box("c", "container", "sheet", { x: 100, y: 100, width: 300, height: 250 }),
      box("b", "rect", "c", { x: 370, y: 140, width: 80, height: 40 }),
    ];
    const tree = frameTree(nodes);
    expect(holderAt(nodes, tree, centerOf(nodes[2] as ShapeNode), new Set(["b"]), ["b"])).toBe(
      "sheet",
    );
    expect(holderAt(nodes, tree, { x: 390, y: 160 }, new Set(["b"]), ["b"])).toBe("c");
    // A frame dropped anywhere stays on the page.
    const frames = [
      ...nodes,
      box("f", "frame", undefined, { x: 120, y: 120, width: 64, height: 64 }),
    ];
    expect(holderAt(frames, frameTree(frames), { x: 150, y: 150 }, new Set(["f"]), ["f"])).toBe(
      null,
    );
  });
  it("draws a container that takes the whole blocks on its level", () => {
    const nodes = [
      box("f", "frame"),
      box("full", "rect", "f", { x: 40, y: 40, width: 80, height: 60 }),
      box("partial", "rect", "f", { x: 250, y: 40, width: 80, height: 60 }),
      box("wrong-level", "rect", undefined, { x: 40, y: 40, width: 80, height: 60 }),
      box("sticker", "sticker", "f", { x: 40, y: 40, width: 80, height: 60 }),
    ];
    expect(
      capturedChildren(nodes, frameTree(nodes), { x: 20, y: 20, width: 280, height: 180 }, "f"),
    ).toEqual(["full"]);
  });
  it("puts a new container round blocks on the grid, room for the name above", () => {
    expect(
      containerBounds([box("b", "rect", undefined, { x: 40, y: 40, width: 80, height: 60 })]),
    ).toEqual({
      x: 16,
      y: 0,
      width: 160,
      height: 128,
    });
    expect(
      containerBounds([box("b", "rect", undefined, { x: 41, y: 45, width: 300, height: 100 })]),
    ).toEqual({ x: 16, y: 0, width: 352, height: 176 });
  });
  it("is picked by its border and header; inside, a press reaches what it holds", () => {
    const c = box("c");
    expect(hitTest(c, { x: 200, y: 20 }, 3)).toBe(true);
    expect(hitTest(c, { x: 1, y: 200 }, 3)).toBe(true);
    expect(hitTest(c, { x: 200, y: 200 }, 3)).toBe(false);
  });
});

describe("«В контейнер»", () => {
  const nodes = () => [
    box("sheet", "frame", undefined, { width: 2000, height: 2000 }),
    box("a", "rect", "sheet", { x: 96, y: 96, width: 96, height: 64 }),
    box("b", "rect", "sheet", { x: 320, y: 160, width: 96, height: 64 }),
    box("c", "container", "sheet", { x: 800, y: 800, width: 480, height: 320 }),
    box("in", "rect", "c", { x: 832, y: 864, width: 96, height: 64 }),
    box("in2", "rect", "c", { x: 960, y: 864, width: 96, height: 64 }),
  ];
  it("wraps blocks of one level round their box, in the holder they share", () => {
    const all = nodes();
    expect(wrapPlan(all, frameTree(all), ["a", "b"])).toEqual({
      members: ["a", "b"],
      parent: "sheet",
      box: { x: 80, y: 48, width: 352, height: 192 },
    });
  });
  it("nests the new container when the blocks are in a container already", () => {
    const all = nodes();
    expect(wrapPlan(all, frameTree(all), ["in", "in2"])).toMatchObject({
      members: ["in", "in2"],
      parent: "c",
    });
  });
  it("refuses blocks of different levels, and a fifth level", () => {
    const all = nodes();
    expect(wrapPlan(all, frameTree(all), ["a", "in"])).toEqual({
      notice: "В контейнер можно собрать элементы одного уровня",
    });
    const deep = [
      box("one"),
      box("two", "container", "one"),
      box("three", "container", "two"),
      box("four", "container", "three"),
      box("x", "rect", "four"),
    ];
    expect(wrapPlan(deep, frameTree(deep), ["x"])).toEqual({
      notice: "Контейнеры можно вкладывать до четырёх уровней",
    });
    expect(wrapPlan(all, frameTree(all), ["sheet"])).toBeNull();
  });
});

describe("rows", () => {
  // A «Ряды» container with three rows of 128 and a block in the third.
  const lanes = (): StyledNode[] => [
    box("sheet", "frame", undefined, { width: 2000, height: 2000 }),
    box("rows", "container", "sheet", {
      x: 96,
      y: 96,
      width: 960,
      height: ROWS_HEADER + 128 * 3,
      container: parseContainer({ layout: "rows" }),
    }),
    ...[0, 1, 2].map((n) =>
      box(`lane${n + 1}`, "container", "rows", {
        x: 96,
        y: 96 + ROWS_HEADER + n * 128,
        width: 960,
        height: 128,
      }),
    ),
    box("block", "rect", "lane3", {
      x: 400,
      y: 96 + ROWS_HEADER + 2 * 128 + 32,
      width: 96,
      height: 64,
    }),
  ];

  it("is stored as laid out: nothing to write, nothing moved for display", () => {
    const doc = page(lanes());
    expect(settle(doc)).toBe(0);
    for (const node of readNodes(doc)) {
      expect(shown(doc, node.id)).toMatchObject({ ...("x" in node && { x: node.x, y: node.y }) });
    }
  });

  it("moves a block in a row by exactly the drag after a row was resized", () => {
    // The reviewers' case: lane 1 pulled 96px taller, then a block in lane 3
    // dragged 16px right — it lands +16, 0 from where lane 3 took it.
    const doc = page(lanes());
    const rows = shown(doc, "rows");
    const lane1 = shown(doc, "lane1");
    const size = resizeRow(rows, lane1, lane1.y + lane1.height + 96);
    doc.transact(() => {
      updateNode(doc, "lane1", { height: size.row });
      updateNode(doc, "rows", { height: size.rows });
    });
    settle(doc);
    const before = stored(doc, "block");
    // Lane 3 and its block went down by 96 with it.
    expect(before).toMatchObject({ x: 400, y: 96 + ROWS_HEADER + 2 * 128 + 32 + 96 });
    expect(shown(doc, "block")).toMatchObject({ x: before.x, y: before.y });
    // The editor drags what it shows, and writes its position.
    const grabbed = shown(doc, "block");
    updateNode(doc, "block", positionOf(translateNode(grabbed, 16, 0)));
    expect(settle(doc)).toBe(0);
    expect(stored(doc, "block")).toMatchObject({ x: before.x + 16, y: before.y });
    expect(stored(doc, "lane3").y).toBe(stored(doc, "lane2").y + stored(doc, "lane2").height);
  });

  it("keeps each row's height, the last one taking the rest", () => {
    const doc = page(lanes());
    updateNode(doc, "rows", { height: stored(doc, "rows").height + 200 });
    settle(doc);
    expect(stored(doc, "lane1").height).toBe(128);
    expect(stored(doc, "lane2").height).toBe(128);
    expect(stored(doc, "lane3").height).toBe(128 + 200);
    // Narrower: the rows follow its width.
    updateNode(doc, "rows", { width: 640 });
    settle(doc);
    expect(stored(doc, "lane2").width).toBe(640);
  });

  it("orders rows by their y, and a row dragged below another settles under it", () => {
    const doc = page(lanes());
    // Lane 1 dragged (with its content) under lane 2.
    updateNode(doc, "lane1", { y: stored(doc, "lane2").y + 40 });
    settle(doc);
    const { nodes, tree } = scene(doc);
    expect(containerRows(nodes, tree, "rows").map((row) => row.id)).toEqual([
      "lane2",
      "lane1",
      "lane3",
    ]);
    expect(stored(doc, "lane2").y).toBe(96 + ROWS_HEADER);
  });

  it("moves a row up or down with its content", () => {
    const doc = page(lanes());
    const { nodes, tree } = scene(doc);
    const patches = moveRowPatches(nodes, tree, "rows", "lane3", -1);
    expect(patches).not.toBeNull();
    doc.transact(() => {
      for (const [id, patch] of patches ?? []) updateNode(doc, id, patch);
    });
    expect(settle(doc)).toBe(0);
    expect(stored(doc, "lane3").y).toBe(96 + ROWS_HEADER + 128);
    expect(stored(doc, "lane2").y).toBe(96 + ROWS_HEADER + 256);
    expect(stored(doc, "block").y).toBe(96 + ROWS_HEADER + 128 + 32);
    expect(moveRowPatches(nodes, tree, "rows", "lane1", -1)).toBeNull();
  });

  it("finds a row's far edge near the pointer, from the rows or a row", () => {
    const nodes = lanes();
    const tree = frameTree(nodes);
    const bottom = 96 + ROWS_HEADER + 128;
    expect(rowEdgeAt(nodes, tree, "rows", { x: 300, y: bottom + 3 }, 5)?.row.id).toBe("lane1");
    expect(rowEdgeAt(nodes, tree, "lane2", { x: 300, y: bottom - 2 }, 5)?.row.id).toBe("lane1");
    expect(rowEdgeAt(nodes, tree, "rows", { x: 300, y: bottom + 20 }, 5)).toBeNull();
    expect(rowEdgeAt(nodes, tree, "block", { x: 300, y: bottom }, 5)).toBeNull();
    expect(
      resizeRow(
        { x: 0, y: 0, width: 10, height: 500 },
        { x: 0, y: 40, width: 10, height: 128 },
        60,
      ),
    ).toEqual({ row: 56, rows: 428 });
  });

  it("adds a row under the last, growing the rows by it", () => {
    const nodes = lanes();
    const tree = frameTree(nodes);
    const rows = nodes[1] as StyledNode & ShapeNode;
    const place = childContainerBox(nodes, tree, rows);
    expect(place).toMatchObject({ grow: 112, box: { y: rows.y + rows.height, height: 112 } });
    const doc = page(nodes);
    updateNode(doc, "rows", { height: rows.height + (place?.grow ?? 0) });
    const { id: _id, ...fields } = box("lane4", "container", "rows", place?.box);
    addNode(doc, fields as never, "lane4");
    settle(doc);
    expect(stored(doc, "lane4")).toMatchObject({ y: stored(doc, "lane3").y + 128, height: 112 });
  });

  it("tells the panel a row's place and its rows", () => {
    const nodes = lanes();
    const tree = frameTree(nodes);
    const rows = containerInfo(nodes, tree, "rows", 0);
    expect(rows.rows.map((row) => [row.name, row.count])).toEqual([
      ["lane1", 0],
      ["lane2", 0],
      ["lane3", 1],
    ]);
    expect(containerInfo(nodes, tree, "lane2", 0).laidOut).toEqual({
      layout: "rows",
      weight: "blocks",
      row: 1,
      rows: 3,
    });
    expect(laidOutChild(nodes, tree, nodes[3] as StyledNode)).toBe(true);
    expect(laidOutChild(nodes, tree, nodes[1] as StyledNode)).toBe(false);
  });
});

describe("treemaps", () => {
  const family = (layout: "free" | "rows" | "treemap"): StyledNode[] => [
    box("root", "container", undefined, { container: parseContainer({ layout }) }),
    box("a", "container", "root", { x: 30, y: 50, width: 200, height: 200 }),
    box("b", "container", "root", { x: 260, y: 50, width: 200, height: 200 }),
    box("ab", "rect", "a", { x: 60, y: 90, width: 80, height: 40 }),
    box("bb", "rect", "b", { x: 300, y: 90, width: 80, height: 40 }),
  ];
  it("leaves the free layout alone", () =>
    expect(containerLayoutPatches(family("free"), frameTree(family("free"))).size).toBe(0));
  it("counts descendant blocks and the links touching them, and a manual weight of 0", () => {
    const nodes = [...family("treemap"), line("edge", "ab", "bb"), line("edge2", "ab", "outside")];
    const tree = frameTree(nodes);
    expect(containerWeight(nodes, tree, "a", "blocks")).toBe(1);
    expect(containerWeight(nodes, tree, "a", "edges")).toBe(2);
    expect(containerWeight(nodes, tree, "b", "edges")).toBe(1);
    const a = nodes.find((node) => node.id === "a") as StyledNode & ShapeNode;
    a.container = parseContainer({ weight: 0 });
    expect(containerWeight(nodes, tree, "a", "manual")).toBe(0);
  });
  it("keeps room for a zero weight's name and lays out again when a child comes", () => {
    const nodes = family("treemap");
    (nodes[0] as ShapeNode).container = parseContainer({
      layout: "treemap",
      treemapWeight: "manual",
    });
    (nodes[1] as ShapeNode).container = parseContainer({ weight: 0 });
    (nodes[2] as ShapeNode).container = parseContainer({ weight: 100 });
    const first = containerLayoutPatches(nodes, frameTree(nodes));
    expect((first.get("a")?.width ?? 0) * (first.get("a")?.height ?? 0)).toBeGreaterThan(6000);
    const added = [...nodes, box("c", "container", "root")];
    expect(containerLayoutPatches(added, frameTree(added)).get("b")).not.toEqual(first.get("b"));
  });
  it("keeps the design's 6/5/3/2/1 weights proportional above the caption minimum", () => {
    const weights = [6, 5, 3, 2, 1];
    const nodes = [
      box("root", "container", undefined, {
        width: 620,
        height: 420,
        container: parseContainer({ layout: "treemap", treemapWeight: "manual" }),
      }),
      ...weights.map((weight, i) =>
        box(`child${i}`, "container", "root", { container: parseContainer({ weight }) }),
      ),
    ];
    const patches = containerLayoutPatches(nodes, frameTree(nodes));
    const areas = weights.map((_, i) => {
      const tile = patches.get(`child${i}`);
      return (tile?.width ?? 0) * (tile?.height ?? 0);
    });
    const total = areas.reduce((a, b) => a + b, 0);
    areas.forEach((area, i) => {
      expect(Math.abs(area / total - (weights[i] ?? 0) / 17)).toBeLessThan(0.02);
    });
  });
  it("is stored as laid out, its content moved along, and settles once", () => {
    const doc = page(family("treemap"));
    expect(settle(doc)).toBeGreaterThan(0);
    expect(settle(doc)).toBe(0);
    const a = stored(doc, "a");
    // The block kept its place in its tile.
    expect(stored(doc, "ab").x - a.x).toBe(30);
    expect(stored(doc, "ab").y - a.y).toBe(40);
    // The display draws what is stored.
    expect(shown(doc, "a")).toMatchObject({ x: a.x, y: a.y, width: a.width, height: a.height });
  });
  it("shows the weights its parent measures by in the captions", () => {
    const nodes = family("treemap");
    const root = nodes[0] as StyledNode & ShapeNode;
    root.container = parseContainer({ layout: "treemap", showWeight: true });
    const tree = frameTree(nodes);
    expect([...containerCaptionWeights(nodes, tree)]).toEqual([
      ["a", 1],
      ["b", 1],
    ]);
    root.container = parseContainer({ ...root.container, showWeight: false });
    expect(containerCaptionWeights(nodes, tree).size).toBe(0);
  });
  it("lays out nested containers inside where their parent put them", () => {
    const nodes = [
      ...family("rows"),
      box("inner", "container", "a", {
        x: 40,
        y: 100,
        width: 100,
        height: 100,
        container: parseContainer({ layout: "rows" }),
      }),
      box("deep", "container", "inner", { x: 0, y: 0, width: 50, height: 50 }),
    ];
    const doc = page(nodes);
    settle(doc);
    expect(settle(doc)).toBe(0);
    const inner = stored(doc, "inner");
    expect(stored(doc, "deep")).toMatchObject({
      x: inner.x,
      y: inner.y + ROWS_HEADER,
    });
  });
});

describe("what settles", () => {
  // A treemap whose tiles hold blocks wider than the layout would make them.
  const wide = (): StyledNode[] => [
    box("root", "container", undefined, {
      width: 400,
      height: 300,
      container: parseContainer({ layout: "treemap" }),
    }),
    box("a", "container", "root", { x: 16, y: 40, width: 600, height: 120 }),
    box("b", "container", "root", { x: 16, y: 170, width: 600, height: 120 }),
    box("a1", "rect", "a", { x: 30, y: 74, width: 500, height: 40 }),
    box("b1", "rect", "b", { x: 30, y: 204, width: 122, height: 30 }),
    box("loose", "rect", undefined, { x: 2000, y: 2000, width: 50, height: 50 }),
  ];

  it("never lays a treemap tile out narrower or lower than what it holds", () => {
    const doc = page(wide());
    settle(doc);
    expect(settle(doc)).toBe(0);
    for (const [tile, block] of [
      ["a", "a1"],
      ["b", "b1"],
    ] as const) {
      const t = stored(doc, tile);
      const b = stored(doc, block);
      expect(b.x + b.width + CONTAINER_PADDING).toBeLessThanOrEqual(t.x + t.width);
      expect(b.y + b.height + CONTAINER_PADDING).toBeLessThanOrEqual(t.y + t.height);
    }
    // The treemap grew round its tiles.
    const root = stored(doc, "root");
    expect(root.width).toBeGreaterThan(500);
  });

  it("settles only the layouts a change touched", () => {
    const nodes = wide();
    const tree = frameTree(nodes);
    // Opening the page, or a change elsewhere, touches none: nothing written.
    expect(layoutsTouched(nodes, tree, [])).toEqual(new Set());
    expect(layoutsTouched(nodes, tree, ["loose"])).toEqual(new Set());
    expect(containerLayoutPatches(nodes, tree, new Map(), new Set()).size).toBe(0);
    // A block in a tile: the treemap holding it.
    expect(layoutsTouched(nodes, tree, ["b1"])).toEqual(new Set(["root"]));
    // A block that left a tile (the tree before the change says where it was).
    const moved = nodes.map((node) => (node.id === "b1" ? { ...node, parent: undefined } : node));
    expect(layoutsTouched(moved, frameTree(moved), ["b1"], tree)).toEqual(new Set(["root"]));
    // Laid-out containers inside a touched one settle too.
    const nested = [
      ...nodes.map((node) =>
        node.id === "a" ? { ...node, container: parseContainer({ layout: "rows" }) } : node,
      ),
      box("lane", "container", "a", { x: 16, y: 72, width: 600, height: 80 }),
    ];
    expect(layoutsTouched(nested, frameTree(nested), ["root"])).toEqual(new Set(["root", "a"]));
  });

  it("finds the node ids a transaction changed, added or removed", () => {
    const doc = page(wide());
    const seen: Set<string>[] = [];
    doc.on("afterTransaction", (transaction: Y.Transaction) => {
      seen.push(changedNodeIds(doc, transaction));
    });
    updateNode(doc, "a1", { x: 40 });
    const { id: _id, ...fields } = box("new", "rect");
    addNode(doc, fields as never, "new");
    expect(seen).toEqual([new Set(["a1"]), new Set(["new"])]);
  });
});

describe("drawing", () => {
  it("tells each view its place: lanes by their order, tiles, a treemap's blocks", () => {
    const nodes: StyledNode[] = [
      box("table", "container", undefined, { container: parseContainer({ layout: "rows" }) }),
      box("second", "container", "table", { y: 200, height: 100 }),
      box("first", "container", "table", { y: 32, height: 100 }),
      box("map", "container", undefined, {
        container: parseContainer({ layout: "treemap", showWeight: true }),
      }),
      box("tile", "container", "map"),
      box("block", "rect", "tile"),
      box("block2", "rect", "tile"),
    ];
    const { draws } = containerScene(nodes, frameTree(nodes));
    expect(draws.get("first")).toEqual({ role: { row: 0 } });
    expect(draws.get("second")).toEqual({ role: { row: 1 } });
    expect(draws.get("tile")).toEqual({ role: "tile", weight: 2 });
    expect(draws.get("map")).toEqual({ blocks: 2 });
    expect(draws.has("table")).toBe(false);
  });

  it("picks a lane by its header column", () => {
    const lanes = newLanes({ x: 0, y: 0 }, 800, 128, 2);
    expect(lanes.box).toEqual({ x: 0, y: 0, width: 800, height: ROWS_HEADER + 256 });
    expect(lanes.rows[1]).toEqual({ x: 0, y: ROWS_HEADER + 128, width: 800, height: 128 });
    const nodes: StyledNode[] = [
      box("table", "container", undefined, {
        ...lanes.box,
        container: parseContainer({ layout: "rows" }),
      }),
      ...lanes.rows.map((row, i) => box(`lane${i}`, "container", "table", row)),
    ];
    const tree = frameTree(nodes);
    const at = (x: number, y: number) => rowHeaderAt(nodes, tree, { x, y })?.id ?? null;
    expect(at(60, ROWS_HEADER + 10)).toBe("lane0");
    expect(at(119, ROWS_HEADER + 200)).toBe("lane1");
    // Inside the lane, or in the title band: not a header.
    expect(at(300, ROWS_HEADER + 10)).toBeNull();
    expect(at(60, 10)).toBeNull();
  });

  it("writes captions in their colour's deep tone", () => {
    expect(containerInk("#7fa0da")).toBe("#1e3a8a");
    expect(containerInk("#A8A09B")).toBe("#3b3430");
    // Any other colour: two thirds of the way to ink.
    expect(containerInk("#ffffff")).toBe("#706b68");
    expect(containerInk("nope")).toBe("#3b3430");
  });
});

describe("copies", () => {
  it("stay in their container while their centre does, else go to its holder", () => {
    const nodes = [
      box("sheet", "frame", undefined, { width: 2000, height: 2000 }),
      box("c", "container", "sheet", { x: 100, y: 100, width: 300, height: 200 }),
      box("copy", "rect", "c", { x: 120, y: 160, width: 96, height: 64 }),
    ];
    const tree = frameTree(nodes);
    const byId = lookup(nodes);
    expect(copyHolder(byId, tree, "c", { x: 150, y: 190 }, "copy")).toBe("c");
    expect(copyHolder(byId, tree, "c", { x: 600, y: 190 }, "copy")).toBe("sheet");
    expect(copyHolder(byId, tree, "c", { x: 3000, y: 190 }, "copy")).toBeNull();
  });
});

describe("encrypted boundaries", () => {
  it("marks where a line goes into each encrypted container, nested ones too", () => {
    const outer = box("outer", "container", undefined, {
      container: parseContainer({ zone: "dmz", encryption: { on: true, protocol: "TLS" } }),
    });
    const inner = box("inner", "container", "outer", {
      x: 100,
      y: 50,
      width: 300,
      height: 200,
      container: parseContainer({ encryption: { on: true, protocol: "mTLS", lockMarks: false } }),
    });
    const nodes = [outer, inner, line("edge")];
    const marks = containerBoundaryMarks(nodes).get("edge");
    // Through both: in at each, not out again.
    expect(marks).toHaveLength(2);
    expect(
      marks?.filter((mark) => mark.label === "mTLS").every((mark) => mark.lock === false),
    ).toBe(true);
    expect(containerCrossingCount(nodes, outer)).toBe(1);
    const scene = containerScene(nodes, frameTree(nodes));
    expect([...scene.crossings]).toEqual([["outer", 1]]);
    expect(scene.marks.get("edge")).toEqual(marks);
  });
  it("marks nothing without encryption, but still counts the crossings", () => {
    const nodes = [box("plain"), line("edge")];
    expect(containerBoundaryMarks(nodes).size).toBe(0);
    expect(containerCrossingCount(nodes, nodes[0] as ShapeNode)).toBe(1);
  });
});

describe("lines going into encrypted containers", () => {
  it("marks where a line goes in, where it comes out only when it just leaves", () => {
    const zone = box("dmz", "container", undefined, {
      x: 0,
      y: 0,
      width: 400,
      height: 200,
      container: parseContainer({ zone: "dmz", encryption: { on: true, protocol: "TLS" } }),
    });
    const out: StyledNode = { ...line("out"), x1: 200, y1: 100, x2: 900, y2: 100 };
    const into: StyledNode = { ...line("in"), x1: 900, y1: 100, x2: 200, y2: 100 };
    const marks = containerBoundaryMarks([zone, out, into]);
    expect(marks.get("in")).toEqual([{ x: 400, y: 100, label: "TLS", lock: true }]);
    // Only leaving: its pill where it comes out.
    expect(marks.get("out")).toEqual([{ x: 400, y: 100, label: "TLS", lock: true }]);
    // Out of this one into another encrypted one: the pill of the one entered.
    const inner = box("api", "container", undefined, {
      x: 600,
      y: 0,
      width: 400,
      height: 200,
      container: parseContainer({ encryption: { on: true, protocol: "mTLS" } }),
    });
    const across: StyledNode = { ...line("across"), x1: 200, y1: 100, x2: 800, y2: 100 };
    expect(containerBoundaryMarks([zone, inner, across]).get("across")).toEqual([
      { x: 600, y: 100, label: "mTLS", lock: true },
    ]);
    // Both still cross its boundary.
    expect(containerCrossingCount([zone, out, into], zone)).toBe(2);
  });

  it("leaves out a label its pills already say", () => {
    const mark = { x: 0, y: 0, label: "mTLS" };
    expect(labelInMarks(" mtls ", [mark])).toBe(true);
    expect(labelInMarks("HTTPS", [mark])).toBe(false);
    expect(labelInMarks("", [mark])).toBe(false);
    expect(labelInMarks("mTLS", undefined)).toBe(false);
  });

  it("gives a container made a zone a dashed boundary", () => {
    const plain = parseContainer(null);
    expect(patchContainer(plain, { zone: "dmz" }).border).toBe("dashed");
    expect(patchContainer(plain, { zone: "dmz", border: "solid" }).border).toBe("solid");
    const none = { ...plain, border: "none" as const };
    expect(patchContainer(none, { zone: "dmz" }).border).toBe("none");
    const zoned = patchContainer(plain, { zone: "internet" });
    expect(patchContainer({ ...zoned, border: "solid" }, { zone: "dmz" }).border).toBe("solid");
  });
});

describe("captions at the bottom", () => {
  // A container of three blocks under a source block; links from the
  // source to each.
  const fan = (sourceAt: { x: number; y: number }) => {
    const holder = box("crm", "container", undefined, {
      x: 200,
      y: 400,
      width: 320,
      height: 80,
    });
    const blocks = [0, 1, 2].map((i) =>
      box(`b${i}`, "rect", "crm", { x: 214 + i * 100, y: 430, width: 96, height: 26 }),
    );
    const source = box("src", "rect", undefined, { ...sourceAt, width: 130, height: 44 });
    const lines = blocks.map((block) => line(`l-${block.id}`, "src", block.id));
    return [holder, ...blocks, source, ...lines];
  };

  it("puts the name of a container reached from above at its bottom", () => {
    const nodes = fan({ x: 40, y: 260 });
    expect([...captionsBelow(nodes, frameTree(nodes))]).toEqual(["crm"]);
    const holder = nodes[0] as StyledNode;
    expect(containerTagBox(holder, true)?.y).toBe(400 + 80 - CAPTION_INSET - 16);
    expect(containerTagBox(holder)?.y).toBe(400 + CAPTION_INSET);
    expect(containerScene(nodes, frameTree(nodes)).draws.get("crm")?.below).toBe(true);
  });

  it("keeps it on top when links come in from the side, or only one from above", () => {
    const side = fan({ x: -400, y: 420 });
    expect(captionsBelow(side, frameTree(side)).size).toBe(0);
    const one = fan({ x: 40, y: 260 }).filter((node) => node.id !== "l-b1" && node.id !== "l-b2");
    expect(captionsBelow(one, frameTree(one)).size).toBe(0);
  });
});
