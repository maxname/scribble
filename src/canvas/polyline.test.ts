import { describe, expect, it } from "vitest";
import { hitTest, type LineNode, linePath, moveNode, nodeBounds } from "./geometry";
import {
  insertBend,
  moveBend,
  removeBend,
  segmentAt,
  segmentMidpoints,
  simplifyBends,
  subtractBox,
} from "./polyline";

// An L-shaped connector: (0,0) → (96,0) → (96,64).
const elbow: LineNode = {
  id: "l",
  type: "line",
  x1: 0,
  y1: 0,
  x2: 96,
  y2: 64,
  points: [{ x: 96, y: 0 }],
};

describe("bent lines in geometry", () => {
  it("lists the full path and bounds all vertices", () => {
    expect(linePath(elbow)).toEqual([
      { x: 0, y: 0 },
      { x: 96, y: 0 },
      { x: 96, y: 64 },
    ]);
    expect(nodeBounds({ ...elbow, points: [{ x: 160, y: -32 }] })).toEqual({
      x: 0,
      y: -32,
      width: 160,
      height: 96,
    });
  });

  it("hit-tests every segment, not the chord", () => {
    expect(hitTest(elbow, { x: 96, y: 40 }, 4)).toBe(true);
    expect(hitTest(elbow, { x: 48, y: 32 }, 4)).toBe(false); // on the start–end chord
  });

  it("moves bends with the line", () => {
    expect(moveNode(elbow, 16, 16).points).toEqual([{ x: 112, y: 16 }]);
  });
});

describe("bend editing", () => {
  it("finds segments and their midpoints", () => {
    expect(segmentAt(elbow, { x: 50, y: 2 }, 4)).toBe(0);
    expect(segmentAt(elbow, { x: 97, y: 30 }, 4)).toBe(1);
    expect(segmentAt(elbow, { x: 40, y: 40 }, 4)).toBe(-1);
    expect(segmentMidpoints(elbow)).toEqual([
      { x: 48, y: 0 },
      { x: 96, y: 32 },
    ]);
  });

  it("inserts, moves (snapped, optionally constrained) and removes bends", () => {
    const two = insertBend(elbow, 1, { x: 96, y: 32 });
    expect(two.points).toEqual([
      { x: 96, y: 0 },
      { x: 96, y: 32 },
    ]);
    expect(moveBend(two, 1, { x: 130, y: 37 }).points?.[1]).toEqual({ x: 128, y: 32 });
    // Shift: 0/45/90° from the previous vertex (96,0).
    expect(moveBend(two, 1, { x: 140, y: 6 }, { constrain: true }).points?.[1]).toEqual({
      x: 144,
      y: 0,
    });
    expect(removeBend(two, 0).points).toEqual([{ x: 96, y: 32 }]);
  });

  it("drops bends that are collinear with or on top of their neighbours", () => {
    const straightened = { ...elbow, x2: 192, y2: 0 }; // bend now on the straight line
    expect(simplifyBends(straightened).points).toEqual([]);
    expect(
      simplifyBends({
        ...elbow,
        points: [
          { x: 0, y: 0 },
          { x: 96, y: 0 },
        ],
      }).points,
    ).toEqual([{ x: 96, y: 0 }]);
    // A real corner and a backtracking spike stay.
    expect(simplifyBends(elbow).points).toEqual([{ x: 96, y: 0 }]);
    expect(simplifyBends({ ...elbow, x2: 0, y2: 0 }).points).toEqual([{ x: 96, y: 0 }]);
  });
});

describe("subtractBox", () => {
  const box = { x: 40, y: -10, width: 20, height: 20 };
  it("cuts a segment crossing the box into two", () => {
    expect(
      subtractBox(
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ],
        box,
      ),
    ).toEqual([
      [
        { x: 0, y: 0 },
        { x: 40, y: 0 },
      ],
      [
        { x: 60, y: 0 },
        { x: 100, y: 0 },
      ],
    ]);
  });
  it("keeps a path that misses the box and drops parts inside it", () => {
    const path = [
      { x: 0, y: 50 },
      { x: 100, y: 50 },
    ];
    expect(subtractBox(path, box)).toEqual([path]);
    expect(
      subtractBox(
        [
          { x: 45, y: 0 },
          { x: 50, y: 0 },
        ],
        box,
      ),
    ).toEqual([]);
  });
  it("keeps bends outside the box joined", () => {
    const round = (pieces: { x: number; y: number }[][]) =>
      pieces.map((piece) => piece.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })));
    expect(
      round(
        subtractBox(
          [
            { x: 0, y: 100 },
            { x: 50, y: 100 },
            { x: 50, y: -100 },
          ],
          box,
        ),
      ),
    ).toEqual([
      [
        { x: 0, y: 100 },
        { x: 50, y: 100 },
        { x: 50, y: 10 },
      ],
      [
        { x: 50, y: -10 },
        { x: 50, y: -100 },
      ],
    ]);
  });
});
