// Smart guides (pure): while blocks are dragged, their edges and centres are
// drawn to the edges and centres of their neighbours (the other nodes in the
// same frame, and the frame itself) when they come close — closer than the
// grid would put them —, and to the spot that makes the gaps on both sides
// equal. What lined up is shown: a dashed line through both with the
// neighbour's name, and the equal gaps with their size (the design's 17.8).
// Blocks in a container also line up with the blocks of the containers beside
// it («= PROD», the mockup's 3.4) and with their own container's middle
// («центр колонки»).
import type { Box, Point } from "./geometry";

export interface GuideTarget {
  box: Box;
  name: string;
  // The frame or container holding the dragged blocks: its middle is called
  // «центр колонки» / «середина ряда», its name goes by the line's far end.
  holds?: boolean;
  // A block of a container beside the holder: lined up with, but not one of
  // the neighbours whose gaps are evened out.
  beside?: boolean;
}

// A node the guides may look at (editor.ts gathers those on screen).
export interface GuideCandidate {
  id: string;
  box: Box;
  name: string;
  container: boolean;
}

// A container's short name on a guide: its first part («PROD» of «PROD ·
// Продуктивный контур»).
export function shortName(name: string): string {
  return (name.split("\n")[0] ?? "").split(" · ")[0]?.trim() || name;
}

// What blocks moved inside `parent` line up with: their siblings, the parent
// itself (first, so its middle wins a tie), and when the parent is a
// container the blocks of the containers beside it, named by their container.
export function guideTargets(
  candidates: readonly GuideCandidate[],
  parentOf: (id: string) => string | null,
  moving: ReadonlySet<string>,
  parent: string | null,
): GuideTarget[] {
  const byId = new Map(candidates.map((node) => [node.id, node]));
  const holder = parent === null ? undefined : byId.get(parent);
  const beside = new Set(
    holder?.container
      ? candidates
          .filter(
            (node) =>
              node.container && node.id !== holder.id && parentOf(node.id) === parentOf(holder.id),
          )
          .map((node) => node.id)
      : [],
  );
  const targets: GuideTarget[] = holder
    ? [{ box: holder.box, name: holder.name, holds: true }]
    : [];
  for (const node of candidates) {
    if (moving.has(node.id) || node.id === parent) continue;
    const up = parentOf(node.id);
    if (up === parent) {
      targets.push({ box: node.box, name: node.name });
    } else if (up !== null && beside.has(up)) {
      targets.push({
        box: node.box,
        name: shortName(byId.get(up)?.name ?? node.name),
        beside: true,
      });
    }
  }
  return targets;
}

export interface GuideLine {
  // "x": a vertical line at x = `at`, from `from` to `to` in y; "y" the other way.
  axis: "x" | "y";
  at: number;
  from: number;
  to: number;
  // What its chip says: «= PROD», «центр колонки».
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

// How far apart two boxes are (0 when they meet).
function distance(a: Box, b: Box): number {
  const dx = Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width));
  const dy = Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height));
  return Math.hypot(dx, dy);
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
  for (const { box: t, beside } of targets) {
    if (beside || !sideBySide(box, t, axis)) continue;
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
    let best: { diff: number; target: GuideTarget; rank: number } | null = null;
    const at = moved(box, raw);
    const own = stops(at, axis);
    for (const target of targets) {
      // The holder's middle (the column's centre) wins whenever it is in
      // reach; otherwise the closest stop, ties to the nearest neighbour.
      const theirs = stops(target.box, axis);
      for (let j = 0; j < own.length; j += 1) {
        for (let i = 0; i < theirs.length; i += 1) {
          const diff = (theirs[i] as number) - (own[j] as number);
          if (Math.abs(diff) > reach) continue;
          const level = target.holds ? (i === 1 && j === 1 ? 0 : 2) : 1;
          const rank = level * 1000 + Math.abs(diff) * 10 + distance(at, target.box) / 1e6;
          if (!best || rank < best.rank) best = { diff, target, rank };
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
    // A stop of the placed box lying on one of the target's — the middle
    // first: a same-sized neighbour lines up on all three, and the design's
    // 3.4 draws the guide through the middles.
    const [first, middle, last] = stops(placed, axis) as [number, number, number];
    for (const a of [middle, first, last]) {
      const hit = stops(target.box, axis).findIndex((b) => Math.abs(b - a) < 0.5);
      if (hit < 0) continue;
      // The holder's middle on the blocks' middle: «центр колонки».
      const middle = target.holds && hit === 1 && Math.abs(a - (stops(placed, axis)[1] ?? a)) < 0.5;
      lines.push({
        axis,
        at: a,
        from: Math.min(placed[o], target.box[o]),
        to: Math.max(placed[o] + placed[SIZE[o]], target.box[o] + target.box[SIZE[o]]),
        label: middle ? (axis === "x" ? "центр колонки" : "середина ряда") : `= ${target.name}`,
        // The holder's chip goes past the dragged blocks, at its far end.
        near: target.holds ? "to" : target.box[o] < placed[o] ? "from" : "to",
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
    // Off the middle (two thirds across, as the design's 3.4 puts «29»), so
    // the chip leaves the line joining the neighbours through it visible.
    const across = placed[o] + (placed[SIZE[o]] * 2) / 3;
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
