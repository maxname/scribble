import { describe, expect, it } from "vitest";
import {
  boxFromDrag,
  boxHandlePoint,
  constrainAngle,
  DEFAULT_SIZE,
  GRID,
  hitTest,
  type LineNode,
  lineFromDrag,
  moveLineEnd,
  moveNode,
  nodeBounds,
  resizeBox,
  type ShapeNode,
  snap,
  snapPoint,
  topmostAt,
} from "./geometry";

const rect = (x: number, y: number, width: number, height: number): ShapeNode => ({
  id: "r",
  type: "rect",
  x,
  y,
  width,
  height,
});

const line = (x1: number, y1: number, x2: number, y2: number): LineNode => ({
  id: "l",
  type: "line",
  x1,
  y1,
  x2,
  y2,
});

describe("snap", () => {
  it("rounds to the 16px grid", () => {
    expect(GRID).toBe(16);
    expect(snap(7)).toBe(0);
    expect(snap(8)).toBe(16);
    expect(snap(23.9)).toBe(16);
    expect(snap(-9)).toBe(-16);
    expect(snap(-7)).toBe(0);
  });
});

describe("boxFromDrag", () => {
  it("snaps both corners and normalizes any drag direction", () => {
    expect(boxFromDrag({ x: 3, y: 5 }, { x: 98, y: 61 })).toEqual({
      x: 0,
      y: 0,
      width: 96,
      height: 64,
    });
    expect(boxFromDrag({ x: 98, y: 61 }, { x: 3, y: 5 })).toEqual({
      x: 0,
      y: 0,
      width: 96,
      height: 64,
    });
  });

  it("makes a square with Shift, growing toward the pointer", () => {
    expect(boxFromDrag({ x: 0, y: 0 }, { x: 96, y: 32 }, { square: true })).toEqual({
      x: 0,
      y: 0,
      width: 96,
      height: 96,
    });
    expect(boxFromDrag({ x: 0, y: 0 }, { x: -32, y: 64 }, { square: true })).toEqual({
      x: -64,
      y: 0,
      width: 64,
      height: 64,
    });
  });

  it("gives a click a default size and a flat drag a minimal height", () => {
    expect(boxFromDrag({ x: 20, y: 20 }, { x: 21, y: 22 })).toEqual({
      x: 16,
      y: 16,
      width: DEFAULT_SIZE,
      height: DEFAULT_SIZE,
    });
    expect(boxFromDrag({ x: 0, y: 0 }, { x: 64, y: 2 })).toEqual({
      x: 0,
      y: 0,
      width: 64,
      height: 16,
    });
  });
});

describe("lines", () => {
  it("snaps endpoints and gives a click a default length", () => {
    expect(lineFromDrag({ x: 1, y: 1 }, { x: 70, y: 40 })).toEqual({
      x1: 0,
      y1: 0,
      x2: 64,
      y2: 48,
    });
    expect(lineFromDrag({ x: 1, y: 1 }, { x: 2, y: 2 })).toEqual({
      x1: 0,
      y1: 0,
      x2: DEFAULT_SIZE,
      y2: 0,
    });
  });

  it("constrains to 0/45/90 degrees with Shift", () => {
    expect(constrainAngle({ x: 0, y: 0 }, { x: 100, y: 10 })).toEqual({ x: 100, y: 0 });
    expect(constrainAngle({ x: 0, y: 0 }, { x: 10, y: -100 })).toEqual({ x: 0, y: -100 });
    expect(constrainAngle({ x: 0, y: 0 }, { x: 60, y: -50 })).toEqual({ x: 60, y: -60 });
    expect(lineFromDrag({ x: 0, y: 0 }, { x: 70, y: 60 }, { constrain: true })).toEqual({
      x1: 0,
      y1: 0,
      x2: 64,
      y2: 64,
    });
  });
});

describe("hitTest", () => {
  it("picks closed shapes anywhere inside, with tolerance at the edge", () => {
    const r = rect(0, 0, 100, 50);
    expect(hitTest(r, { x: 50, y: 25 }, 4)).toBe(true);
    expect(hitTest(r, { x: 103, y: 25 }, 4)).toBe(true);
    expect(hitTest(r, { x: 110, y: 25 }, 4)).toBe(false);
  });

  it("follows the ellipse outline, not its bounding box", () => {
    const e: ShapeNode = { ...rect(0, 0, 100, 100), type: "ellipse" };
    expect(hitTest(e, { x: 50, y: 50 }, 2)).toBe(true);
    expect(hitTest(e, { x: 4, y: 4 }, 2)).toBe(false);
  });

  it("follows the triangle (apex at the top centre)", () => {
    const t: ShapeNode = { ...rect(0, 0, 100, 100), type: "triangle" };
    expect(hitTest(t, { x: 50, y: 60 }, 2)).toBe(true);
    expect(hitTest(t, { x: 5, y: 5 }, 2)).toBe(false);
    expect(hitTest(t, { x: 50, y: 101 }, 2)).toBe(true);
  });

  it("picks lines near the segment only", () => {
    const l = line(0, 0, 100, 0);
    expect(hitTest(l, { x: 50, y: 3 }, 4)).toBe(true);
    expect(hitTest(l, { x: 50, y: 6 }, 4)).toBe(false);
    expect(hitTest(l, { x: 106, y: 0 }, 4)).toBe(false);
  });

  it("returns the topmost node", () => {
    const below = { ...rect(0, 0, 100, 100), id: "below" };
    const above = { ...rect(50, 50, 100, 100), id: "above" };
    expect(topmostAt([below, above], { x: 60, y: 60 }, 0)?.id).toBe("above");
    expect(topmostAt([below, above], { x: 10, y: 10 }, 0)?.id).toBe("below");
    expect(topmostAt([below, above], { x: 500, y: 500 }, 0)).toBeUndefined();
  });
});

describe("moveNode", () => {
  it("keeps shapes on the grid", () => {
    expect(moveNode(rect(16, 16, 32, 32), 10, 26)).toMatchObject({ x: 32, y: 48 });
  });

  it("moves both line ends by the same snapped delta", () => {
    expect(moveNode(line(0, 0, 64, 32), 18, -7)).toMatchObject({ x1: 16, y1: 0, x2: 80, y2: 32 });
  });
});

describe("resizeBox", () => {
  const box = { x: 0, y: 0, width: 96, height: 64 };

  it("moves only the dragged edges", () => {
    expect(resizeBox(box, "se", { x: 130, y: 100 })).toEqual({
      x: 0,
      y: 0,
      width: 128,
      height: 96,
    });
    expect(resizeBox(box, "n", { x: 999, y: -30 })).toEqual({
      x: 0,
      y: -32,
      width: 96,
      height: 96,
    });
    expect(resizeBox(box, "w", { x: 32, y: 999 })).toEqual({ x: 32, y: 0, width: 64, height: 64 });
  });

  it("flips when dragged past the opposite side", () => {
    expect(resizeBox(box, "e", { x: -32, y: 0 })).toEqual({ x: -32, y: 0, width: 32, height: 64 });
  });

  it("never collapses to zero size", () => {
    expect(resizeBox(box, "e", { x: 0, y: 0 })).toMatchObject({ width: 16 });
  });

  it("keeps a square with Shift on corner handles", () => {
    expect(resizeBox(box, "se", { x: 160, y: 80 }, { square: true })).toEqual({
      x: 0,
      y: 0,
      width: 160,
      height: 160,
    });
    expect(resizeBox(box, "nw", { x: 64, y: -64 }, { square: true })).toEqual({
      x: -32,
      y: -64,
      width: 128,
      height: 128,
    });
  });

  it("places handles on corners and edge midpoints", () => {
    expect(boxHandlePoint(box, "ne")).toEqual({ x: 96, y: 0 });
    expect(boxHandlePoint(box, "s")).toEqual({ x: 48, y: 64 });
  });
});

describe("moveLineEnd", () => {
  it("moves one end onto the grid, optionally angle-constrained", () => {
    const l = line(0, 0, 64, 0);
    expect(moveLineEnd(l, "end", { x: 70, y: 30 })).toMatchObject({ x2: 64, y2: 32 });
    expect(moveLineEnd(l, "start", { x: 64, y: 70 }, { constrain: true })).toMatchObject({
      x1: 64,
      y1: 64,
    });
  });
});

describe("nodeBounds", () => {
  it("normalizes line bounds", () => {
    expect(nodeBounds(line(64, 32, 0, 0))).toEqual({ x: 0, y: 0, width: 64, height: 32 });
  });
});

// «Привязка к сетке» off: the editor passes a step of 1 (whole px).
describe("without the grid", () => {
  it("draws, resizes and moves ends to whole px", () => {
    expect(boxFromDrag({ x: 10.4, y: 7 }, { x: 53, y: 41.6 }, { grid: 1 })).toEqual({
      x: 10,
      y: 7,
      width: 43,
      height: 35,
    });
    expect(lineFromDrag({ x: 3, y: 5 }, { x: 70.2, y: 5 }, { grid: 1 })).toEqual({
      x1: 3,
      y1: 5,
      x2: 70,
      y2: 5,
    });
    expect(resizeBox(rect(0, 0, 96, 64), "se", { x: 101, y: 70 }, { grid: 1 })).toEqual({
      x: 0,
      y: 0,
      width: 101,
      height: 70,
    });
    expect(moveLineEnd(line(0, 0, 64, 0), "end", { x: 37, y: 9 }, { grid: 1 })).toMatchObject({
      x2: 37,
      y2: 9,
    });
    expect(snapPoint({ x: 37.4, y: 9.6 }, 1)).toEqual({ x: 37, y: 10 });
    // The default step is still the grid.
    expect(snapPoint({ x: 37, y: 9 })).toEqual({ x: 32, y: 16 });
  });
});
