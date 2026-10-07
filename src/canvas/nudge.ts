// Separates orthogonal connectors that run on top of each other (pure).
//
// After routing, interior segments of different lines lying on the same
// line and overlapping are spread CHANNEL_GAP apart. Only interior segments
// move (both neighbours are perpendicular, so they just stretch); the stubs
// at the ports stay put. The order within a bundle avoids crossings: of two
// runs heading the same way, the one that joins the bundle further along
// leaves the shared track first.
import type { Point } from "./geometry";

export const NUDGE_GAP = 8;

interface Run {
  path: number; // index of the path
  k: number; // segment path[k] → path[k + 1]
  vertical: boolean;
  coord: number; // x for vertical runs, y for horizontal ones
  from: number;
  to: number; // range along the run
  key: number; // sort key within a bundle
  flip: boolean; // incoming from the far side: offsets mirror
}

const EPS = 0.5;

// `paths` are full vertex lists (start, bends…, end). Returns new paths.
export function nudgePaths(paths: readonly Point[][]): Point[][] {
  const runs: Run[] = [];
  paths.forEach((path, p) => {
    for (let k = 1; k + 2 < path.length; k++) {
      const a = path[k] as Point;
      const b = path[k + 1] as Point;
      const before = path[k - 1] as Point;
      const vertical = a.x === b.x && a.y !== b.y;
      const horizontal = a.y === b.y && a.x !== b.x;
      if (!vertical && !horizontal) continue;
      const along = vertical ? "y" : "x";
      const across = vertical ? "x" : "y";
      const forward = b[along] > a[along];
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
      });
    }
  });

  // Bundles: same orientation, same track, overlapping ranges, ≥ 2 paths.
  const byTrack = new Map<string, Run[]>();
  for (const run of runs) {
    const track = `${run.vertical ? "v" : "h"}:${Math.round(run.coord / EPS)}`;
    const list = byTrack.get(track) ?? [];
    list.push(run);
    byTrack.set(track, list);
  }
  const offsets = new Map<string, number>(); // `${path}:${k}` → shift
  for (const list of byTrack.values()) {
    list.sort((a, b) => a.from - b.from);
    let bundle: Run[] = [];
    let reach = Number.NEGATIVE_INFINITY;
    const flush = () => {
      if (new Set(bundle.map((r) => r.path)).size > 1) {
        bundle.sort((a, b) => a.key - b.key || a.path - b.path);
        bundle.forEach((run, i) => {
          const shift = (i - (bundle.length - 1) / 2) * NUDGE_GAP;
          offsets.set(`${run.path}:${run.k}`, run.flip ? -shift : shift);
        });
      }
      bundle = [];
    };
    for (const run of list) {
      if (run.from > reach - EPS) {
        flush();
        reach = run.to;
      } else {
        reach = Math.max(reach, run.to);
      }
      bundle.push(run);
    }
    flush();
  }

  if (offsets.size === 0) {
    return paths.map((path) => [...path]);
  }
  return paths.map((path, p) => {
    const next = path.map((point) => ({ ...point }));
    for (let k = 1; k + 2 < path.length; k++) {
      const shift = offsets.get(`${p}:${k}`);
      if (!shift) continue;
      const a = next[k] as Point;
      const b = next[k + 1] as Point;
      if (a.x === b.x) {
        a.x += shift;
        b.x += shift;
      } else {
        a.y += shift;
        b.y += shift;
      }
    }
    return next;
  });
}
