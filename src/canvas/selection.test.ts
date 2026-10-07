import { describe, expect, it } from "vitest";
import type { LineNode, ShapeNode } from "./geometry";
import {
  groupDelta,
  marqueeBox,
  nodesInBox,
  toggled,
  translateNode,
  unionBounds,
} from "./selection";

const rect = (id: string, x: number, y: number, w = 32, h = 32): ShapeNode => ({
  id,
  type: "rect",
  x,
  y,
  width: w,
  height: h,
});
const line: LineNode = { id: "l", type: "line", x1: 64, y1: 64, x2: 0, y2: 96 };

describe("marquee selection", () => {
  it("normalizes the drag box", () => {
    expect(marqueeBox({ x: 50, y: 40 }, { x: 10, y: 0 })).toEqual({
      x: 10,
      y: 0,
      width: 40,
      height: 40,
    });
  });

  it("selects only fully contained nodes", () => {
    const zone = rect("zone", 0, 0, 400, 400);
    const inner = rect("inner", 100, 100);
    const half = rect("half", 190, 100, 40, 32);
    const box = { x: 90, y: 90, width: 120, height: 60 };
    expect(nodesInBox([zone, inner, half, line], box).map((n) => n.id)).toEqual(["inner"]);
    expect(nodesInBox([line], { x: -1, y: 60, width: 70, height: 40 })).toEqual([line]);
  });
});

describe("group moves", () => {
  it("snaps the grabbed node and moves the rest by the same delta", () => {
    expect(groupDelta(rect("a", 16, 16), 10, 26)).toEqual({ x: 16, y: 32 });
    const offGrid = rect("b", 5, 5);
    expect(translateNode(offGrid, 16, 32)).toMatchObject({ x: 21, y: 37 });
    expect(translateNode(line, 16, -16)).toMatchObject({ x1: 80, y1: 48, x2: 16, y2: 80 });
  });

  it("measures the group's bounds", () => {
    expect(unionBounds([])).toBeNull();
    expect(
      unionBounds([
        { x: 0, y: 0, width: 10, height: 10 },
        { x: 20, y: -5, width: 5, height: 5 },
      ]),
    ).toEqual({ x: 0, y: -5, width: 25, height: 15 });
  });

  it("toggles membership", () => {
    expect(toggled(["a", "b"], "a")).toEqual(["b"]);
    expect(toggled(["a"], "c")).toEqual(["a", "c"]);
  });
});
