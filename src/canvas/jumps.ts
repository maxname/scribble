// Line jumps (pure): where two lines cross, the lower one (earlier in z-order)
// is drawn with a short gap, so the upper one visibly passes over it and it is
// clear which line goes where.
import type { StyledNode } from "./doc";
import { linePath, type Point } from "./geometry";

// Clear space on each side of the crossing line, beyond its half width.
export const JUMP_GAP = 4;
// Pieces shorter than this between two gaps are dropped: crossing a bundle of
// parallel lines makes one gap, not a dashed stretch.
export const JUMP_BRIDGE = 12;

// A gap centred on `point` (on the lower line), `half` long on each side.
export interface Gap {
  point: Point;
  half: number;
}

// Gaps per line id, for the lines that pass under another one. Crossings near
// a line's own ends are ignored (lines meeting at a port, arrowheads).
export function lineGaps(nodes: readonly StyledNode[]): Map<string, Gap[]> {
  const lines = nodes.filter((node) => node.type === "line");
  const paths = lines.map((line) => (line.type === "line" ? linePath(line) : []));
  const gaps = new Map<string, Gap[]>();
  lines.forEach((lower, i) => {
    const path = paths[i] as Point[];
    const found: Gap[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      const upper = lines[j] as StyledNode;
      const half = upper.style.strokeWidth / 2 + JUMP_GAP;
      // Keep clear of the ends: the gap must not eat an end or an arrowhead.
      const margin = half + lower.style.strokeWidth * 2;
      for (const point of crossings(path, paths[j] as Point[])) {
        if (distanceFromEnds(path, point) > margin) {
          found.push({ point, half });
        }
      }
    }
    if (found.length > 0) {
      gaps.set(lower.id, found);
    }
  });
  return gaps;
}

// Points where segments of `a` and `b` properly cross (not touching at an
// end, not running along each other).
export function crossings(a: readonly Point[], b: readonly Point[]): Point[] {
  const points: Point[] = [];
  for (let i = 1; i < a.length; i++) {
    for (let k = 1; k < b.length; k++) {
      const p = segmentIntersection(
        a[i - 1] as Point,
        a[i] as Point,
        b[k - 1] as Point,
        b[k] as Point,
      );
      if (p) {
        points.push(p);
      }
    }
  }
  return points;
}

const EPS = 1e-6;

function segmentIntersection(p1: Point, p2: Point, q1: Point, q2: Point): Point | null {
  const r = { x: p2.x - p1.x, y: p2.y - p1.y };
  const s = { x: q2.x - q1.x, y: q2.y - q1.y };
  const denom = r.x * s.y - r.y * s.x;
  if (Math.abs(denom) < EPS) {
    return null; // parallel or collinear
  }
  const qp = { x: q1.x - p1.x, y: q1.y - p1.y };
  const t = (qp.x * s.y - qp.y * s.x) / denom;
  const u = (qp.x * r.y - qp.y * r.x) / denom;
  if (t <= EPS || t >= 1 - EPS || u <= EPS || u >= 1 - EPS) {
    return null;
  }
  return { x: p1.x + r.x * t, y: p1.y + r.y * t };
}

// Distance along `path` from `point` (on it) to the nearer end.
function distanceFromEnds(path: readonly Point[], point: Point): number {
  let walked = 0;
  let at = 0;
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l > 0) {
      const u = Math.max(
        0,
        Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / (l * l)),
      );
      const d = Math.hypot(a.x + (b.x - a.x) * u - point.x, a.y + (b.y - a.y) * u - point.y);
      if (d < best) {
        best = d;
        at = walked + l * u;
      }
    }
    walked += l;
  }
  return Math.min(at, walked - at);
}
