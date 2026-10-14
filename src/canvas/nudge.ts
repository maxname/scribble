// Separates orthogonal connectors that run on top of or close to each other
// (pure).
//
// After routing, interior segments ("runs") of different lines are spread
// NUDGE_GAP apart. Only interior runs move (both neighbours are
// perpendicular, so they just stretch); the stubs at the ports stay put.
//
// Brackets — runs whose neighbours both go the same way (out of a side and
// back in) — that lie close together are spaced evenly, outwards only (so
// none is pushed into the shapes they wrap), nested: the one spanning more
// goes outside, so they do not cross.
//
// Other runs sharing exactly the same track are fanned out around it; of two
// heading the same way, the one that joins the track further along leaves it
// first, so they do not cross either.
//
// Finally, runs still closer than a gap to another line (near, not on one
// track) are spread evenly, keeping their order, with brackets innermost.
import { GRID, type Point } from "./geometry";
import { BoxGrid } from "./spatial";

export const NUDGE_GAP = GRID;

interface Run {
  path: number; // index of the path
  k: number; // segment path[k] → path[k + 1]
  vertical: boolean;
  coord: number; // x for vertical runs, y for horizontal ones
  from: number;
  to: number; // range along the run
  key: number; // sort key within a shared track
  flip: boolean; // incoming from the far side: offsets mirror
  // Where the path turns at the run's low / high end (by coordinate along
  // the run): -1 / +1 across, towards smaller / larger coordinates.
  turnLow: number;
  turnHigh: number;
  // Brackets only: the side both neighbours are on (+1/-1); the run may
  // only move away from it.
  opens: number;
}

const EPS = 0.5;

// `paths` are full vertex lists (start, bends…, end). Returns new paths.
export function nudgePaths(paths: readonly Point[][]): Point[][] {
  const runs = collectRuns(paths);
  const targets = new Map<string, number>(); // `${path}:${k}` → new coord

  // 1. Brackets close to each other: even spacing, outwards, nested.
  for (const vertical of [true, false]) {
    for (const opens of [1, -1]) {
      const brackets = runs.filter((r) => r.vertical === vertical && r.opens === opens);
      for (const cluster of clusters(brackets, NUDGE_GAP * 1.5)) {
        if (new Set(cluster.map((r) => r.path)).size < 2) continue;
        // Outermost (largest span) first; the innermost stays where it can.
        cluster.sort((a, b) => b.to - b.from - (a.to - a.from) || a.path - b.path);
        const n = cluster.length;
        const away = -opens; // direction runs may move in
        const anchor =
          away < 0
            ? Math.min(...cluster.map((r, i) => r.coord + (n - 1 - i) * NUDGE_GAP))
            : Math.max(...cluster.map((r, i) => r.coord - (n - 1 - i) * NUDGE_GAP));
        cluster.forEach((run, i) => {
          targets.set(`${run.path}:${run.k}`, anchor + away * (n - 1 - i) * NUDGE_GAP);
        });
      }
    }
  }

  // 2. Other runs on exactly the same track: fan out around it.
  const byTrack = new Map<string, Run[]>();
  for (const run of runs) {
    if (targets.has(`${run.path}:${run.k}`)) continue;
    const track = `${run.vertical ? "v" : "h"}:${Math.round(run.coord / EPS)}`;
    const list = byTrack.get(track) ?? [];
    list.push(run);
    byTrack.set(track, list);
  }
  for (const list of byTrack.values()) {
    for (const bundle of clusters(list, EPS)) {
      if (new Set(bundle.map((r) => r.path)).size < 2) continue;
      const ordered = orderBundle(bundle);
      ordered.forEach((run, i) => {
        const shift = (i - (ordered.length - 1) / 2) * NUDGE_GAP;
        targets.set(`${run.path}:${run.k}`, run.coord + shift);
      });
    }
  }

  // 3. Whatever still runs closer than a gap to another line (near but not
  // exactly on one track, or a bracket next to a through run): spread evenly;
  // brackets still only move outwards.
  // Runs exactly a gap from the cluster join it (chained), so spreading one
  // pair never pushes it into the next line; repeat until nothing moves.
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    const placed = runs.map((run) => ({
      ...run,
      coord: targets.get(`${run.path}:${run.k}`) ?? run.coord,
      original: run.coord,
    }));
    for (const vertical of [true, false]) {
      const list = placed.filter((r) => r.vertical === vertical);
      for (const cluster of clusters(list, NUDGE_GAP + EPS)) {
        if (new Set(cluster.map((r) => r.path)).size < 2) continue;
        if (!cluster.some((a) => cluster.some((b) => a !== b && tooClose(a, b)))) continue;
        // Brackets innermost (nearest the shapes they wrap), the rest outside
        // them in their current order: no crossings, nothing pushed inwards.
        cluster.sort((a, b) => a.opens - b.opens || a.coord - b.coord || a.path - b.path);
        const n = cluster.length;
        const mean = cluster.reduce((sum, r) => sum + r.coord, 0) / n;
        const spread = cluster.map((_, i) => mean + (i - (n - 1) / 2) * NUDGE_GAP);
        // A bracket may not move towards the side it opens to (from where it
        // was routed); shift the whole set as little as that allows.
        let low = Number.NEGATIVE_INFINITY;
        let high = Number.POSITIVE_INFINITY;
        cluster.forEach((run, i) => {
          const room = run.original - (spread[i] as number);
          if (run.opens > 0) high = Math.min(high, room);
          if (run.opens < 0) low = Math.max(low, room);
        });
        const shift = low > high ? high : Math.min(Math.max(0, low), high);
        cluster.forEach((run, i) => {
          const target = (spread[i] as number) + shift;
          if (Math.abs(target - run.coord) > EPS) moved = true;
          targets.set(`${run.path}:${run.k}`, target);
        });
      }
    }
    if (!moved) break;
  }

  if (targets.size === 0) {
    return paths.map((path) => [...path]);
  }
  return paths.map((path, p) => {
    const next = path.map((point) => ({ ...point }));
    for (let k = 1; k + 2 < path.length; k++) {
      const target = targets.get(`${p}:${k}`);
      if (target === undefined) continue;
      const a = next[k] as Point;
      const b = next[k + 1] as Point;
      if (a.x === b.x) {
        a.x = target;
        b.x = target;
      } else {
        a.y = target;
        b.y = target;
      }
    }
    return next;
  });
}

function collectRuns(paths: readonly Point[][]): Run[] {
  const runs: Run[] = [];
  paths.forEach((path, p) => {
    for (let k = 1; k + 2 < path.length; k++) {
      const a = path[k] as Point;
      const b = path[k + 1] as Point;
      const before = path[k - 1] as Point;
      const after = path[k + 2] as Point;
      const vertical = a.x === b.x && a.y !== b.y;
      const horizontal = a.y === b.y && a.x !== b.x;
      if (!vertical && !horizontal) continue;
      const along = vertical ? "y" : "x";
      const across = vertical ? "x" : "y";
      const forward = b[along] > a[along];
      const sideBefore = Math.sign(before[across] - a[across]);
      const sideAfter = Math.sign(after[across] - b[across]);
      const [turnLow, turnHigh] = forward ? [sideBefore, sideAfter] : [sideAfter, sideBefore];
      runs.push({
        path: p,
        k,
        vertical,
        coord: a[across],
        from: Math.min(a[along], b[along]),
        to: Math.max(a[along], b[along]),
        // Heading forward: the later a run joins, the earlier it leaves.
        key: forward ? -a[along] : a[along],
        flip: before[across] > a[across],
        opens: sideBefore !== 0 && sideBefore === sideAfter ? sideBefore : 0,
        turnLow,
        turnHigh,
      });
    }
  });
  return runs;
}

// Which of two runs on one track goes on the smaller-coordinate side so they
// do not cross: where both turn the same way at an end, the one reaching
// further along goes on the outside of that turn. -1: a first, 1: b first,
// 0: no preference.
function turnOrder(a: Run, b: Run): number {
  const atLow =
    a.turnLow !== 0 && a.turnLow === b.turnLow && a.from !== b.from
      ? // Reaching lower = outside: on the side away from the turn.
        a.from < b.from
        ? -a.turnLow
        : a.turnLow
      : a.turnLow !== b.turnLow && a.turnLow !== 0 && b.turnLow !== 0
        ? // Turning opposite ways: each on the side it turns to.
          a.turnLow < b.turnLow
          ? -1
          : 1
        : 0;
  const atHigh =
    a.turnHigh !== 0 && a.turnHigh === b.turnHigh && a.to !== b.to
      ? a.to > b.to
        ? -a.turnHigh
        : a.turnHigh
      : a.turnHigh !== b.turnHigh && a.turnHigh !== 0 && b.turnHigh !== 0
        ? a.turnHigh < b.turnHigh
          ? -1
          : 1
        : 0;
  return atLow || atHigh;
}

// Orders a bundle of runs sharing one track (smaller coordinate first) so
// that as few as possible cross: by where they turn at their ends; where
// that says nothing, by where they join the track.
function orderBundle(bundle: readonly Run[]): Run[] {
  const fallback = (a: Run, b: Run) => {
    const ka = a.flip ? -a.key : a.key;
    const kb = b.flip ? -b.key : b.key;
    return ka - kb || a.path - b.path;
  };
  // Insertion by pairwise preference (the comparison need not be transitive).
  const ordered: Run[] = [];
  for (const run of [...bundle].sort(fallback)) {
    let at = ordered.length;
    while (at > 0 && turnOrder(ordered[at - 1] as Run, run) > 0) at--;
    ordered.splice(at, 0, run);
  }
  return ordered;
}

// Different lines running side by side closer than a gap.
function tooClose(a: Run, b: Run): boolean {
  return (
    a.path !== b.path &&
    Math.abs(a.coord - b.coord) < NUDGE_GAP - EPS &&
    a.from < b.to - EPS &&
    b.from < a.to - EPS
  );
}

// Groups runs that overlap along their length and lie within `reach` of each
// other across it (chained). Each group lists its runs as found: from its
// first run, each one's neighbours in list order. (Exported for tests.)
export function clusters<T extends Pick<Run, "coord" | "from" | "to">>(
  runs: readonly T[],
  reach: number,
): T[][] {
  // Neighbours are looked up in a grid (across × along): only runs nearby
  // are tested.
  const grid = new BoxGrid(128);
  runs.forEach((run, i) => {
    grid.add(i, run.coord, run.from, run.coord, run.to);
  });
  const groups: T[][] = [];
  const seen = new Uint8Array(runs.length);
  runs.forEach((start, first) => {
    if (seen[first]) return;
    const group = [start];
    seen[first] = 1;
    for (let i = 0; i < group.length; i++) {
      const a = group[i] as T;
      for (const j of grid.near(a.coord - reach, a.from, a.coord + reach, a.to)) {
        const b = runs[j] as T;
        if (
          !seen[j] &&
          Math.abs(a.coord - b.coord) <= reach &&
          a.from < b.to - EPS &&
          b.from < a.to - EPS
        ) {
          seen[j] = 1;
          group.push(b);
        }
      }
    }
    groups.push(group);
  });
  return groups;
}
