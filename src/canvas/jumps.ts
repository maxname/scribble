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
// `groupOf`: lines of one group never fade under one another (a bundle's
// links and its shared runs: bundle.ts crossingLines).
export function lineGaps(
  nodes: readonly StyledNode[],
  groupOf?: (line: StyledNode) => string | undefined,
): Map<string, readonly Gap[]> {
  return new LineCrossings().gaps(nodes, groupOf);
}

// Up to this many lines to test again are each tested against all the others
// one by one; more get the index (`BoxGrid`) over all the lines.
const SCAN_CHANGED = 32;

// `lineGaps` kept from one call to the next (the editor keeps one per page).
// Which lines cross is kept per pair, so after a change only the lines whose
// paths changed are tested again, against all the others — O(N) for a line
// moved among thousands of long ones across one band, where testing every
// pair is O(N²) — and only the lines whose crossings, their partners' widths
// or the z-order changed get their gaps put together again. What changed is
// found by comparing the paths exactly (lines routed again come as new
// objects), not taken from the document, so every call gives exactly
// `lineGaps` of the nodes it is given, whatever happened in between (undo,
// someone else's edits, routes moved by others). The gaps of lines whose
// crossings did not change are the same arrays as last time (never changed).
export class LineCrossings {
  // Per line key: its id (a repeated id gets a key of its own).
  private lines = new Map<string, Crossed>();
  // The keys in z-order, as at the last call.
  private order: string[] = [];

  gaps(
    nodes: readonly StyledNode[],
    groupOf: (line: StyledNode) => string | undefined = () => undefined,
  ): Map<string, readonly Gap[]> {
    const lines = nodes.filter((node) => node.type === "line");
    const count = lines.length;
    const previous = this.lines;
    const next = new Map<string, Crossed>();
    const keys: string[] = new Array(count);
    const entries: Crossed[] = new Array(count);
    // New lines and lines whose paths changed: tested again.
    const changed = new Uint8Array(count);
    let changedCount = 0;
    for (let i = 0; i < count; i++) {
      const line = lines[i] as StyledNode;
      let key = line.id;
      for (let n = 1; next.has(key); n++) key = `${line.id}\u0000${n}`;
      const traced = pathOf(line);
      const width = line.style.strokeWidth;
      const group = groupOf(line);
      let entry = previous.get(key);
      // (A line joining or leaving a group is tested again, as one moved.)
      if (
        entry &&
        entry.group === group &&
        (entry.traced === traced || samePath(entry.traced.path, traced.path))
      ) {
        entry.traced = traced;
        if (!Object.is(entry.width, width)) {
          // Its gaps keep clear of its ends by its width; the gaps it makes
          // in the lines under it are as wide as it is.
          entry.width = width;
          entry.gaps = null;
          for (const other of entry.partners.keys()) {
            const partner = previous.get(other);
            if (partner) partner.gaps = null;
          }
        }
      } else {
        if (entry) detach(key, entry, previous);
        entry = { traced, width, group, index: i, partners: new Map(), gaps: null };
        changed[i] = 1;
        changedCount++;
      }
      entry.index = i;
      keys[i] = key;
      entries[i] = entry;
      next.set(key, entry);
    }
    for (const [key, entry] of previous) {
      if (!next.has(key)) detach(key, entry, previous);
    }
    // Lines that kept their paths but changed places in the z-order among
    // themselves: the gaps under them come in another order, or belong to
    // the other line of a pair.
    const kept = (key: string) => {
      const entry = next.get(key);
      return entry !== undefined && entry === previous.get(key);
    };
    const before = this.order;
    for (let a = 0, b = 0; ; a++, b++) {
      while (a < before.length && !kept(before[a] as string)) a++;
      while (b < count && changed[b]) b++;
      if (a >= before.length || b >= count) break;
      if (before[a] !== keys[b]) {
        for (const entry of entries) entry.gaps = null;
        break;
      }
    }
    if (changedCount > 0) {
      discover(keys, entries, changed, changedCount);
    }
    const gaps = new Map<string, readonly Gap[]>();
    for (let i = 0; i < count; i++) {
      const entry = entries[i] as Crossed;
      if (entry.partners.size === 0) continue;
      entry.gaps ??= gapsUnder(keys[i] as string, entry, next);
      if (entry.gaps.length > 0) {
        gaps.set((lines[i] as StyledNode).id, entry.gaps);
      }
    }
    this.lines = next;
    this.order = keys;
    return gaps;
  }
}

// A line as last seen, with the lines crossing it.
interface Crossed {
  traced: Traced;
  width: number;
  // Lines of one group do not fade under one another (undefined: none).
  group: string | undefined;
  // Its place among the lines in z-order.
  index: number;
  // The lines crossing it (by key), each pair's crossings shared by both.
  partners: Map<string, CrossingPair>;
  // The gaps under it as last put together (null: to do again).
  gaps: Gap[] | null;
}

interface CrossingPair {
  // The key of the line the points were found along: the lower one (they
  // are found again along the other when the z-order turns the pair round).
  along: string;
  points: Point[];
}

// Same points, exactly (another object for a line routed again).
function samePath(a: readonly Point[], b: readonly Point[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i] as Point;
    const q = b[i] as Point;
    if (!Object.is(p.x, q.x) || !Object.is(p.y, q.y)) return false;
  }
  return true;
}

// Unlinks a line that changed or went from the lines crossing it, whose gaps
// are then put together again.
function detach(key: string, entry: Crossed, lines: ReadonlyMap<string, Crossed>): void {
  for (const other of entry.partners.keys()) {
    const partner = lines.get(other);
    if (partner) {
      partner.partners.delete(key);
      partner.gaps = null;
    }
  }
  entry.partners.clear();
}

// Finds the pairs of crossing lines with a changed one in them (each pair
// once, along the lower line) and links them.
function discover(
  keys: readonly string[],
  entries: readonly Crossed[],
  changed: Uint8Array,
  changedCount: number,
): void {
  const count = entries.length;
  // All the paths' points in one array (x, y pairs; line i's from
  // starts[i] to starts[i + 1]), and their extents (x1, y1, x2, y2 each).
  const starts = new Int32Array(count + 1);
  for (let i = 0; i < count; i++) {
    starts[i + 1] = (starts[i] as number) + 2 * (entries[i] as Crossed).traced.path.length;
  }
  const xy = new Float64Array(starts[count] as number);
  const extents = new Float64Array(4 * count);
  for (let i = 0; i < count; i++) {
    const { path, extent } = (entries[i] as Crossed).traced;
    let at = starts[i] as number;
    for (const p of path) {
      xy[at++] = p.x;
      xy[at++] = p.y;
    }
    extents.set(extent, 4 * i);
  }
  // Every line changed (the first call): each pair from its lower line.
  const all = changedCount === count;
  // Only lines in the same cells are compared: lines whose extents do not
  // meet cannot cross (most pairs on a big page).
  let grid: BoxGrid | null = null;
  if (changedCount > SCAN_CHANGED) {
    grid = new BoxGrid(cellSize(entries));
    for (let i = 0; i < count; i++) {
      grid.add(
        i,
        extents[4 * i] as number,
        extents[4 * i + 1] as number,
        extents[4 * i + 2] as number,
        extents[4 * i + 3] as number,
      );
    }
  }
  const link = (lower: number, upper: number, points: Point[]) => {
    const pair = { along: keys[lower] as string, points };
    const a = entries[lower] as Crossed;
    const b = entries[upper] as Crossed;
    if (a.group !== undefined && a.group === b.group) return;
    a.partners.set(keys[upper] as string, pair);
    b.partners.set(keys[lower] as string, pair);
    a.gaps = null;
    b.gaps = null;
  };
  let tested = 0;
  for (let i = 0; i < count; i++) {
    if (!changed[i]) continue;
    const x1 = extents[4 * i] as number;
    const y1 = extents[4 * i + 1] as number;
    const x2 = extents[4 * i + 2] as number;
    const y2 = extents[4 * i + 3] as number;
    const from = starts[i] as number;
    const to = starts[i + 1] as number;
    // The lines to test it with: all but itself and the changed ones before
    // it (those were tested with it already).
    const remaining = count - 1 - tested;
    tested++;
    // A line over this one, and one under it (the points are found along
    // the lower line). Lines whose extents do not meet cannot cross.
    const over = (j: number) => {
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
      if (points) link(i, j, points);
    };
    const under = (j: number) => {
      const at = 4 * j;
      if (
        (extents[at] as number) > x2 ||
        (extents[at + 2] as number) < x1 ||
        (extents[at + 1] as number) > y2 ||
        (extents[at + 3] as number) < y1
      ) {
        return;
      }
      const points = crossingPoints(xy, starts[j] as number, starts[j + 1] as number, from, to);
      if (points) link(j, i, points);
    };
    // Where the index would go through about as many lines as there are to
    // test (long lines across one band: all their extents meet), those are
    // tested one by one instead.
    if (!grid || grid.load(x1, y1, x2, y2) >= remaining) {
      if (!all) {
        for (let j = 0; j < i; j++) {
          if (!changed[j]) under(j);
        }
      }
      for (let j = i + 1; j < count; j++) over(j);
    } else {
      grid.visit(x1, y1, x2, y2, (j) => {
        if (j > i) over(j);
        else if (j < i && !changed[j]) under(j);
      });
    }
  }
}

// The gaps under a line: where the lines over it (in z-order) cross it, each
// as it comes along them, but not near its ends.
function gapsUnder(key: string, entry: Crossed, lines: ReadonlyMap<string, Crossed>): Gap[] {
  const over: { upper: Crossed; pair: CrossingPair }[] = [];
  for (const [other, pair] of entry.partners) {
    const upper = lines.get(other);
    if (upper && upper.index > entry.index) over.push({ upper, pair });
  }
  over.sort((a, b) => a.upper.index - b.upper.index);
  const path = entry.traced.path;
  const found: Gap[] = [];
  for (const { upper, pair } of over) {
    if (pair.along !== key) {
      // Found along the other line: the points along this one (the same
      // crossings, worked out from this line as lineGaps does).
      pair.points = crossings(path, upper.traced.path);
      pair.along = key;
    }
    const clear = upper.width / 2 + JUMP_CLEAR;
    const half = clear + JUMP_FADE;
    // Keep clear of the ends: the gap must not eat an end or an arrowhead.
    const margin = upper.width / 2 + JUMP_GAP + entry.width * 2;
    for (const point of pair.points) {
      if (distanceFromEnds(path, point) > margin) {
        found.push({ point, clear, half });
      }
    }
  }
  return found;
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
function cellSize(lines: readonly Crossed[]): number {
  if (lines.length === 0) return 1;
  let sum = 0;
  for (const { traced } of lines) {
    const [x1, y1, x2, y2] = traced.extent;
    sum += Math.max(x2 - x1, y2 - y1);
  }
  return Math.min(4096, Math.max(64, (2 * sum) / lines.length));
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
