import { seededRandom } from "@shared/testing";
import { describe, expect, it } from "vitest";
import type { Point } from "./geometry";
import { clusters, NUDGE_GAP, nudgePaths } from "./nudge";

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

  it("spaces nearby brackets evenly, outwards and nested", () => {
    // Three connectors leaving left sides and coming back in from the left:
    // runs at x = 112, 112 and 127, spanning 520, 430 and 190.
    const bracket = (x: number, y1: number, y2: number): Point[] => [
      { x: x + 18, y: y1 },
      { x, y: y1 },
      { x, y: y2 },
      { x: x + 18, y: y2 },
    ];
    const longest = bracket(112, 820, 300);
    const middle = bracket(112, 742, 312);
    const shortest = bracket(127, 330, 520);
    const [a, b, c] = nudgePaths([longest, middle, shortest]) as [Point[], Point[], Point[]];
    const x = (path: Point[]) => (path[1] as Point).x;
    // Innermost stays, the others step out by the gap, nested by span.
    expect(x(c)).toBe(127);
    expect(x(b)).toBe(127 - NUDGE_GAP);
    expect(x(a)).toBe(127 - 2 * NUDGE_GAP);
    // Ends untouched.
    expect(a[0]).toEqual(longest[0]);
    expect(a.at(-1)).toEqual(longest.at(-1));
  });

  it("separates a bracket from a through run that passes just beside it", () => {
    // A bracket out of a shape's left side and back (opens to +x), and a
    // connector from the left climbing past it 2px away.
    const bracket: Point[] = [
      { x: 200, y: 300 },
      { x: 184, y: 300 },
      { x: 184, y: 100 },
      { x: 200, y: 100 },
    ];
    const through: Point[] = [
      { x: 0, y: 280 },
      { x: 186, y: 280 },
      { x: 186, y: 50 },
      { x: 400, y: 50 },
      { x: 400, y: 80 },
    ];
    const [a, b] = nudgePaths([bracket, through]) as [Point[], Point[]];
    const bracketX = (a[1] as Point).x;
    const throughX = (b[1] as Point).x;
    // The bracket stays next to its shape; the through run goes outside it
    // (and so does not cross the bracket's stubs).
    expect(bracketX).toBe(184);
    expect(throughX).toBe(184 - NUDGE_GAP);
    expect((a[2] as Point).x).toBe(bracketX);
  });

  it("does not push a line into the next one when spreading", () => {
    // A through run 2px beside a bracket, and another line exactly a gap
    // outside the bracket: all three end up a gap apart.
    const bracket: Point[] = [
      { x: 200, y: 300 },
      { x: 184, y: 300 },
      { x: 184, y: 100 },
      { x: 200, y: 100 },
    ];
    const through: Point[] = [
      { x: 0, y: 280 },
      { x: 186, y: 280 },
      { x: 186, y: 50 },
      { x: 400, y: 50 },
      { x: 400, y: 80 },
    ];
    const outer: Point[] = [
      { x: 150, y: 0 },
      { x: 150, y: 20 },
      { x: 184 - NUDGE_GAP, y: 20 },
      { x: 184 - NUDGE_GAP, y: 260 },
      { x: 120, y: 260 },
      { x: 120, y: 400 },
    ];
    const [a, b, c] = nudgePaths([bracket, through, outer]) as [Point[], Point[], Point[]];
    const xs = [(c[2] as Point).x, (b[1] as Point).x, (a[1] as Point).x];
    expect(xs).toEqual([184 - 2 * NUDGE_GAP, 184 - NUDGE_GAP, 184]);
  });

  it("orders a shared track by where the lines turn off it, so they do not cross", () => {
    // Two lines climb the same track x = 100 from below and both turn right
    // at the top: the one going higher must be on the left (outside the
    // turn), whatever order they came in.
    const higher: Point[] = [
      { x: 140, y: 400 },
      { x: 140, y: 384 },
      { x: 100, y: 384 },
      { x: 100, y: 0 },
      { x: 300, y: 0 },
    ];
    const lower: Point[] = [
      { x: 60, y: 400 },
      { x: 60, y: 384 },
      { x: 100, y: 384 },
      { x: 100, y: 100 },
      { x: 300, y: 100 },
    ];
    const [h, l] = nudgePaths([higher, lower]) as [Point[], Point[]];
    expect((h[2] as Point).x).toBeLessThan((l[2] as Point).x);
  });
});

describe("clusters", () => {
  // Every run against every other, as found from each group's first run.
  const everyPair = <T extends { coord: number; from: number; to: number }>(
    runs: readonly T[],
    reach: number,
  ): T[][] => {
    const groups: T[][] = [];
    const seen = new Set<T>();
    for (const start of runs) {
      if (seen.has(start)) continue;
      const group = [start];
      seen.add(start);
      for (let i = 0; i < group.length; i++) {
        const a = group[i] as T;
        for (const b of runs) {
          if (
            !seen.has(b) &&
            Math.abs(a.coord - b.coord) <= reach &&
            a.from < b.to - 0.5 &&
            b.from < a.to - 0.5
          ) {
            seen.add(b);
            group.push(b);
          }
        }
      }
      groups.push(group);
    }
    return groups;
  };

  it("groups runs as comparing every pair does, in the same order", () => {
    const next = seededRandom(5);
    for (const spread of [200, 2000, 20000]) {
      const runs = Array.from({ length: 300 }, (_, id) => {
        const coord = Math.round(next() * spread) / 2;
        const from = Math.round(next() * spread);
        return { id, coord, from, to: from + 8 + Math.round(next() * 600) };
      });
      for (const reach of [0.5, NUDGE_GAP + 0.5, NUDGE_GAP * 1.5]) {
        expect(clusters(runs, reach)).toEqual(everyPair(runs, reach));
      }
    }
  });
});
