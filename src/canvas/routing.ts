// Orthogonal routes around obstacles (pure, world coordinates).
//
// Fast path: the simple elbow route, when it hits nothing. Otherwise a
// shortest path with few bends on a sparse grid made from the obstacles'
// edges (an orthogonal visibility graph), found with A*. Lines already routed
// can be passed in: crossing one costs like two bends, so a route takes a
// short detour rather than cross (diagrams are read on paper too).
import type { Box, Point } from "./geometry";
import { BoxGrid } from "./spatial";

// Clearance kept between a route and the shapes it passes.
export const CLEARANCE = 16;
// The clearance a route falls back to where shapes stand closer than two
// clearances apart (blocks a grid row apart, a stub end between two blocks):
// through the gap rather than across the shapes.
export const TIGHT_CLEARANCE = 8;
// One bend costs as much as this much extra length (prefers simple routes).
export const BEND_COST = 48;
// Crossing another line costs this much extra length.
export const CROSSING_COST = 2 * BEND_COST;
// Running along a preferred channel (a run the user dragged) costs this
// share of its length, so routes round obstacles keep to it where they can.
const PREFERRED = 0.5;

// Preferred coordinates for the middle runs: x for vertical, y for horizontal.
export interface Preferred {
  x?: number;
  y?: number;
}
// Obstacles farther than this from the endpoints' box are ignored.
export const SEARCH_MARGIN = 400;
// Safety valve for huge diagrams.
const MAX_GRID = 160;

export type Direction = Point; // a unit axis vector
// A segment of another line; only axis-aligned ones are taken into account.
export type Segment = readonly [Point, Point];

// The segments of the lines routed so far, looked up by where they are: a
// route only meets the ones near it, however many there are on the page.
export class RoutedSegments {
  private readonly list: Segment[] = [];
  private readonly grid = new BoxGrid(256);

  get size(): number {
    return this.list.length;
  }

  add(a: Point, b: Point): void {
    this.grid.add(
      this.list.length,
      Math.min(a.x, b.x),
      Math.min(a.y, b.y),
      Math.max(a.x, b.x),
      Math.max(a.y, b.y),
    );
    this.list.push([a, b]);
  }

  // Those whose box meets x1..x2 × y1..y2 (edges included), in the order
  // they were added.
  near(x1: number, y1: number, x2: number, y2: number): Segment[] {
    return this.grid.near(x1, y1, x2, y2).flatMap((i) => {
      const segment = this.list[i] as Segment;
      const [a, b] = segment;
      return Math.max(a.x, b.x) >= x1 &&
        Math.min(a.x, b.x) <= x2 &&
        Math.max(a.y, b.y) >= y1 &&
        Math.min(a.y, b.y) <= y2
        ? [segment]
        : [];
    });
  }

  // Those that may cross `path` (whose box meets the path's).
  nearPath(path: readonly Point[]): Segment[] {
    let x1 = Number.POSITIVE_INFINITY;
    let y1 = Number.POSITIVE_INFINITY;
    let x2 = Number.NEGATIVE_INFINITY;
    let y2 = Number.NEGATIVE_INFINITY;
    for (const p of path) {
      x1 = Math.min(x1, p.x);
      y1 = Math.min(y1, p.y);
      x2 = Math.max(x2, p.x);
      y2 = Math.max(y2, p.y);
    }
    return this.near(x1, y1, x2, y2);
  }
}

const EPS = 1e-6;

// Whether axis-aligned segments a–b and c–d properly cross (not touching at an
// end, not running along each other).
function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const abVertical = a.x === b.x;
  const cdVertical = c.x === d.x;
  if (abVertical === cdVertical) {
    return false;
  }
  const [v1, v2, h1, h2] = abVertical ? [a, b, c, d] : [c, d, a, b];
  if (h1.y !== h2.y) {
    return false;
  }
  const x = v1.x;
  const y = h1.y;
  return (
    x > Math.min(h1.x, h2.x) + EPS &&
    x < Math.max(h1.x, h2.x) - EPS &&
    y > Math.min(v1.y, v2.y) + EPS &&
    y < Math.max(v1.y, v2.y) - EPS
  );
}

// How many times `path` crosses `others`.
export function countCrossings(path: readonly Point[], others: readonly Segment[]): number {
  let count = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    for (const [c, d] of others) {
      if (segmentsCross(a, b, c, d)) count++;
    }
  }
  return count;
}

// What the router minimises: length, bends and crossings.
export function routeCost(path: readonly Point[], others: readonly Segment[] = []): number {
  let cost = countCrossings(path, others) * CROSSING_COST;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    cost += Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    const c = path[i + 1];
    if (c && (a.x === b.x) !== (b.x === c.x)) cost += BEND_COST;
  }
  return cost;
}

// Index of the gap between consecutive sorted values that `v` lies strictly
// inside; a value on a grid line counts for the gap ending there.
function gapIndex(values: readonly number[], v: number): number {
  let lo = 0;
  let hi = values.length - 1;
  if (v <= (values[0] as number) || v > (values[hi] as number)) return -1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((values[mid] as number) < v) lo = mid;
    else hi = mid;
  }
  return lo;
}

export function inflate(box: Box, by: number): Box {
  return { x: box.x - by, y: box.y - by, width: box.width + 2 * by, height: box.height + 2 * by };
}

// Whether the axis-aligned segment a–b passes through the interior of `box`.
export function segmentCrosses(a: Point, b: Point, box: Box): boolean {
  const left = box.x;
  const right = box.x + box.width;
  const top = box.y;
  const bottom = box.y + box.height;
  const eps = 1e-6;
  if (a.y === b.y) {
    if (a.y <= top + eps || a.y >= bottom - eps) return false;
    const x1 = Math.min(a.x, b.x);
    const x2 = Math.max(a.x, b.x);
    return x2 > left + eps && x1 < right - eps;
  }
  if (a.x === b.x) {
    if (a.x <= left + eps || a.x >= right - eps) return false;
    const y1 = Math.min(a.y, b.y);
    const y2 = Math.max(a.y, b.y);
    return y2 > top + eps && y1 < bottom - eps;
  }
  return false;
}

export function pathCrosses(path: readonly Point[], obstacles: readonly Box[]): boolean {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    if (obstacles.some((box) => segmentCrosses(a, b, box))) {
      return true;
    }
  }
  return false;
}

function inside(p: Point, box: Box): boolean {
  return p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height;
}

const uniqueSorted = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);

// Shortest low-bend path from `from` (leaving along `fromDir`) to `to`
// (arriving against `toDir`, i.e. heading `-toDir` into the end), avoiding
// `obstacles` (already inflated). Returns the vertices including `from` and
// `to`, or null when there is no way through.
export function findRoute(
  from: Point,
  fromDir: Direction,
  to: Point,
  toDir: Direction,
  obstacles: readonly Box[],
  others: readonly Segment[] = [],
  preferred: Preferred = {},
): Point[] | null {
  const area = {
    x: Math.min(from.x, to.x) - SEARCH_MARGIN,
    y: Math.min(from.y, to.y) - SEARCH_MARGIN,
    width: Math.abs(from.x - to.x) + 2 * SEARCH_MARGIN,
    height: Math.abs(from.y - to.y) + 2 * SEARCH_MARGIN,
  };
  const near = obstacles.filter(
    (b) =>
      b.x < area.x + area.width &&
      b.x + b.width > area.x &&
      b.y < area.y + area.height &&
      b.y + b.height > area.y,
  );
  // Candidate lines: the endpoints, every obstacle edge, and the corridors
  // between neighbouring edges (routes look better centred in gaps).
  const own = (v: number | undefined) => (v === undefined ? [] : [v]);
  let xs = uniqueSorted([
    from.x,
    to.x,
    ...own(preferred.x),
    ...near.flatMap((b) => [b.x, b.x + b.width]),
  ]);
  let ys = uniqueSorted([
    from.y,
    to.y,
    ...own(preferred.y),
    ...near.flatMap((b) => [b.y, b.y + b.height]),
  ]);
  const withMidpoints = (values: number[]) =>
    uniqueSorted([...values, ...values.slice(1).map((v, i) => (v + (values[i] as number)) / 2)]);
  if (xs.length * 2 <= MAX_GRID) xs = withMidpoints(xs);
  if (ys.length * 2 <= MAX_GRID) ys = withMidpoints(ys);
  if (xs.length > MAX_GRID || ys.length > MAX_GRID) {
    return null;
  }

  const blocked = (p: Point) => near.some((b) => inside(p, b));
  const key = (i: number, j: number) => i * ys.length + j;

  // Crossings per grid edge: horizontal edge (i → i+1 on row j) is crossed by
  // vertical segments of other lines, vertical edge (j → j+1 on column i) by
  // horizontal ones.
  const crossH = new Map<number, number>();
  const crossV = new Map<number, number>();
  for (const [a, b] of others) {
    if (a.x === b.x && a.y !== b.y) {
      const i = gapIndex(xs, a.x);
      if (i < 0) continue;
      const [y1, y2] = a.y < b.y ? [a.y, b.y] : [b.y, a.y];
      ys.forEach((y, j) => {
        if (y > y1 + EPS && y < y2 - EPS) crossH.set(key(i, j), (crossH.get(key(i, j)) ?? 0) + 1);
      });
    } else if (a.y === b.y && a.x !== b.x) {
      const j = gapIndex(ys, a.y);
      if (j < 0) continue;
      const [x1, x2] = a.x < b.x ? [a.x, b.x] : [b.x, a.x];
      xs.forEach((x, i) => {
        if (x > x1 + EPS && x < x2 - EPS) crossV.set(key(i, j), (crossV.get(key(i, j)) ?? 0) + 1);
      });
    }
  }
  const crossingsOf = (i: number, j: number, ni: number, nj: number) =>
    nj === j
      ? (crossH.get(key(Math.min(i, ni), j)) ?? 0)
      : (crossV.get(key(i, Math.min(j, nj))) ?? 0);
  const startI = xs.indexOf(from.x);
  const startJ = ys.indexOf(from.y);
  const goalI = xs.indexOf(to.x);
  const goalJ = ys.indexOf(to.y);
  const arrive = { x: -toDir.x, y: -toDir.y }; // direction of the last move into `to`
  // An end lying inside an obstacle is never stepped onto (only the start is
  // taken unchecked), so there is no way in: say so without searching the
  // whole grid for one.
  if (blocked(to) && (startI !== goalI || startJ !== goalJ)) {
    return null;
  }

  // State: grid node + the direction we arrived with (0..3).
  const DIRS: Direction[] = [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 },
  ];
  const dirIndex = (d: Direction) => DIRS.findIndex((o) => o.x === d.x && o.y === d.y);
  const heuristic = (i: number, j: number) =>
    Math.abs((xs[i] as number) - to.x) + Math.abs((ys[j] as number) - to.y);

  type State = { i: number; j: number; d: number; g: number; f: number; parent: State | null };
  const best = new Map<number, number>();
  const open: State[] = [];
  const push = (s: State) => {
    // Binary heap on f.
    open.push(s);
    let k = open.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if ((open[p] as State).f <= (open[k] as State).f) break;
      [open[p], open[k]] = [open[k] as State, open[p] as State];
      k = p;
    }
  };
  const pop = (): State | undefined => {
    const top = open[0];
    const last = open.pop();
    if (open.length > 0 && last) {
      open[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < open.length && (open[l] as State).f < (open[m] as State).f) m = l;
        if (r < open.length && (open[r] as State).f < (open[m] as State).f) m = r;
        if (m === k) break;
        [open[m], open[k]] = [open[k] as State, open[m] as State];
        k = m;
      }
    }
    return top;
  };

  const startDir = dirIndex(fromDir);
  push({ i: startI, j: startJ, d: startDir, g: 0, f: heuristic(startI, startJ), parent: null });
  best.set(key(startI, startJ) * 4 + startDir, 0);
  let goal: State | null = null;
  let expanded = 0;
  while (open.length > 0 && expanded < 50_000) {
    const s = pop() as State;
    expanded++;
    if (s.i === goalI && s.j === goalJ) {
      // Arriving against the end's side costs a bend.
      const penalty = s.d === dirIndex(arrive) ? 0 : BEND_COST;
      if (!goal || s.g + penalty < goal.g) {
        goal = { ...s, g: s.g + penalty };
      }
      continue;
    }
    if (goal && s.f >= goal.g) {
      break;
    }
    const here = { x: xs[s.i] as number, y: ys[s.j] as number };
    for (let d = 0; d < 4; d++) {
      const dir = DIRS[d] as Direction;
      // Never reverse onto the segment we came along.
      const back = DIRS[s.d] as Direction;
      if (dir.x === -back.x && dir.y === -back.y) continue;
      const ni = s.i + dir.x;
      const nj = s.j + dir.y;
      if (ni < 0 || nj < 0 || ni >= xs.length || nj >= ys.length) continue;
      const next = { x: xs[ni] as number, y: ys[nj] as number };
      if (blocked(next) || near.some((b) => segmentCrosses(here, next, b))) continue;
      const vertical = next.x === here.x;
      const along = vertical ? preferred.x === here.x : preferred.y === here.y;
      const g =
        s.g +
        (Math.abs(next.x - here.x) + Math.abs(next.y - here.y)) * (along ? PREFERRED : 1) +
        (d === s.d ? 0 : BEND_COST) +
        crossingsOf(s.i, s.j, ni, nj) * CROSSING_COST;
      const k = key(ni, nj) * 4 + d;
      if (g >= (best.get(k) ?? Number.POSITIVE_INFINITY)) continue;
      best.set(k, g);
      push({ i: ni, j: nj, d, g, f: g + heuristic(ni, nj), parent: s });
    }
  }
  if (!goal) {
    return null;
  }
  const path: Point[] = [];
  for (let s: State | null = goal; s; s = s.parent) {
    path.push({ x: xs[s.i] as number, y: ys[s.j] as number });
  }
  return path.reverse();
}

// Memo for routes: resolving runs on every document change (each drag step).
const cache = new Map<string, Point[] | null>();
// Room for every route of a big page (a few per line), so a pass over it
// does not evict its own routes.
const CACHE_LIMIT = 8000;

export function findRouteCached(
  from: Point,
  fromDir: Direction,
  to: Point,
  toDir: Direction,
  obstacles: readonly Box[],
  others: readonly Segment[] | RoutedSegments = [],
  preferred: Preferred = {},
): Point[] | null {
  // Only lines near the endpoints can matter (and keep the key short).
  const x1 = Math.min(from.x, to.x) - SEARCH_MARGIN;
  const x2 = Math.max(from.x, to.x) + SEARCH_MARGIN;
  const y1 = Math.min(from.y, to.y) - SEARCH_MARGIN;
  const y2 = Math.max(from.y, to.y) + SEARCH_MARGIN;
  const nearby =
    others instanceof RoutedSegments
      ? others.near(x1, y1, x2, y2)
      : others.filter(
          ([a, b]) =>
            Math.max(a.x, b.x) >= x1 &&
            Math.min(a.x, b.x) <= x2 &&
            Math.max(a.y, b.y) >= y1 &&
            Math.min(a.y, b.y) <= y2,
        );
  // Only the obstacles findRoute looks at: moving a shape far away keeps
  // the route cached.
  const near = obstacles.filter(
    (b) => b.x < x2 && b.x + b.width > x1 && b.y < y2 && b.y + b.height > y1,
  );
  const k = JSON.stringify([from, fromDir, to, toDir, near, nearby, preferred]);
  const hit = cache.get(k);
  if (hit !== undefined) {
    return hit;
  }
  const route = findRoute(from, fromDir, to, toDir, near, nearby, preferred);
  if (cache.size >= CACHE_LIMIT) {
    cache.delete(cache.keys().next().value as string);
  }
  cache.set(k, route);
  return route;
}
