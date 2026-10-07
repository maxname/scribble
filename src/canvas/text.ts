// Pure layout math for shape labels, in world px.
import type { Box, Point, ShapeNode } from "./geometry";
import type { TextAlign, VerticalAlign } from "./style";

export const TEXT_PADDING = 8;
export const LINE_HEIGHT = 1.25; // × font size

// The area a shape's label wraps in: the whole rectangle, the rectangle
// inscribed in an ellipse, the wide lower half of a triangle; minus padding.
export function textBox(node: ShapeNode): Box {
  let box: Box;
  switch (node.type) {
    case "rect":
      box = node;
      break;
    case "ellipse": {
      const k = Math.SQRT1_2;
      box = {
        x: node.x + (node.width * (1 - k)) / 2,
        y: node.y + (node.height * (1 - k)) / 2,
        width: node.width * k,
        height: node.height * k,
      };
      break;
    }
    case "triangle":
      box = {
        x: node.x + node.width / 4,
        y: node.y + node.height / 2,
        width: node.width / 2,
        height: node.height / 2,
      };
      break;
  }
  const pad = Math.min(TEXT_PADDING, box.width / 4, box.height / 4);
  return {
    x: box.x + pad,
    y: box.y + pad,
    width: Math.max(1, box.width - 2 * pad),
    height: Math.max(1, box.height - 2 * pad),
  };
}

// Top-left corner of a text block of the given size placed in `box`.
// A block taller than the box overflows evenly (middle) or downwards/upwards.
export function blockOrigin(
  box: Box,
  width: number,
  height: number,
  align: TextAlign,
  vertical: VerticalAlign,
): Point {
  const x =
    align === "left"
      ? box.x
      : align === "right"
        ? box.x + box.width - width
        : box.x + (box.width - width) / 2;
  const y =
    vertical === "top"
      ? box.y
      : vertical === "bottom"
        ? box.y + box.height - height
        : box.y + (box.height - height) / 2;
  return { x, y };
}

// Underline segments for wrapped lines (`lineWidths` from text metrics) of a
// block whose top-left is `origin` and whose width is the widest line.
export function underlineSegments(
  origin: Point,
  lineWidths: readonly number[],
  fontSize: number,
  align: TextAlign,
): [Point, Point][] {
  const blockWidth = Math.max(0, ...lineWidths);
  const lineHeight = fontSize * LINE_HEIGHT;
  return lineWidths
    .map((width, i): [Point, Point] | null => {
      if (width <= 0) {
        return null;
      }
      const offset =
        align === "left" ? 0 : align === "right" ? blockWidth - width : (blockWidth - width) / 2;
      // Baseline sits about 0.35em below the line's centre; the underline a bit lower.
      const y = origin.y + i * lineHeight + lineHeight / 2 + fontSize * 0.45;
      return [
        { x: origin.x + offset, y },
        { x: origin.x + offset + width, y },
      ];
    })
    .filter((segment): segment is [Point, Point] => segment !== null);
}

// Texture resolution for labels at a zoom level: stepped (powers of two) so
// text is re-rasterized only when the zoom changes noticeably.
export function textResolution(zoom: number, devicePixelRatio: number): number {
  const wanted = Math.max(1, zoom * devicePixelRatio);
  return Math.min(16, 2 ** Math.ceil(Math.log2(wanted)));
}

// Line labels: centred on the middle of the path (by length), wrapping at
// this width, on a patch of canvas colour so the line does not strike through.
export const LINE_LABEL_WIDTH = 200;
export const LINE_LABEL_PADDING = 3;

export function pathMidpoint(path: readonly Point[]): Point {
  const lengths = path.slice(1).map((b, i) => {
    const a = path[i] as Point;
    return Math.hypot(b.x - a.x, b.y - a.y);
  });
  let remaining = lengths.reduce((sum, l) => sum + l, 0) / 2;
  for (let i = 0; i < lengths.length; i++) {
    const l = lengths[i] as number;
    if (remaining <= l && l > 0) {
      const a = path[i] as Point;
      const b = path[i + 1] as Point;
      const t = remaining / l;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    remaining -= l;
  }
  return path[0] ?? { x: 0, y: 0 };
}

// The (zero-height) box a line's label centres in.
export function lineLabelBox(path: readonly Point[]): Box {
  const m = pathMidpoint(path);
  return { x: m.x - LINE_LABEL_WIDTH / 2, y: m.y, width: LINE_LABEL_WIDTH, height: 0 };
}
