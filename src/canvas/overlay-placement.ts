import type { Point } from "./geometry";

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
