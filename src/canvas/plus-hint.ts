// Where the hint of a hovered «+» goes (screen px): off the «+» diagonally,
// out from the block — a right «+» gets it above and to its right, a left one
// above and to its left, a top one above and to the right, a bottom one below
// and to the right (the design's 3.3: the hint's corner touches the disc's
// bounding box, so it covers neither the «+» nor the hovered block) —, kept
// inside the canvas.
import type { Point, Side } from "./geometry";

// Kept this far in from the canvas' edges.
const MARGIN = 8;

export function plusHintAt(
  plus: Point,
  side: Side,
  radius: number,
  hint: { width: number; height: number },
  view: { width: number; height: number },
): Point {
  const right = plus.x + radius;
  const left = plus.x - radius - hint.width;
  const above = plus.y - radius - hint.height;
  const below = plus.y + radius;
  const at =
    side === "left"
      ? { x: left, y: above }
      : side === "bottom"
        ? { x: right, y: below }
        : { x: right, y: above };
  const clamp = (value: number, max: number) => Math.max(MARGIN, Math.min(value, max - MARGIN));
  return {
    x: Math.round(clamp(at.x, view.width - hint.width)),
    y: Math.round(clamp(at.y, view.height - hint.height)),
  };
}
