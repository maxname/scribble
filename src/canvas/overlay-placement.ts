import type { Box, Point } from "./geometry";

// DOM overlays keep their screen size while the selection can be panned
// beyond the canvas. Keep their actions inside the available screen area.
export function constrainOverlay(
  at: Point,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  padding = 8,
): Point {
  return {
    x: Math.max(padding, Math.min(at.x, viewport.width - size.width - padding)),
    y: Math.max(padding, Math.min(at.y, viewport.height - size.height - padding)),
  };
}

// Between a mini bar and what it stands over (screen px): the selection's
// top edge, or a frame's name.
export const BAR_GAP = 10;
export const FRAME_BAR_GAP = 6;

// Where a mini bar's top-left goes (before `constrainOverlay`): over the
// selection's top-left `box`, or — a frame's bar — over its name, whose top
// is `labelTop` (null: no name shows, so over the frame itself), so the bar
// never covers the name or the sheet caption on its line.
export function barAbove(box: Box, barHeight: number, labelTop: number | null = null): Point {
  return labelTop === null
    ? { x: box.x, y: box.y - barHeight - BAR_GAP }
    : { x: box.x, y: Math.min(labelTop, box.y) - barHeight - FRAME_BAR_GAP };
}
