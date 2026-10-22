// Dragging a label along what it is drawn on (pure): a line's label on its
// path, a bundled link's on its own part, a bundle's words on its shared
// runs (bundle.ts).
import type { BundleLabelAt } from "./bundle";
import { labelCentre, nearestStretch } from "./bundle";
import type { Point } from "./geometry";
import { pathLength, projectOnPath } from "./text";

// How near (screen px) the label snaps back onto the line; its home place
// along it attracts it from 2px further.
export const LABEL_SNAP = 6;

// Where a label dragged to `world` goes on `path`: its centre to the grid
// point under the pointer (`grid`: `world` snapped) projected onto the path,
// unless `free` (⌥/Alt); `home` (the place it has when not dragged, as a
// fraction of the path; null: none on this path) attracts it along the path
// within LABEL_SNAP + 2 screen px, and it snaps back onto the line within
// LABEL_SNAP. `atHome`: it is back at its home place, on the line.
export function dragLabel(
  path: readonly Point[],
  world: Point,
  grid: Point,
  zoom: number,
  free: boolean,
  home: number | null = 0.5,
): { t: number; offset: number; atHome: boolean } {
  const loose = projectOnPath(path, world);
  const snapped = free ? loose : projectOnPath(path, grid);
  const towardsHome =
    home !== null && !free && Math.abs(loose.t - home) * pathLength(path) * zoom < LABEL_SNAP + 2;
  const t = towardsHome ? home : snapped.t;
  const offset = Math.abs(loose.offset) * zoom < LABEL_SNAP ? 0 : snapped.offset;
  return { t, offset, atHome: towardsHome && offset === 0 };
}

// What a bundle's words dragged to `world` store (BundleSettings.labelAt):
// the place on the shared stretch nearest the pointer (so a drag reaching
// another stretch moves them there; clamped to it), relative to the block's
// centre, with the offset beside it — snapped as `dragLabel` —; undefined
// back at the automatic place (the middle of `label.auto`).
export function dragBundleLabel(
  label: {
    auto: readonly [Point, Point];
    stretches: readonly [Point, Point][];
    centre: Point;
  },
  world: Point,
  grid: Point,
  zoom: number,
  free: boolean,
): BundleLabelAt | undefined {
  const stretches = label.stretches.length > 0 ? label.stretches : [label.auto as [Point, Point]];
  const { stretch } = nearestStretch(stretches, world);
  const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;
  const isAuto = same(stretch[0], label.auto[0]) && same(stretch[1], label.auto[1]);
  const placed = dragLabel(stretch, world, grid, zoom, free, isAuto ? 0.5 : null);
  if (placed.atHome) return undefined;
  const on = labelCentre(stretch, placed.t, 0);
  return { x: on.x - label.centre.x, y: on.y - label.centre.y, offset: placed.offset };
}
