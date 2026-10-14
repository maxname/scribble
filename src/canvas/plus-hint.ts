// Where the hint of a hovered «+» goes (screen px): beside that «+», out
// from the block — right of a right one, above a top one… —, centred on it
// across, kept inside the canvas.
import type { Point, Side } from "./geometry";

// Room between the «+» disc's edge and the hint.
const GAP = 8;
// Kept this far in from the canvas' edges.
const MARGIN = 8;

export function plusHintAt(
  plus: Point,
  side: Side,
  radius: number,
  hint: { width: number; height: number },
  view: { width: number; height: number },
): Point {
  const off = radius + GAP;
  const at =
    side === "right"
      ? { x: plus.x + off, y: plus.y - hint.height / 2 }
      : side === "left"
        ? { x: plus.x - off - hint.width, y: plus.y - hint.height / 2 }
        : side === "top"
          ? { x: plus.x - hint.width / 2, y: plus.y - off - hint.height }
          : { x: plus.x - hint.width / 2, y: plus.y + off };
  const clamp = (value: number, max: number) => Math.max(MARGIN, Math.min(value, max - MARGIN));
  return {
    x: Math.round(clamp(at.x, view.width - hint.width)),
    y: Math.round(clamp(at.y, view.height - hint.height)),
  };
}
