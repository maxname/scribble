// Smart guides (pure): while blocks are dragged, their edges and centres are
// drawn to the edges and centres of their neighbours (the other nodes in the
// same frame, and the frame itself) when they come close — closer than the
// grid would put them —, and to the spot that makes the gaps on both sides
// equal. What lined up is shown: a dashed line through both with the
// neighbour's name, and the equal gaps with their size (the design's 17.8).
import type { Box, Point } from "./geometry";

export interface GuideTarget {
  box: Box;
  name: string;
}

export interface GuideLine {
  // "x": a vertical line at x = `at`, from `from` to `to` in y; "y" the other way.
  axis: "x" | "y";
  at: number;
  from: number;
  to: number;
  label: string;
  // Which end lies by the neighbour (its name goes there).
  near: "from" | "to";
}

export interface GuideGap {
  // The gap's middle (world) and its size; "x": a gap between boxes side by side.
  axis: "x" | "y";
  at: Point;
  size: number;
}

export interface GuideSnap {
  delta: Point;
  lines: GuideLine[];
  gaps: GuideGap[];
}

type Axis = "x" | "y";
const SIZE = { x: "width", y: "height" } as const;
const other = (axis: Axis): Axis => (axis === "x" ? "y" : "x");

// Left, centre, right (or top, middle, bottom) of a box along an axis.
function stops(box: Box, axis: Axis): number[] {
  const start = box[axis];
  const size = box[SIZE[axis]];
  return [start, start + size / 2, start + size];
}

const moved = (box: Box, delta: Point): Box => ({ ...box, x: box.x + delta.x, y: box.y + delta.y });

// Whether two boxes overlap across `axis` (they sit in one row for "x").
function sideBySide(a: Box, b: Box, axis: Axis): boolean {
  const o = other(axis);
  return a[o] < b[o] + b[SIZE[o]] && b[o] < a[o] + a[SIZE[o]];
}

// The nearest boxes before and after `box` along `axis`, in its row/column.
function neighbours(box: Box, targets: readonly GuideTarget[], axis: Axis) {
  let before: Box | null = null;
  let after: Box | null = null;
  const end = box[axis] + box[SIZE[axis]];
  for (const { box: t } of targets) {
    if (!sideBySide(box, t, axis)) continue;
    const tEnd = t[axis] + t[SIZE[axis]];
    if (tEnd <= box[axis] && (!before || tEnd > before[axis] + before[SIZE[axis]])) before = t;
    if (t[axis] >= end && (!after || t[axis] < after[axis])) after = t;
  }
  return { before, after };
}

// Where the dragged `box` goes: `raw` is the pointer's movement, `grid` the
// same snapped to the grid; `reach` is how close (world) counts as close.
export function snapToGuides(
  box: Box,
  targets: readonly GuideTarget[],
  raw: Point,
  grid: Point,
  reach: number,
): GuideSnap {
  const delta = { ...grid };
  const matched: Partial<Record<Axis, GuideTarget>> = {};
  for (const axis of ["x", "y"] as const) {
    let best: { diff: number; target: GuideTarget } | null = null;
    const own = stops(moved(box, raw), axis);
    for (const target of targets) {
      for (const a of own) {
        for (const b of stops(target.box, axis)) {
          const diff = b - a;
          if (Math.abs(diff) <= reach && (!best || Math.abs(diff) < Math.abs(best.diff))) {
            best = { diff, target };
          }
        }
      }
    }
    if (best) {
      delta[axis] = raw[axis] + best.diff;
      matched[axis] = best.target;
    } else {
      // Equal gaps on both sides, when that spot is near.
      const at = moved(box, raw);
      const { before, after } = neighbours(at, targets, axis);
      if (before && after) {
        const room = after[axis] - (before[axis] + before[SIZE[axis]]);
        const start = before[axis] + before[SIZE[axis]] + (room - box[SIZE[axis]]) / 2;
        if (Math.abs(start - at[axis]) <= reach) delta[axis] = start - box[axis];
      }
    }
  }
  const placed = moved(box, delta);
  const lines: GuideLine[] = [];
  for (const axis of ["x", "y"] as const) {
    const target = matched[axis];
    if (!target) continue;
    const o = other(axis);
    // Every stop of the placed box lying on one of the target's.
    for (const a of stops(placed, axis)) {
      if (!stops(target.box, axis).some((b) => Math.abs(b - a) < 0.5)) continue;
      lines.push({
        axis,
        at: a,
        from: Math.min(placed[o], target.box[o]),
        to: Math.max(placed[o] + placed[SIZE[o]], target.box[o] + target.box[SIZE[o]]),
        label: target.name,
        near: target.box[o] < placed[o] ? "from" : "to",
      });
      break;
    }
  }
  const gaps: GuideGap[] = [];
  for (const axis of ["x", "y"] as const) {
    const { before, after } = neighbours(placed, targets, axis);
    if (!before || !after) continue;
    const left = placed[axis] - (before[axis] + before[SIZE[axis]]);
    const right = after[axis] - (placed[axis] + placed[SIZE[axis]]);
    if (left <= 0 || Math.abs(left - right) >= 0.5) continue;
    const o = other(axis);
    const across = placed[o] + placed[SIZE[o]] / 2;
    const gapAt = (start: number, size: number): Point =>
      axis === "x" ? { x: start + size / 2, y: across } : { x: across, y: start + size / 2 };
    gaps.push({ axis, at: gapAt(placed[axis] - left, left), size: Math.round(left) });
    gaps.push({
      axis,
      at: gapAt(placed[axis] + placed[SIZE[axis]], right),
      size: Math.round(right),
    });
  }
  return { delta, lines, gaps };
}
