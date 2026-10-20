import { describe, expect, it } from "vitest";
import type { StyledLine, StyledShape } from "./connectors";
import {
  ancestors,
  descendants,
  drawOrder,
  dropGroup,
  frameAt,
  frameTree,
  newFrameName,
  outermost,
  toFront,
  visibleAt,
} from "./frames";
import { DEFAULT_STYLE } from "./style";

const node = (
  id: string,
  type: StyledShape["type"],
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Partial<StyledShape> = {},
): StyledShape => ({ id, type, x, y, width, height, style: DEFAULT_STYLE, text: "", ...extra });
const line = (id: string, x1: number, y1: number, x2: number, y2: number): StyledLine => ({
  id,
  type: "line",
  x1,
  y1,
  x2,
  y2,
  style: DEFAULT_STYLE,
  text: "",
});

// Frame A (0..400) holds frame B (40..240) holding box b; box a is in A.
const A = node("A", "frame", 0, 0, 400, 400);
const B = node("B", "frame", 40, 40, 200, 200, { parent: "A" });
const a = node("a", "rect", 300, 300, 50, 50, { parent: "A" });
const b = node("b", "rect", 80, 80, 50, 50, { parent: "B" });
const outside = node("o", "rect", 600, 0, 50, 50);

describe("frameTree", () => {
  it("follows explicit parents and ignores missing, non-frame or cyclic ones", () => {
    const stray = node("s", "rect", 0, 0, 10, 10, { parent: "gone" });
    const inBox = node("x", "rect", 0, 0, 10, 10, { parent: "a" });
    const tree = frameTree([A, B, a, b, outside, stray, inBox]);
    expect(Object.fromEntries(tree.parent)).toEqual({ B: "A", a: "A", b: "B" });
    expect(tree.children.get("A")).toEqual(["B", "a"]);

    const p = node("P", "frame", 0, 0, 10, 10, { parent: "Q" });
    const q = node("Q", "frame", 0, 0, 10, 10, { parent: "P" });
    const cyclic = frameTree([p, q]);
    expect(cyclic.parent.size).toBe(1); // one link broken: no cycle
  });

  it("puts a line in the deepest frame holding both its ends, else on the page", () => {
    const inner = line("l1", 90, 90, 200, 200); // both ends in B
    const across = line("l2", 90, 90, 350, 350); // B and A: in A
    const out = line("l3", 90, 90, 620, 20); // A and the page: on the page
    const tree = frameTree([A, B, a, b, outside, inner, across, out]);
    expect(tree.parent.get("l1")).toBe("B");
    expect(tree.parent.get("l2")).toBe("A");
    expect(tree.parent.has("l3")).toBe(false);
  });
});

describe("drawing order and selections", () => {
  it("draws each frame's content right after it, siblings in z-order", () => {
    const nodes = [b, outside, A, a, B]; // z-order scrambled
    const tree = frameTree(nodes);
    expect(drawOrder(nodes, tree).map((n) => n.id)).toEqual(["o", "A", "a", "B", "b"]);
  });

  it("collects descendants and ancestors, and keeps only outermost ids", () => {
    const tree = frameTree([A, B, a, b]);
    expect([...descendants(tree, ["A"])].sort()).toEqual(["B", "a", "b"]);
    expect(ancestors(tree, "b")).toEqual(["B", "A"]);
    expect(outermost(tree, ["b", "A", "o"])).toEqual(["A", "o"]);
  });
});

describe("dropping into frames", () => {
  const nodes = [A, B, a, b, outside];
  const tree = frameTree(nodes);

  it("finds the innermost frame under the point", () => {
    expect(frameAt(nodes, tree, { x: 100, y: 100 })).toBe("B");
    expect(frameAt(nodes, tree, { x: 350, y: 20 })).toBe("A");
    expect(frameAt(nodes, tree, { x: 700, y: 700 })).toBeNull();
  });

  it("never drops a frame into itself or its own content", () => {
    expect(frameAt(nodes, tree, { x: 100, y: 100 }, new Set(["A"]))).toBeNull();
    expect(frameAt(nodes, tree, { x: 100, y: 100 }, new Set(["B"]))).toBe("A");
  });

  it("skips frames cut off by a clipping ancestor", () => {
    // C hangs out of B (which clips) beyond x = 240.
    const C = node("C", "frame", 200, 60, 120, 60, { parent: "B" });
    const all = [A, B, C];
    const clipped = frameTree(all);
    expect(visibleAt(all, clipped, "C", { x: 300, y: 80 })).toBe(false);
    expect(frameAt(all, clipped, { x: 300, y: 80 })).toBe("A");
    const open = [A, { ...B, clip: false }, C];
    expect(frameAt(open, frameTree(open), { x: 300, y: 80 })).toBe("C");
  });
});

describe("stacking after a drop", () => {
  it("brings the dropped shapes forward together with their lines, in order", () => {
    // Page: p (another shape), x and y with a line l between them on top, and
    // an unrelated line u. x and y are dropped into frame A.
    const p = node("p", "rect", 600, 0, 50, 50);
    const x = node("x", "rect", 600, 100, 50, 50);
    const y = node("y", "rect", 700, 100, 50, 50);
    const l: StyledLine = {
      ...line("l", 650, 125, 700, 125),
      startBinding: { nodeId: "x", side: null },
      endBinding: { nodeId: "y", side: null },
    };
    const u = line("u", 600, 300, 700, 300);
    const nodes = [A, x, l, p, y, u];
    const tree = frameTree(nodes);
    const group = dropGroup(nodes, tree, ["x", "y"], ["x", "y"]);
    expect([...group].sort()).toEqual(["l", "x", "y"]);
    // The line stays above both shapes (it was above x, and comes with them).
    expect(toFront(["A", "x", "y", "l", "p", "u"], group)).toEqual(["A", "p", "u", "x", "y", "l"]);
  });

  it("takes a dropped frame's content along", () => {
    const tree = frameTree([A, B, a, b]);
    expect([...dropGroup([A, B, a, b], tree, ["B"], ["B"])].sort()).toEqual(["B", "b"]);
  });
});

describe("newFrameName", () => {
  it("numbers new frames on from those there are", () => {
    expect(newFrameName(0)).toBe("Фрейм 1");
    expect(newFrameName(2)).toBe("Фрейм 3");
  });
});
