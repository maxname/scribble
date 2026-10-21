import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { readClipboard, serializeNodes } from "./clipboard";
import {
  canContain,
  capturedChildren,
  centerOf,
  containerBoundaryMarks,
  containerBounds,
  containerCaption,
  containerCaptionWeights,
  containerCrossingCount,
  containerDepth,
  containerGeometryPatches,
  containerLayoutPatches,
  containerWeight,
  holderAt,
  parseContainer,
  patchContainer,
} from "./container";
import { addNode, readNodes, type StyledNode } from "./doc";
import { ancestors, descendants, frameTree } from "./frames";
import { hitTest, type LineNode, type ShapeNode } from "./geometry";
import { layerRows } from "./layers";
import { deriveScene } from "./scene";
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

describe("container model and hierarchy", () => {
  it("has safe defaults and validates remote settings", () => {
    expect(parseContainer(null)).toMatchObject({
      layout: "free",
      zone: "none",
      weight: 1,
      encryption: { on: false, protocol: "TLS", lockMarks: true },
    });
    expect(
      parseContainer({
        layout: "weird",
        weight: Infinity,
        color: "url(x)",
        zone: "unknown",
        encryption: { protocol: "FTP" },
      }),
    ).toEqual(parseContainer(null));
    expect(parseContainer({ weight: -5 }).weight).toBe(0);
  });
  it("zone applies default tint while protocol toggles keep other settings", () => {
    const next = patchContainer(parseContainer(null), {
      zone: "dmz",
      encryption: { on: true, protocol: "mTLS" },
    });
    expect(next.color).toBe("#de8a84");
    expect(patchContainer(next, { encryption: { lockMarks: false } }).encryption).toEqual({
      on: true,
      protocol: "mTLS",
      lockMarks: false,
    });
  });
  it("round trips settings, parent and children through Yjs and clipboard", () => {
    const doc = new Y.Doc();
    addNode(doc, box("c"), "c");
    addNode(doc, box("child", "rect", "c"), "child");
    const read = readNodes(doc);
    expect(read[0]?.type).toBe("container");
    expect(frameTree(read).parent.get("child")).toBe("c");
    const pasted = readClipboard(serializeNodes(read)).nodes;
    expect(pasted).toEqual(read);
  });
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
  it("prevents cycles and caps container depth independent of frame levels", () => {
    const nodes = [
      box("sheet", "frame"),
      box("one", "container", "sheet"),
      box("two", "container", "one"),
      box("three", "container", "two"),
      box("four", "container", "three"),
      box("fifth"),
    ];
    const tree = frameTree(nodes);
    expect(containerDepth(nodes, tree, "four")).toBe(4);
    expect(canContain(nodes, tree, "four", ["fifth"])).toBe(false);
    expect(canContain(nodes, tree, "four", ["one"])).toBe(false);
    expect(canContain(nodes, tree, "three", ["fifth"])).toBe(true);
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
  it("keeps printable frames and diagram objects out of containers", () => {
    const nodes = [box("c"), box("sheet", "frame"), box("seq", "sequence"), box("er", "datamodel")];
    const tree = frameTree(nodes);
    for (const id of ["sheet", "seq", "er"]) expect(canContain(nodes, tree, "c", [id])).toBe(false);
  });
  it("uses block centre for entering and leaving, without clipping children", () => {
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
  });
  it("drawing captures only complete eligible siblings, not outside blocks or sheets", () => {
    const nodes = [
      box("f", "frame"),
      box("full", "rect", "f", { x: 40, y: 40, width: 80, height: 60 }),
      box("partial", "rect", "f", { x: 250, y: 40, width: 80, height: 60 }),
      box("wrong-level", "rect", undefined, { x: 40, y: 40, width: 80, height: 60 }),
    ];
    expect(
      capturedChildren(nodes, frameTree(nodes), { x: 20, y: 20, width: 280, height: 180 }, "f"),
    ).toEqual(["full"]);
    expect(containerBounds([nodes[1] as StyledNode])).toMatchObject({
      x: 24,
      y: 0,
      width: 160,
      height: 116,
    });
  });
  it("selects its header/border while interior permits child selection and marquee", () => {
    const c = box("c");
    expect(hitTest(c, { x: 200, y: 20 }, 3)).toBe(true);
    expect(hitTest(c, { x: 1, y: 200 }, 3)).toBe(true);
    expect(hitTest(c, { x: 200, y: 200 }, 3)).toBe(false);
  });
});

describe("automatic container layouts", () => {
  const family = (layout: "free" | "rows" | "treemap"): StyledNode[] => [
    box("root", "container", undefined, { container: parseContainer({ layout }) }),
    box("a", "container", "root", { x: 30, y: 50, width: 200, height: 200 }),
    box("b", "container", "root", { x: 260, y: 50, width: 200, height: 200 }),
    box("ab", "rect", "a", { x: 60, y: 90, width: 80, height: 40 }),
    box("bb", "rect", "b", { x: 300, y: 90, width: 80, height: 40 }),
  ];
  it("leaves the free layout untouched", () =>
    expect(containerLayoutPatches(family("free"), frameTree(family("free"))).size).toBe(0));
  it("lays child containers in full-width rows and translates descendants", () => {
    const nodes = family("rows"),
      patches = containerLayoutPatches(nodes, frameTree(nodes));
    expect(patches.get("a")).toMatchObject({ x: 16, y: 40, width: 768 });
    expect(patches.get("b")?.width).toBe(768);
    expect(patches.get("ab")).toEqual({ x: 46, y: 80 });
    expect(patches.get("bb")?.y).toBeGreaterThan(patches.get("ab")?.y ?? 0);
  });
  it("counts descendant blocks and every touching edge, and supports zero manual weight", () => {
    const nodes = [...family("treemap"), line("edge", "ab", "bb"), line("edge2", "ab", "outside")];
    const tree = frameTree(nodes);
    expect(containerWeight(nodes, tree, "a", "blocks")).toBe(1);
    expect(containerWeight(nodes, tree, "a", "edges")).toBe(2);
    expect(containerWeight(nodes, tree, "b", "edges")).toBe(1);
    const a = nodes.find((node) => node.id === "a") as StyledNode & ShapeNode;
    a.container = parseContainer({ weight: 0 });
    expect(containerWeight(nodes, tree, "a", "manual")).toBe(0);
  });
  it("retains name area for zero weight and recalculates after child count changes", () => {
    const nodes = family("treemap");
    const root = nodes[0] as StyledNode & ShapeNode;
    root.container = parseContainer({ layout: "treemap", treemapWeight: "manual" });
    const a = nodes[1] as StyledNode & ShapeNode;
    a.container = parseContainer({ weight: 0 });
    const b = nodes[2] as StyledNode & ShapeNode;
    b.container = parseContainer({ weight: 100 });
    const first = containerLayoutPatches(nodes, frameTree(nodes));
    expect((first.get("a")?.width ?? 0) * (first.get("a")?.height ?? 0)).toBeGreaterThan(6000);
    const added = [...nodes, box("c", "container", "root")];
    expect(containerLayoutPatches(added, frameTree(added)).get("b")).not.toEqual(first.get("b"));
  });
  it("keeps the design's 6/5/3/2/1 treemap weights proportional above the caption minimum", () => {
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
    for (let i = 1; i < areas.length; i++) expect(areas[i - 1]).toBeGreaterThan(areas[i] ?? 0);
  });
  it("derives the same layout on remote open without mutating stored nodes", () => {
    const nodes = family("rows");
    const before = structuredClone(nodes);
    const first = deriveScene(nodes);
    const remote = deriveScene(structuredClone(nodes));
    expect(first.nodes).toEqual(remote.nodes);
    expect(nodes).toEqual(before);
    expect(first.nodes.find((node) => node.id === "a")).toMatchObject({ x: 16, width: 768 });
  });
  it("bakes grown parent, nested blocks and free line paths before returning to free layout", () => {
    const nodes = family("rows");
    Object.assign(nodes[0] as StyledNode, { width: 120, height: 100 });
    nodes.push({
      ...line("inner"),
      x1: 50,
      y1: 150,
      x2: 150,
      y2: 150,
      points: [
        { x: 50, y: 150 },
        { x: 100, y: 160 },
        { x: 150, y: 150 },
      ],
    });
    const scene = deriveScene(nodes);
    const baked = containerGeometryPatches(scene.nodes, scene.tree, ["root"]);
    const stored = nodes.map((node) => ({
      ...node,
      ...baked.get(node.id),
      ...(node.id === "root" && { container: parseContainer({ layout: "free" }) }),
    })) as StyledNode[];
    const reopened = deriveScene(stored);
    expect(containerGeometryPatches(reopened.nodes, reopened.tree, ["root"])).toEqual(baked);
    expect(baked.get("root")).toMatchObject({ width: 160, height: 176 });
    expect(baked.get("inner")).toMatchObject({ x1: 36, y1: 140 });
    expect(baked.get("inner")?.points?.[1]).toEqual({ x: 86, y: 150 });
  });
  it("keeps deeper descendants in place when dissolving the automatic parent", () => {
    const nodes = family("rows");
    const scene = deriveScene(nodes);
    const baked = containerGeometryPatches(scene.nodes, scene.tree, ["root"]);
    const released = nodes
      .filter((node) => node.id !== "root")
      .map((node) => ({
        ...node,
        ...baked.get(node.id),
        ...(node.type !== "line" && node.parent === "root" && { parent: undefined }),
      })) as StyledNode[];
    const reopened = deriveScene(released);
    for (const node of reopened.nodes) expect(node).toMatchObject(baked.get(node.id) ?? {});
    expect(reopened.nodes.find((node) => node.id === "ab")).toMatchObject({ x: 46, y: 80 });
  });
  it("uses the selected measure for weight captions and preserves zero manual weights", () => {
    const nodes = family("treemap");
    const root = nodes[0] as StyledNode & ShapeNode;
    root.container = parseContainer({
      layout: "treemap",
      showWeight: true,
      treemapWeight: "blocks",
    });
    const tree = frameTree(nodes);
    expect([...containerCaptionWeights(nodes, tree)]).toEqual([
      ["a", 1],
      ["b", 1],
    ]);
    root.container = parseContainer({ ...root.container, treemapWeight: "manual" });
    (nodes[1] as StyledNode & ShapeNode).container = parseContainer({ weight: 0 });
    expect(containerCaptionWeights(nodes, tree).get("a")).toBe(0);
    expect(containerCaption("Ingest", 6)).toBe("Ingest · 6");
    expect(containerCaption("Ingest", 0)).toBe("Ingest · 0");
    expect(containerCaption("Ingest")).toBe("Ingest");
    root.container = parseContainer({ ...root.container, showWeight: false });
    expect(containerCaptionWeights(nodes, tree).size).toBe(0);
  });
});

describe("independent encrypted boundaries", () => {
  it("marks every crossed nested boundary and keeps protocol pills when locks are hidden", () => {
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
    expect(marks).toHaveLength(4);
    expect(
      marks?.filter((mark) => mark.label === "mTLS").every((mark) => mark.lock === false),
    ).toBe(true);
    expect(containerCrossingCount(nodes, outer)).toBe(1);
  });
  it("does not mark plain containers and counts edges independently of encryption", () => {
    const nodes = [box("plain"), line("edge")];
    expect(containerBoundaryMarks(nodes).size).toBe(0);
    expect(containerCrossingCount(nodes, nodes[0] as ShapeNode)).toBe(1);
  });
});
