import { describe, expect, it } from "vitest";
import { resolveConnectors, type StyledLine, type StyledShape } from "./connectors";
import {
  CURVE_STEP,
  cubicAt,
  curvedPath,
  curveOf,
  curveSpans,
  endDirection,
  sampleCurve,
} from "./curve";
import { distanceToSegment, hitTest, linePath, moveNode, nodeBounds, type Point } from "./geometry";
import { controlPath, moveBend, segmentMidpoints } from "./polyline";
import { DEFAULT_STYLE } from "./style";
import { lineLabelBox } from "./text";

const curved = { ...DEFAULT_STYLE, routing: "curved" as const };

const block = (id: string, x: number, y: number): StyledShape => ({
  id,
  type: "rect",
  x,
  y,
  width: 160,
  height: 96,
  style: DEFAULT_STYLE,
  text: "",
});

const line = (patch: Partial<StyledLine> = {}): StyledLine => ({
  id: "l",
  type: "line",
  x1: 0,
  y1: 0,
  x2: 320,
  y2: 160,
  style: curved,
  text: "",
  ...patch,
});

const unit = (a: Point, b: Point): Point => {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
};

// The shortest distance from `p` to the polyline.
const toPath = (path: readonly Point[], p: Point) =>
  Math.min(...path.slice(1).map((b, i) => distanceToSegment(p, path[i] as Point, b)));

const segments = (path: readonly Point[]) =>
  path.slice(1).map((b, i) => Math.hypot(b.x - (path[i] as Point).x, b.y - (path[i] as Point).y));

describe("curve geometry", () => {
  it("leaves an attached end square to its side, a free one along its main axis", () => {
    expect(endDirection("right", { x: 0, y: 0 }, { x: -50, y: 300 })).toEqual({ x: 1, y: 0 });
    expect(endDirection("top", { x: 0, y: 0 }, { x: 50, y: 300 })).toEqual({ x: 0, y: -1 });
    expect(endDirection(null, { x: 0, y: 0 }, { x: 50, y: 300 })).toEqual({ x: 0, y: 1 });
    expect(endDirection(null, { x: 0, y: 0 }, { x: -300, y: 50 })).toEqual({ x: -1, y: 0 });
  });

  it("starts and ends square to the sides, whatever the other end", () => {
    const curve = curvedPath({ x: 0, y: 0 }, "right", [], { x: 300, y: 200 }, "top");
    const [a, b] = curve.path as [Point, Point];
    expect(unit(a, b).x).toBeGreaterThan(0.99);
    const last = curve.path.at(-1) as Point;
    const before = curve.path.at(-2) as Point;
    // Coming down into the top side: moving +y at the end.
    expect(unit(before, last).y).toBeGreaterThan(0.99);
    expect(a).toEqual({ x: 0, y: 0 });
    expect(last).toEqual({ x: 300, y: 200 });
  });

  it("passes through its bends, which split it into spans", () => {
    const bends = [
      { x: 160, y: -80 },
      { x: 320, y: 96 },
    ];
    const curve = curvedPath({ x: 0, y: 0 }, "right", bends, { x: 480, y: 0 }, "left");
    for (const bend of bends) {
      expect(curve.path).toContainEqual(bend);
    }
    expect(curve.mids).toHaveLength(3);
    // Each span's middle lies on the curve.
    for (const mid of curve.mids) {
      expect(toPath(curve.path, mid)).toBeLessThan(0.5);
    }
  });

  it("is smooth through a bend: no corner there", () => {
    const bend = { x: 160, y: -80 };
    const curve = curvedPath({ x: 0, y: 0 }, null, [bend], { x: 320, y: 0 }, null);
    const at = curve.path.findIndex((p) => p.x === bend.x && p.y === bend.y);
    const before = unit(curve.path[at - 1] as Point, bend);
    const after = unit(bend, curve.path[at + 1] as Point);
    expect(before.x * after.x + before.y * after.y).toBeGreaterThan(0.98);
  });

  it("samples about every CURVE_STEP px", () => {
    const curve = curvedPath({ x: 0, y: 0 }, "right", [], { x: 400, y: 240 }, "left");
    const lengths = segments(curve.path);
    const total = lengths.reduce((sum, l) => sum + l, 0);
    expect(lengths.length).toBeGreaterThanOrEqual(Math.floor(total / (CURVE_STEP * 1.5)));
    expect(Math.max(...lengths)).toBeLessThan(CURVE_STEP * 2);
    // A short span still bends: at least two pieces.
    const short = sampleCurve(
      curveSpans(
        [
          { x: 0, y: 0 },
          { x: 4, y: 4 },
        ],
        { x: 1, y: 0 },
        { x: -1, y: 0 },
      ),
    );
    expect(short.path.length).toBeGreaterThanOrEqual(3);
  });

  it("evaluates a cubic at its ends and middle", () => {
    const c = {
      from: { x: 0, y: 0 },
      c1: { x: 0, y: 10 },
      c2: { x: 10, y: 10 },
      to: { x: 10, y: 0 },
    };
    expect(cubicAt(c, 0)).toEqual({ x: 0, y: 0 });
    expect(cubicAt(c, 1)).toEqual({ x: 10, y: 0 });
    expect(cubicAt(c, 0.5)).toEqual({ x: 5, y: 7.5 });
  });

  it("puts a label on the curve, off the straight chord", () => {
    // Out to the right, down into a top side: bowed away from the chord.
    const curve = curvedPath({ x: 0, y: 0 }, "right", [], { x: 400, y: 240 }, "top");
    for (const t of [0.25, 0.5, 0.8]) {
      const box = lineLabelBox(curve.path, t);
      expect(toPath(curve.path, { x: box.x + box.width / 2, y: box.y })).toBeLessThan(0.01);
    }
    const middle = lineLabelBox(curve.path, 0.5);
    const centre = { x: middle.x + middle.width / 2, y: middle.y };
    expect(distanceToSegment(centre, { x: 0, y: 0 }, { x: 400, y: 240 })).toBeGreaterThan(20);
  });
});

describe("curved lines resolved", () => {
  const a = block("a", 0, 0);
  const b = block("b", 400, 240);
  const resolved = (patch: Partial<StyledLine> = {}) =>
    resolveConnectors([
      a,
      b,
      line({
        startBinding: { nodeId: "a", side: null },
        endBinding: { nodeId: "b", side: null },
        ...patch,
      }),
    ]).at(-1) as StyledLine;

  it("leaves each block square to the side facing the other", () => {
    const l = resolved();
    const path = linePath(l);
    expect(path.length).toBeGreaterThan(10);
    // Out of a's right side, into b's left side.
    expect(path[0]?.x).toBeCloseTo(161 + 1, 0);
    expect(unit(path[0] as Point, path[1] as Point).x).toBeGreaterThan(0.99);
    expect(path.at(-1)?.x).toBeLessThan(400);
    expect(unit(path.at(-2) as Point, path.at(-1) as Point).x).toBeGreaterThan(0.99);
  });

  it("keeps its bends as points and its curve beside it", () => {
    const bend = { x: 240, y: 32 };
    const l = resolved({ points: [bend] });
    expect(l.points).toEqual([bend]);
    expect(curveOf(l)).toBeDefined();
    expect(controlPath(l)).toEqual([{ x: l.x1, y: l.y1 }, bend, { x: l.x2, y: l.y2 }]);
    expect(linePath(l)).toContainEqual(bend);
    expect(segmentMidpoints(l)).toHaveLength(2);
    // A copy (moved, written back) is its plain polyline: only bends go back.
    const moved = moveNode(l, 16, 0);
    expect(linePath(moved as StyledLine)).toHaveLength(3);
  });

  it("drags a bend from its control polygon, not from the samples", () => {
    const l = resolved({ points: [{ x: 240, y: 32 }] });
    const moved = moveBend(l, 0, { x: 256, y: 64 }, { constrain: true });
    // Constrained from the start (the point before the bend), not a sample.
    expect(moved.points).toHaveLength(1);
    const start = { x: l.x1, y: l.y1 };
    const at = moved.points?.[0] as Point;
    const angle = (Math.atan2(at.y - start.y, at.x - start.x) * 180) / Math.PI;
    expect(Math.round(angle) % 45).toBe(0);
  });

  it("is hit along the curve and bounded by it", () => {
    const l = resolved();
    const path = linePath(l);
    const quarter = path[Math.floor(path.length / 4)] as Point;
    expect(hitTest(l, quarter, 2)).toBe(true);
    // Beside the curve, on its chord a quarter along: not the line.
    const chord = { x: l.x1 + (l.x2 - l.x1) / 4, y: l.y1 + (l.y2 - l.y1) / 4 };
    expect(hitTest(l, chord, 2)).toBe(false);
    const box = nodeBounds(l);
    for (const p of path) {
      expect(p.x).toBeGreaterThanOrEqual(box.x - 0.01);
      expect(p.y).toBeLessThanOrEqual(box.y + box.height + 0.01);
    }
  });

  it("stays straight-lined where it is not curved", () => {
    const straight = resolveConnectors([line({ style: DEFAULT_STYLE })]).at(-1) as StyledLine;
    expect(curveOf(straight)).toBeUndefined();
    expect(linePath(straight)).toHaveLength(2);
  });
});
