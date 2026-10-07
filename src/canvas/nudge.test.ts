import { describe, expect, it } from "vitest";
import type { Point } from "./geometry";
import { NUDGE_GAP, nudgePaths } from "./nudge";

// Two connectors leaving a side at y = 0 and y = 20, both turning down on x = 100.
const upper: Point[] = [
  { x: 0, y: 0 },
  { x: 16, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 200 },
  { x: 300, y: 200 },
];
const lower: Point[] = [
  { x: 0, y: 20 },
  { x: 16, y: 20 },
  { x: 100, y: 20 },
  { x: 100, y: 100 },
  { x: 300, y: 100 },
];

const crosses = (h: [Point, Point], v: [Point, Point]) => {
  const [x1, x2] = [Math.min(h[0].x, h[1].x), Math.max(h[0].x, h[1].x)];
  const [y1, y2] = [Math.min(v[0].y, v[1].y), Math.max(v[0].y, v[1].y)];
  return v[0].x > x1 && v[0].x < x2 && h[0].y > y1 && h[0].y < y2;
};

describe("nudgePaths", () => {
  it("spreads overlapping runs of different connectors apart", () => {
    const [a, b] = nudgePaths([upper, lower]) as [Point[], Point[]];
    const ax = (a[2] as Point).x;
    const bx = (b[2] as Point).x;
    expect(Math.abs(ax - bx)).toBe(NUDGE_GAP);
    // Ends and stubs stay.
    expect(a[0]).toEqual(upper[0]);
    expect(a[1]).toEqual(upper[1]);
    expect(a.at(-1)).toEqual(upper.at(-1));
  });

  it("orders the bundle so the connectors do not cross", () => {
    const [a, b] = nudgePaths([upper, lower]) as [Point[], Point[]];
    // The lower connector's horizontal run must not cross the upper's vertical one.
    expect(crosses([b[1] as Point, b[2] as Point], [a[2] as Point, a[3] as Point])).toBe(false);
    expect(crosses([a[3] as Point, a[4] as Point], [b[2] as Point, b[3] as Point])).toBe(false);
  });

  it("leaves lone and non-overlapping runs alone", () => {
    const far = upper.map((p) => ({ x: p.x, y: p.y + 1000 }));
    expect(nudgePaths([upper, far])).toEqual([upper, far]);
  });
});
