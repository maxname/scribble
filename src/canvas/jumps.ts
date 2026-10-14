// Line jumps (pure): where two lines cross, the lower one (earlier in z-order)
// fades to a faint trace under the upper one (solid lines; dashed and dotted
// ones get a plain gap), so the upper one visibly passes over it and it is clear which
// line goes where.
import type { StyledNode } from "./doc";
import { linePath, type Point } from "./geometry";
import { BoxGrid } from "./spatial";

// Under the crossing line (and JUMP_CLEAR beyond its half width on each side)
// the lower line is at JUMP_MIN_ALPHA; it fades back to opaque over JUMP_FADE.
export const JUMP_CLEAR = 1;
export const JUMP_FADE = 6;
export const JUMP_MIN_ALPHA = 0.2;
// A plain gap (dashed / dotted lines) leaves this much on each side.
export const JUMP_GAP = 4;

// A gap centred on `point` (on the lower line): faintest within `clear` on
// each side, faded up to opaque at `half`.
export interface Gap {
  point: Point;
  clear: number;
  half: number;
}

// Gaps per line id, for the lines that pass under another one. Crossings near
// a line's own ends are ignored (lines meeting at a port, arrowheads).
export function lineGaps(nodes: readonly StyledNode[]): Map<string, Gap[]> {
  const lines = nodes.filter((node) => node.type === "line");
  const traced = lines.map(pathOf);
  const paths = traced.map((line) => line.path);
  // Each path's extent: lines whose extents do not meet cannot cross (most
  // pairs on a big page), so they are skipped before the segment tests.
  const extents = traced.map((line) => line.extent);
  // Only lines in the same cells are compared (z-order kept: ascending).
  const grid = new BoxGrid(cellSize(extents));
  extents.forEach(([x1, y1, x2, y2], i) => {
    grid.add(i, x1, y1, x2, y2);
  });
  const gaps = new Map<string, Gap[]>();
  lines.forEach((lower, i) => {
    const path = paths[i] as Point[];
    const [x1, y1, x2, y2] = extents[i] as (typeof extents)[number];
    const found: Gap[] = [];
    for (const j of grid.near(x1, y1, x2, y2)) {
      if (j <= i) continue;
      const [u1, v1, u2, v2] = extents[j] as (typeof extents)[number];
      if (u1 > x2 || u2 < x1 || v1 > y2 || v2 < y1) continue;
      const upper = lines[j] as StyledNode;
      const clear = upper.style.strokeWidth / 2 + JUMP_CLEAR;
      const half = clear + JUMP_FADE;
      // Keep clear of the ends: the gap must not eat an end or an arrowhead.
      const margin = upper.style.strokeWidth / 2 + JUMP_GAP + lower.style.strokeWidth * 2;
      for (const point of crossings(path, paths[j] as Point[])) {
        if (distanceFromEnds(path, point) > margin) {
          found.push({ point, clear, half });
        }
      }
    }
    if (found.length > 0) {
      gaps.set(lower.id, found);
    }
  });
  return gaps;
}

type Extent = readonly [number, number, number, number];

// A line's path and extent, once per line: nodes are never changed in place,
// and most lines are the same objects from one change of the page to the next.
const linePaths = new WeakMap<StyledNode, { path: Point[]; extent: Extent }>();
function pathOf(line: StyledNode): { path: Point[]; extent: Extent } {
  let traced = linePaths.get(line);
  if (!traced) {
    const path = line.type === "line" ? linePath(line) : [];
    let [x1, y1, x2, y2] = [
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ];
    for (const p of path) {
      x1 = Math.min(x1, p.x);
      y1 = Math.min(y1, p.y);
      x2 = Math.max(x2, p.x);
      y2 = Math.max(y2, p.y);
    }
    traced = { path, extent: [x1, y1, x2, y2] };
    linePaths.set(line, traced);
  }
  return traced;
}

// Cells about twice a typical line's size: most lines fall in a few, and a
// line meets few others per cell.
function cellSize(extents: readonly (readonly [number, number, number, number])[]): number {
  if (extents.length === 0) return 1;
  let sum = 0;
  for (const [x1, y1, x2, y2] of extents) sum += Math.max(x2 - x1, y2 - y1);
  return Math.min(4096, Math.max(64, (2 * sum) / extents.length));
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
