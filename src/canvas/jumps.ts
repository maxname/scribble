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
  const count = lines.length;
  // All the paths' points in one array (x, y pairs; line i's from
  // starts[i] to starts[i + 1]), and their extents (x1, y1, x2, y2 each).
  const starts = new Int32Array(count + 1);
  traced.forEach(({ path }, i) => {
    starts[i + 1] = (starts[i] as number) + 2 * path.length;
  });
  const xy = new Float64Array(starts[count] as number);
  const extents = new Float64Array(4 * count);
  traced.forEach(({ path, extent }, i) => {
    let at = starts[i] as number;
    for (const p of path) {
      xy[at++] = p.x;
      xy[at++] = p.y;
    }
    extents.set(extent, 4 * i);
  });
  // Only lines in the same cells are compared: lines whose extents do not
  // meet cannot cross (most pairs on a big page).
  const grid = new BoxGrid(cellSize(traced));
  traced.forEach(({ extent: [x1, y1, x2, y2] }, i) => {
    grid.add(i, x1, y1, x2, y2);
  });
  const gaps = new Map<string, Gap[]>();
  // The lines over the current one that cross it, with where.
  const hits: { upper: number; points: Point[] }[] = [];
  for (let i = 0; i < count; i++) {
    const x1 = extents[4 * i] as number;
    const y1 = extents[4 * i + 1] as number;
    const x2 = extents[4 * i + 2] as number;
    const y2 = extents[4 * i + 3] as number;
    const from = starts[i] as number;
    const to = starts[i + 1] as number;
    hits.length = 0;
    const test = (j: number) => {
      const at = 4 * j;
      if (
        (extents[at] as number) > x2 ||
        (extents[at + 2] as number) < x1 ||
        (extents[at + 1] as number) > y2 ||
        (extents[at + 3] as number) < y1
      ) {
        return;
      }
      const points = crossingPoints(xy, from, to, starts[j] as number, starts[j + 1] as number);
      if (points) hits.push({ upper: j, points });
    };
    // Where the index would go through about as many lines as there are
    // over this one (long lines across one band: all their extents meet),
    // those are tested one by one instead.
    if (grid.load(x1, y1, x2, y2) >= count - i - 1) {
      for (let j = i + 1; j < count; j++) test(j);
    } else {
      grid.visit(x1, y1, x2, y2, (j) => {
        if (j > i) test(j);
      });
    }
    if (hits.length === 0) continue;
    // In z-order of the lines crossing over, each as it comes along them.
    hits.sort((a, b) => a.upper - b.upper);
    const line = lines[i] as StyledNode;
    const found: Gap[] = [];
    for (const { upper: j, points } of hits) {
      const upper = lines[j] as StyledNode;
      const clear = upper.style.strokeWidth / 2 + JUMP_CLEAR;
      const half = clear + JUMP_FADE;
      // Keep clear of the ends: the gap must not eat an end or an arrowhead.
      const margin = upper.style.strokeWidth / 2 + JUMP_GAP + line.style.strokeWidth * 2;
      for (const point of points) {
        if (distanceFromEnds((traced[i] as Traced).path, point) > margin) {
          found.push({ point, clear, half });
        }
      }
    }
    if (found.length > 0) {
      gaps.set(line.id, found);
    }
  }
  return gaps;
}

type Extent = readonly [number, number, number, number];

interface Traced {
  path: Point[];
  extent: Extent;
}

// A line's path and extent, once per line: nodes are never changed in place,
// and most lines are the same objects from one change of the page to the next.
const linePaths = new WeakMap<StyledNode, Traced>();
function pathOf(line: StyledNode): Traced {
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
function cellSize(traced: readonly Traced[]): number {
  if (traced.length === 0) return 1;
  let sum = 0;
  for (const { extent } of traced) {
    const [x1, y1, x2, y2] = extent;
    sum += Math.max(x2 - x1, y2 - y1);
  }
  return Math.min(4096, Math.max(64, (2 * sum) / traced.length));
}

// Points where segments of `a` and `b` properly cross (not touching at an
// end, not running along each other).
export function crossings(a: readonly Point[], b: readonly Point[]): Point[] {
  const xy = Float64Array.from([...a, ...b].flatMap((p) => [p.x, p.y]));
  return crossingPoints(xy, 0, 2 * a.length, 2 * a.length, xy.length) ?? [];
}

const EPS = 1e-6;

// `crossings` of the paths at a..aEnd and b..bEnd in `xy` (x, y pairs), null
// for none. Most pairs of lines on a page get here, so nothing is made until
// a crossing is found.
function crossingPoints(
  xy: Float64Array,
  a: number,
  aEnd: number,
  b: number,
  bEnd: number,
): Point[] | null {
  let points: Point[] | null = null;
  for (let i = a + 2; i < aEnd; i += 2) {
    const p1x = xy[i - 2] as number;
    const p1y = xy[i - 1] as number;
    const rx = (xy[i] as number) - p1x;
    const ry = (xy[i + 1] as number) - p1y;
    for (let k = b + 2; k < bEnd; k += 2) {
      const q1x = xy[k - 2] as number;
      const q1y = xy[k - 1] as number;
      const sx = (xy[k] as number) - q1x;
      const sy = (xy[k + 1] as number) - q1y;
      const denom = rx * sy - ry * sx;
      if (Math.abs(denom) < EPS) continue; // parallel or collinear
      const qpx = q1x - p1x;
      const qpy = q1y - p1y;
      const t = (qpx * sy - qpy * sx) / denom;
      if (t <= EPS || t >= 1 - EPS) continue;
      const u = (qpx * ry - qpy * rx) / denom;
      if (u <= EPS || u >= 1 - EPS) continue;
      if (!points) points = [];
      points.push({ x: p1x + rx * t, y: p1y + ry * t });
    }
  }
  return points;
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
