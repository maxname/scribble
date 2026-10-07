// Orthogonal routes around obstacles (pure, world coordinates).
//
// Fast path: the simple elbow route, when it hits nothing. Otherwise a
// shortest path with few bends on a sparse grid made from the obstacles'
// edges (an orthogonal visibility graph), found with A*.
import type { Box, Point } from "./geometry";

// Clearance kept between a route and the shapes it passes.
export const CLEARANCE = 16;
// One bend costs as much as this much extra length (prefers simple routes).
const BEND_COST = 48;
// Obstacles farther than this from the endpoints' box are ignored.
const SEARCH_MARGIN = 400;
// Safety valve for huge diagrams.
const MAX_GRID = 160;

export type Direction = Point; // a unit axis vector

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
  let xs = uniqueSorted([from.x, to.x, ...near.flatMap((b) => [b.x, b.x + b.width])]);
  let ys = uniqueSorted([from.y, to.y, ...near.flatMap((b) => [b.y, b.y + b.height])]);
  const withMidpoints = (values: number[]) =>
    uniqueSorted([...values, ...values.slice(1).map((v, i) => (v + (values[i] as number)) / 2)]);
  if (xs.length * 2 <= MAX_GRID) xs = withMidpoints(xs);
  if (ys.length * 2 <= MAX_GRID) ys = withMidpoints(ys);
  if (xs.length > MAX_GRID || ys.length > MAX_GRID) {
    return null;
  }

  const blocked = (p: Point) => near.some((b) => inside(p, b));
  const key = (i: number, j: number) => i * ys.length + j;
  const startI = xs.indexOf(from.x);
  const startJ = ys.indexOf(from.y);
  const goalI = xs.indexOf(to.x);
  const goalJ = ys.indexOf(to.y);
  const arrive = { x: -toDir.x, y: -toDir.y }; // direction of the last move into `to`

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
      const g =
        s.g + Math.abs(next.x - here.x) + Math.abs(next.y - here.y) + (d === s.d ? 0 : BEND_COST);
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
const CACHE_LIMIT = 1000;

export function findRouteCached(
  from: Point,
  fromDir: Direction,
  to: Point,
  toDir: Direction,
  obstacles: readonly Box[],
): Point[] | null {
  const k = JSON.stringify([from, fromDir, to, toDir, obstacles]);
  const hit = cache.get(k);
  if (hit !== undefined) {
    return hit;
  }
  const route = findRoute(from, fromDir, to, toDir, obstacles);
  if (cache.size >= CACHE_LIMIT) {
    cache.delete(cache.keys().next().value as string);
  }
  cache.set(k, route);
  return route;
}
