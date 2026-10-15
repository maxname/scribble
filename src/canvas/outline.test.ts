import { seededRandom } from "@shared/testing";
import { describe, expect, it } from "vitest";
import type { Point } from "./geometry";
import { JUMP_CLEAR, JUMP_GAP } from "./jumps";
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

// fadeRuns and cutPath as they were before the sweep (quadratic in a line's
// gaps), kept as oracles: the sweep must give exactly the same pieces, the
// drawing being printed.
const original = (() => {
  const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
  const length = (a: Point) => Math.hypot(a.x, a.y);
  const lerp = (a: Point, b: Point, t: number): Point => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  });
  function measure(path: readonly Point[]) {
    const along = [0];
    for (let i = 1; i < path.length; i++) {
      along.push((along[i - 1] as number) + length(sub(path[i] as Point, path[i - 1] as Point)));
    }
    const total = along.at(-1) as number;
    const locate = (p: Point): number => {
      let best = { s: 0, d: Number.POSITIVE_INFINITY };
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1] as Point;
        const ab = sub(path[i] as Point, a);
        const l2 = ab.x * ab.x + ab.y * ab.y;
        const u =
          l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / l2));
        const d = length(sub(p, { x: a.x + ab.x * u, y: a.y + ab.y * u }));
        if (d < best.d) {
          best = { s: (along[i - 1] as number) + Math.sqrt(l2) * u, d };
        }
      }
      return best.s;
    };
    return { along, total, locate };
  }
  function gapIntervals(
    gaps: readonly { point: Point; half: number }[],
    total: number,
    locate: (p: Point) => number,
  ): [number, number][] {
    const cuts = gaps
      .map(({ point, half }) => {
        const s = locate(point);
        return [Math.max(0, s - half), Math.min(total, s + half)] as [number, number];
      })
      .sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const cut of cuts) {
      const last = merged.at(-1);
      if (last && cut[0] <= last[1]) {
        last[1] = Math.max(last[1], cut[1]);
      } else {
        merged.push([...cut]);
      }
    }
    return merged;
  }
  function slice(path: readonly Point[], along: readonly number[], from: number, to: number) {
    const at = (s: number): Point => {
      for (let i = 1; i < path.length; i++) {
        const s1 = along[i] as number;
        if (s <= s1 || i === path.length - 1) {
          const s0 = along[i - 1] as number;
          return lerp(path[i - 1] as Point, path[i] as Point, s1 === s0 ? 0 : (s - s0) / (s1 - s0));
        }
      }
      return path[0] as Point;
    };
    const points = [at(from)];
    for (let i = 1; i < path.length - 1; i++) {
      const s = along[i] as number;
      if (s > from && s < to) {
        points.push(path[i] as Point);
      }
    }
    points.push(at(to));
    return points;
  }
  function cutPath(path: readonly Point[], gaps: readonly { point: Point; half: number }[]) {
    if (gaps.length === 0 || path.length < 2) {
      return [[...path]];
    }
    const { along, total, locate } = measure(path);
    const pieces: Point[][] = [];
    let from = 0;
    for (const [start, end] of [...gapIntervals(gaps, total, locate), [total, total]]) {
      if ((start as number) - from > 1e-6) {
        pieces.push(slice(path, along, from, start as number));
      }
      from = Math.max(from, end as number);
    }
    return pieces;
  }
  function fadeRuns(
    path: readonly Point[],
    gaps: readonly { point: Point; clear: number; half: number }[],
    floor = 0,
  ) {
    if (gaps.length === 0 || path.length < 2) {
      return [];
    }
    const { along, total, locate } = measure(path);
    const centres = gaps.map((gap) => ({ ...gap, s: locate(gap.point) })).sort((a, b) => a.s - b.s);
    const alphaAt = (s: number) =>
      floor +
      (1 - floor) *
        Math.min(
          ...centres.map(({ s: c, clear, half }) =>
            Math.max(0, Math.min(1, (Math.abs(s - c) - clear) / Math.max(half - clear, 1e-6))),
          ),
        );
    const breaks = [
      ...centres.flatMap(({ s, clear, half }) => [s - half, s - clear, s + clear, s + half]),
      ...along,
      ...centres.slice(1).map((b, i) => {
        const a = centres[i] as (typeof centres)[number];
        return (a.s + b.s + a.clear - b.clear) / 2;
      }),
    ];
    const pieces: { from: Point; to: Point; alphaFrom: number; alphaTo: number }[] = [];
    for (const [start, end] of gapIntervals(gaps, total, locate)) {
      const cuts = [
        start,
        ...[...new Set(breaks)]
          .filter((b) => b > start + 1e-6 && b < end - 1e-6)
          .sort((a, b) => a - b),
        end,
      ];
      for (let k = 1; k < cuts.length; k++) {
        const a = cuts[k - 1] as number;
        const b = cuts[k] as number;
        const alphaFrom = alphaAt(a);
        const alphaTo = alphaAt(b);
        if (alphaFrom < 0.01 && alphaTo < 0.01) {
          continue;
        }
        const [from, to] = [slice(path, along, a, a), slice(path, along, b, b)].map(
          (points) => points[0] as Point,
        ) as [Point, Point];
        pieces.push({ from, to, alphaFrom, alphaTo });
      }
    }
    return pieces;
  }
  return { cutPath, fadeRuns };
})();

describe("fadeRuns and cutPath against the originals", () => {
  // Paths as lines are drawn: straight, right-angled on the grid, with bends
  // anywhere, with repeated points, and with rounded corners (many points).
  const randomPath = (next: () => number): Point[] => {
    const at = (range: number, grid: boolean) =>
      grid ? Math.round((next() * range) / 16) * 16 : next() * range - range / 4;
    const grid = next() < 0.5;
    const count = 2 + Math.floor(next() * 6);
    const points: Point[] = [{ x: at(800, grid), y: at(800, grid) }];
    for (let i = 1; i < count; i++) {
      const prev = points[i - 1] as Point;
      const roll = next();
      points.push(
        roll < 0.1
          ? { ...prev } // a repeated point: a zero-length segment
          : grid && i % 2
            ? { x: at(800, true), y: prev.y }
            : grid
              ? { x: prev.x, y: at(800, true) }
              : { x: at(800, false), y: at(800, false) },
      );
    }
    return next() < 0.3
      ? roundedPolyline(points, [4, 12, 24][Math.floor(next() * 3)] as number)
      : points;
  };
  const pointAlong = (path: readonly Point[], s: number): Point => {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1] as Point;
      const b = path[i] as Point;
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      if (s <= l || i === path.length - 1) {
        const t = l === 0 ? 0 : Math.max(0, Math.min(1, s / l));
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      }
      s -= l;
    }
    return path[0] as Point;
  };
  // Gaps as lineGaps makes them (clear = width / 2 + 1, half = clear + 6),
  // and odd ones: no fade beyond the clear part (half ≤ clear), almost no
  // clear part; spread out, bunched (fades overlapping), on whole numbers
  // (breaks that coincide), at and beyond the ends, beside the path.
  const randomGaps = (next: () => number, path: readonly Point[]) => {
    const total = pathLength([...path]);
    const count = 1 + Math.floor(next() * (next() < 0.2 ? 120 : 24));
    const gaps: { point: Point; clear: number; half: number }[] = [];
    let s = next() * total;
    for (let k = 0; k < count; k++) {
      const roll = next();
      s =
        roll < 0.3
          ? s + next() * 10 // bunched
          : roll < 0.45
            ? Math.round(s + 4 + next() * 20) // whole numbers
            : roll < 0.55
              ? (next() < 0.5 ? 0 : total) + (next() - 0.5) * 8 // at an end
              : next() * total;
      const on = pointAlong(path, s);
      const aside = next() < 0.3 ? (next() - 0.5) * 4 : 0;
      const kind = next();
      const width = [1, 2, 3, 4][Math.floor(next() * 4)] as number;
      const clear = kind < 0.9 ? width / 2 + 1 : next() * 4;
      const half = kind < 0.75 ? clear + 6 : kind < 0.85 ? clear + next() * 10 : clear * next();
      gaps.push({ point: { x: on.x + aside, y: on.y - aside }, clear, half });
    }
    return gaps;
  };

  it("fades exactly as before on random paths and gaps", () => {
    const next = seededRandom(7);
    for (let round = 0; round < 3000; round++) {
      const path = randomPath(next);
      const gaps = randomGaps(next, path);
      const floor = [0, 0.2, next()][round % 3] as number;
      expect(fadeRuns(path, gaps, floor)).toEqual(original.fadeRuns(path, gaps, floor));
    }
  });

  it("cuts exactly as before, for fades and for plain gaps (dashed lines)", () => {
    const next = seededRandom(11);
    for (let round = 0; round < 3000; round++) {
      const path = randomPath(next);
      const gaps = randomGaps(next, path);
      expect(cutPath(path, gaps)).toEqual(original.cutPath(path, gaps));
      // As drawLine cuts dashed and dotted lines: a plain gap of its own size.
      const plain = gaps.map(({ point, clear }) => ({
        point,
        half: clear - JUMP_CLEAR + JUMP_GAP,
      }));
      expect(cutPath(path, plain)).toEqual(original.cutPath(path, plain));
    }
  });

  it("fades exactly as before along a line under hundreds of others", () => {
    // A row of a lattice: 400 crossings 20 apart, then 300 bunched 5 apart
    // (a bundle's lanes), on a path with a rounded bend.
    const path = roundedPolyline(
      [
        { x: -40, y: 0 },
        { x: 9600, y: 0 },
        { x: 9600, y: 400 },
      ],
      12,
    );
    const gaps = [
      ...Array.from({ length: 400 }, (_, j) => ({ x: j * 20, y: 0 })),
      ...Array.from({ length: 300 }, (_, j) => ({ x: 8040 + j * 5, y: 0 })),
    ].map((point) => ({ point, clear: 2, half: 8 }));
    expect(fadeRuns(path, gaps, 0.2)).toEqual(original.fadeRuns(path, gaps, 0.2));
  });

  it("keeps the original's points where a gap's place rounds past the end", () => {
    // Past the end the place of a gap is √(dx² + dy²), an ulp beyond the
    // path's length (hypot), so its stretch ends an ulp before it starts; the
    // first segment reaching that end is not the last (a repeated point).
    const end = { x: 1.6, y: 68.8 };
    const path = [{ x: 82.8, y: 12.5 }, end, end];
    const gaps = [{ point: { x: 1, y: 68.8 }, clear: 0, half: 0 }];
    expect(fadeRuns(path, gaps, 0.2)).toEqual(original.fadeRuns(path, gaps, 0.2));
  });
});
