import { describe, expect, it } from "vitest";
import type { Point } from "./geometry";
import {
  arrowHead,
  cutPath,
  dashPattern,
  dashSegments,
  dotGrid,
  dotsAlong,
  fadeRuns,
  hatchLines,
  insetPath,
  insetSegment,
  nodeOutline,
  type Outline,
  roundedPolygon,
  roundedPolyline,
} from "./outline";

const square = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 },
  { x: 0, y: 100 },
];

const pathLength = (points: Point[]) =>
  points.slice(1).reduce((sum, p, i) => {
    const prev = points[i] as Point;
    return sum + Math.hypot(p.x - prev.x, p.y - prev.y);
  }, 0);

describe("roundedPolygon", () => {
  it("keeps sharp corners without a radius", () => {
    expect(roundedPolygon(square, 0)).toEqual(square);
  });

  it("replaces corners with arcs tangent to the edges", () => {
    const points = roundedPolygon(square, 20);
    // Starts where the arc leaves the left edge of the top-left corner.
    expect(points[0]?.x).toBeCloseTo(0);
    expect(points[0]?.y).toBeCloseTo(20);
    // Every point of the top-left arc is 20 from its centre (20, 20).
    const arc = points.filter((p) => p.x <= 20 && p.y <= 20);
    for (const p of arc) {
      expect(Math.hypot(p.x - 20, p.y - 20)).toBeCloseTo(20);
    }
    expect(points.some((p) => p.x === 0 && p.y === 0)).toBe(false);
  });

  it("shrinks the radius to fit short edges", () => {
    const points = roundedPolygon(square, 500);
    const xs = points.map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(0);
    expect(Math.max(...xs)).toBeCloseTo(100);
  });
});

describe("nodeOutline", () => {
  it("samples ellipses densely and closes shapes", () => {
    const ellipse = nodeOutline(
      { id: "e", type: "ellipse", x: 0, y: 0, width: 200, height: 100 },
      0,
    );
    expect(ellipse.closed).toBe(true);
    expect(ellipse.points.length).toBeGreaterThanOrEqual(24);
    const line = nodeOutline({ id: "l", type: "line", x1: 0, y1: 0, x2: 10, y2: 0 }, 99);
    expect(line).toEqual({
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      closed: false,
    });
  });
});

describe("dashes and dots", () => {
  const line: Outline = {
    points: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ],
    closed: false,
  };

  it("splits a path into dashes of the given length", () => {
    const dashes = dashSegments(line, [10, 5]);
    expect(dashes).toHaveLength(7); // 0-10, 15-25, … 90-100
    expect(dashes[1]?.[0]?.x).toBeCloseTo(15);
    expect(dashes.slice(0, -1).every((dash) => Math.abs(pathLength(dash) - 10) < 1e-9)).toBe(true);
  });

  it("continues the pattern around corners of closed paths", () => {
    const dashes = dashSegments({ points: square, closed: true }, [30, 10]);
    const total = dashes.reduce((sum, dash) => sum + pathLength(dash), 0);
    expect(total).toBeCloseTo(300); // 400 perimeter, 3/4 drawn
    expect(dashes.some((dash) => dash.length > 2)).toBe(true); // a dash bends round a corner
  });

  it("follows multi-part patterns such as dash-dot", () => {
    const dashes = dashSegments(line, [20, 5, 1, 5]);
    expect(dashes.map((dash) => Math.round(pathLength(dash)))).toEqual([20, 1, 20, 1, 20, 1, 7]);
    expect(dashPattern("solid", 2)).toBeNull();
    expect(dashPattern("none", 2)).toBeNull();
    expect(dashPattern("longdash", 2)?.[0]).toBeGreaterThan(dashPattern("dashed", 2)?.[0] ?? 0);
  });

  it("spaces dots evenly, including across the seam of closed paths", () => {
    expect(dotsAlong(line, 25).map((p) => p.x)).toEqual([0, 25, 50, 75, 100]);
    const dots = dotsAlong({ points: square, closed: true }, 50);
    expect(dots).toHaveLength(8);
    expect(dots[7]).toEqual({ x: 0, y: 50 });
  });
});

describe("arrowheads", () => {
  it("points the head along the line and insets filled heads", () => {
    const tip = { x: 100, y: 0 };
    const from = { x: 0, y: 0 };
    const triangle = arrowHead("triangle", tip, from, 2);
    expect(triangle.shape).toMatchObject({ kind: "filled" });
    expect(triangle.inset).toBeGreaterThan(0);
    if (triangle.shape?.kind === "filled") {
      expect(triangle.shape.points[0]).toEqual(tip);
      expect(triangle.shape.points.slice(1).every((p) => p.x < 100)).toBe(true);
    }
    expect(arrowHead("arrow", tip, from, 2).inset).toBe(0);
    expect(arrowHead("none", tip, from, 2)).toEqual({ shape: null, inset: 0 });
  });

  it("draws the filled triangle at half the size of the open arrow", () => {
    const tip = { x: 100, y: 0 };
    const from = { x: 0, y: 0 };
    const depth = (head: ReturnType<typeof arrowHead>) =>
      head.shape && head.shape.kind !== "circle"
        ? 100 - Math.min(...head.shape.points.map((p) => p.x))
        : 0;
    expect(depth(arrowHead("triangle", tip, from, 2))).toBeCloseTo(
      depth(arrowHead("arrow", tip, from, 2)) / 2,
    );
  });

  it("shortens a segment unless the insets would swallow it", () => {
    const a = { x: 0, y: 0 };
    const b = { x: 100, y: 0 };
    expect(insetSegment(a, b, 10, 20)).toEqual([
      { x: 10, y: 0 },
      { x: 80, y: 0 },
    ]);
    expect(insetSegment(a, b, 60, 60)).toEqual([a, b]);
  });
});

describe("fill patterns", () => {
  const box = { x: 0, y: 0, width: 32, height: 16 };

  it("covers the box with world-aligned diagonal lines", () => {
    const hatch = hatchLines(box, false, 8);
    expect(hatch.length).toBeGreaterThan(0);
    for (const [a, b] of hatch) {
      expect(a.x + a.y).toBeCloseTo(b.x + b.y);
      expect((a.x + a.y) % 8).toBeCloseTo(0);
    }
    expect(hatchLines(box, true, 8).length).toBeGreaterThan(hatch.length);
  });

  it("places dots inside the box on a lattice", () => {
    expect(dotGrid(box, 8)).toEqual([
      { x: 4, y: 4 },
      { x: 12, y: 4 },
      { x: 20, y: 4 },
      { x: 28, y: 4 },
      { x: 4, y: 12 },
      { x: 12, y: 12 },
      { x: 20, y: 12 },
      { x: 28, y: 12 },
    ]);
  });
});

describe("polylines", () => {
  const elbow = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ];

  it("rounds bends but keeps the ends", () => {
    expect(roundedPolyline(elbow, 0)).toEqual(elbow);
    const rounded = roundedPolyline(elbow, 20);
    expect(rounded[0]).toEqual({ x: 0, y: 0 });
    expect(rounded.at(-1)).toEqual({ x: 100, y: 100 });
    expect(rounded.some((p) => p.x === 100 && p.y === 0)).toBe(false);
    for (const p of rounded.slice(1, -1)) {
      expect(Math.hypot(p.x - 80, p.y - 20)).toBeCloseTo(20);
    }
  });

  it("insets only the end segments", () => {
    expect(insetPath(elbow, 10, 30)).toEqual([
      { x: 10, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 70 },
    ]);
    expect(insetPath(elbow, 500, 0)[0]).toEqual({ x: 0, y: 0 });
  });
});

describe("cutPath", () => {
  const rounded = (pieces: { x: number; y: number }[][]) =>
    pieces.map((piece) =>
      piece.map((p) => ({ x: Math.round(p.x * 1e6) / 1e6, y: Math.round(p.y * 1e6) / 1e6 })),
    );
  const path = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ];

  it("returns the path whole without gaps", () => {
    expect(cutPath(path, [])).toEqual([path]);
  });

  it("removes a stretch around each gap, keeping corners", () => {
    expect(rounded(cutPath(path, [{ point: { x: 50, y: 0 }, half: 5 }]))).toEqual([
      [
        { x: 0, y: 0 },
        { x: 45, y: 0 },
      ],
      [
        { x: 55, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ],
    ]);
  });

  it("merges overlapping gaps and drops empty pieces", () => {
    const pieces = cutPath(path, [
      { point: { x: 100, y: 50 }, half: 5 },
      { point: { x: 100, y: 56 }, half: 5 },
      { point: { x: 100, y: 98 }, half: 5 },
    ]);
    expect(rounded(pieces)).toEqual([
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 45 },
      ],
      [
        { x: 100, y: 61 },
        { x: 100, y: 93 },
      ],
    ]);
  });
});

describe("fadeRuns", () => {
  const straight = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
  ];
  const gap = { point: { x: 50, y: 0 }, clear: 2, half: 12 };

  it("fades linearly from opaque to the floor and back, round the crossing", () => {
    expect(fadeRuns(straight, [gap], 0.3)).toEqual([
      { from: { x: 38, y: 0 }, to: { x: 48, y: 0 }, alphaFrom: 1, alphaTo: 0.3 },
      { from: { x: 48, y: 0 }, to: { x: 52, y: 0 }, alphaFrom: 0.3, alphaTo: 0.3 },
      { from: { x: 52, y: 0 }, to: { x: 62, y: 0 }, alphaFrom: 0.3, alphaTo: 1 },
    ]);
  });

  it("leaves out the fully transparent middle without a floor", () => {
    const pieces = fadeRuns(straight, [gap]);
    expect(pieces.map((p) => [p.from.x, p.to.x])).toEqual([
      [38, 48],
      [52, 62],
    ]);
  });

  it("covers exactly what cutPath removes", () => {
    const kept = cutPath(straight, [gap]);
    expect(kept.map((piece) => [piece[0]?.x, piece.at(-1)?.x])).toEqual([
      [0, 38],
      [62, 100],
    ]);
  });

  it("splits at corners so every piece is straight", () => {
    const corner = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 50 },
    ];
    const pieces = fadeRuns(corner, [{ point: { x: 44, y: 0 }, clear: 2, half: 12 }]);
    for (const p of pieces) {
      expect(p.from.x === p.to.x || p.from.y === p.to.y).toBe(true);
    }
    expect(pieces.some((p) => p.to.x === 50 && p.to.y === 0)).toBe(true);
  });

  it("takes the lower opacity where fades of two crossings meet", () => {
    const pieces = fadeRuns(straight, [
      { point: { x: 40, y: 0 }, clear: 2, half: 12 },
      { point: { x: 52, y: 0 }, clear: 2, half: 12 },
    ]);
    // Between the two the fades meet at 46: 6 from each, (6 - 2) / 10 = 0.4.
    const meet = pieces.find((p) => p.to.x === 46);
    expect(meet?.alphaTo).toBeCloseTo(0.4, 5);
    expect(pieces.find((p) => p.from.x === 46)?.alphaFrom).toBeCloseTo(0.4, 5);
  });
});
