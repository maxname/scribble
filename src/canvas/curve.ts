// Curved lines (pure, world coordinates; the route «Кривая»): a smooth path
// from a line's start through its bends to its end. An attached end leaves
// its shape square to the side it sits on, a free end along the axis it
// mostly heads in; between them each span is a cubic Bézier, bends get
// Catmull-Rom tangents. The curve does not go round shapes.
//
// It is resolved once (connectors.ts), sampled into a polyline every
// ~CURVE_STEP px, and kept beside the resolved line object — never in it: a
// copy of the line (moved, scaled, written back, copied) carries only its
// bends, and `linePath` of the line itself is the sampled curve, so hit
// tests, labels, arrowheads, crossings and export use the curve unchanged.
//
// No value imports from geometry.ts: it reads `curveOf` in `linePath`.
import type { Point, Side } from "./geometry";

// Distance between samples along the curve (world px, roughly).
export const CURVE_STEP = 8;
// Each span's samples, at least and at most.
const MIN_SAMPLES = 2;
const MAX_SAMPLES = 96;
// A tangent handle's length as a share of its span (the ends and the bends).
const HANDLE = 0.4;
// An end's handle never shorter than this, so a short line still bends.
const MIN_HANDLE = 16;

const SIDE_NORMAL: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

export interface Cubic {
  from: Point;
  c1: Point;
  c2: Point;
  to: Point;
}

export interface Curve {
  // The ends and the samples between them, in order (bends included).
  path: Point[];
  // Each span's middle, on the curve (one per span between the ends and the
  // bends): where a new bend is pulled out.
  mids: Point[];
  // The directions the curve leaves its ends in (the end's backwards).
  start: Point;
  end: Point;
}

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const scale = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });
const length = (a: Point): number => Math.hypot(a.x, a.y);
const unit = (a: Point): Point => {
  const l = length(a);
  return l === 0 ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
};

// The direction an end leaves in: square out of its side when it has one,
// else along the axis it mostly heads in towards `toward` (its neighbour).
export function endDirection(side: Side | null, end: Point, toward: Point): Point {
  if (side) {
    return SIDE_NORMAL[side];
  }
  const d = sub(toward, end);
  if (d.x === 0 && d.y === 0) {
    return { x: 1, y: 0 };
  }
  return Math.abs(d.x) >= Math.abs(d.y) ? { x: Math.sign(d.x), y: 0 } : { x: 0, y: Math.sign(d.y) };
}

// The spans through `points` (the ends and the bends, at least two): the
// curve leaves the first point along `startDir` and comes into the last one
// against `endDir` (both pointing away from the line, out of their ends).
export function curveSpans(points: readonly Point[], startDir: Point, endDir: Point): Cubic[] {
  const n = points.length;
  // Each point's tangent direction: the ends' given ones, a bend's along the
  // chord between its neighbours.
  const tangent = (i: number): Point => {
    if (i === 0) return unit(startDir);
    if (i === n - 1) return scale(unit(endDir), -1);
    const d = unit(sub(points[i + 1] as Point, points[i - 1] as Point));
    return d.x === 0 && d.y === 0 ? unit(sub(points[i + 1] as Point, points[i] as Point)) : d;
  };
  const spans: Cubic[] = [];
  for (let i = 0; i + 1 < n; i++) {
    const from = points[i] as Point;
    const to = points[i + 1] as Point;
    const chord = length(sub(to, from));
    const handle = (end: boolean) => (end ? Math.max(MIN_HANDLE, chord * HANDLE) : chord * HANDLE);
    spans.push({
      from,
      c1: add(from, scale(tangent(i), handle(i === 0))),
      c2: sub(to, scale(tangent(i + 1), handle(i + 1 === n - 1))),
      to,
    });
  }
  return spans;
}

export function cubicAt(c: Cubic, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const d = 3 * u * t * t;
  const e = t * t * t;
  return {
    x: a * c.from.x + b * c.c1.x + d * c.c2.x + e * c.to.x,
    y: a * c.from.y + b * c.c1.y + d * c.c2.y + e * c.to.y,
  };
}

// The spans sampled into one polyline, about `step` apart (the ends of each
// span exactly: the bends lie on it), and each span's middle.
export function sampleCurve(
  spans: readonly Cubic[],
  step = CURVE_STEP,
): Pick<Curve, "path" | "mids"> {
  const first = spans[0];
  if (!first) {
    return { path: [], mids: [] };
  }
  const path: Point[] = [first.from];
  const mids: Point[] = [];
  for (const span of spans) {
    // The control polygon is at least as long as the curve and at most a
    // little longer: half of it plus half the chord is a close estimate.
    const polygon =
      length(sub(span.c1, span.from)) +
      length(sub(span.c2, span.c1)) +
      length(sub(span.to, span.c2));
    const estimate = (polygon + length(sub(span.to, span.from))) / 2;
    const count = Math.min(MAX_SAMPLES, Math.max(MIN_SAMPLES, Math.ceil(estimate / step)));
    for (let k = 1; k <= count; k++) {
      const p = k === count ? span.to : cubicAt(span, k / count);
      const last = path.at(-1) as Point;
      if (p.x !== last.x || p.y !== last.y) {
        path.push(p);
      }
    }
    mids.push(cubicAt(span, 0.5));
  }
  if (path.length === 1) {
    path.push(first.from);
  }
  return { path, mids };
}

// A curved line from `start` through `bends` to `end`; `startSide` /
// `endSide`: the sides its attached ends sit on (null: a free end).
export function curvedPath(
  start: Point,
  startSide: Side | null,
  bends: readonly Point[],
  end: Point,
  endSide: Side | null,
  step = CURVE_STEP,
): Curve {
  const points = [start, ...bends, end];
  const startDir = endDirection(startSide, start, points[1] as Point);
  const endDir = endDirection(endSide, end, points.at(-2) as Point);
  return {
    ...sampleCurve(curveSpans(points, startDir, endDir), step),
    start: startDir,
    end: endDir,
  };
}

// Resolved curved lines and their curves (by the line object: a copy of it
// has none and reads as its plain polyline).
const curves = new WeakMap<object, Curve>();

export function keepCurve(line: object, curve: Curve): void {
  curves.set(line, curve);
}

export function curveOf(line: object): Curve | undefined {
  return curves.get(line);
}
