// Pure layout math for shape labels, in world px.
import type { Box, Point, ShapeNode } from "./geometry";
import type { IconCorner, TextAlign, VerticalAlign } from "./style";

export const TEXT_PADDING = 8;
export const LINE_HEIGHT = 1.25; // × font size

// The area a shape's label wraps in: the whole rectangle, the rectangle
// inscribed in an ellipse, the wide lower half of a triangle; minus padding.
export function textBox(node: ShapeNode): Box {
  let box: Box;
  switch (node.type) {
    case "rect":
    case "frame":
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

// Gap between icons in a row, and between the row and the text.
export const ICON_GAP = 4;

// Where a shape's icons go: a row starting at `corner` of the text area and
// running inwards along that edge (bottom-right: right to left). Icons that do
// not fit the width are left out.
export function iconBoxes(node: ShapeNode, count: number, size: number, corner: IconCorner): Box[] {
  const area = textBox(node);
  const fits = Math.max(0, Math.floor((area.width + ICON_GAP) / (size + ICON_GAP)));
  const n = Math.min(count, size <= area.height ? fits : 0);
  const fromRight = corner.endsWith("right");
  const y = corner.startsWith("top") ? area.y : area.y + area.height - size;
  return Array.from({ length: n }, (_, i) => ({
    x: fromRight
      ? area.x + area.width - size - i * (size + ICON_GAP)
      : area.x + i * (size + ICON_GAP),
    y,
    width: size,
    height: size,
  }));
}

// The area a shape's label wraps in, leaving room for its icon row (on the
// edge the icons are on).
export function labelBox(
  node: ShapeNode,
  iconCount: number,
  size: number,
  corner: IconCorner,
): Box {
  const area = textBox(node);
  if (iconBoxes(node, iconCount, size, corner).length === 0) {
    return area;
  }
  const room = Math.min(area.height - 1, size + ICON_GAP);
  return {
    x: area.x,
    y: corner.startsWith("top") ? area.y + room : area.y,
    width: area.width,
    height: area.height - room,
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

// The point `t` (0..1) of the way along a path by length, with the unit
// normal of the segment it lies on (the segment direction turned 90°).
export function pointAlongPath(path: readonly Point[], t: number): { point: Point; normal: Point } {
  const lengths = path.slice(1).map((b, i) => {
    const a = path[i] as Point;
    return Math.hypot(b.x - a.x, b.y - a.y);
  });
  const total = lengths.reduce((sum, l) => sum + l, 0);
  let remaining = Math.max(0, Math.min(1, t)) * total;
  for (let i = 0; i < lengths.length; i++) {
    const l = lengths[i] as number;
    if ((remaining <= l || i === lengths.length - 1) && l > 0) {
      const a = path[i] as Point;
      const b = path[i + 1] as Point;
      const u = Math.min(1, remaining / l);
      return {
        point: { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u },
        normal: { x: -(b.y - a.y) / l, y: (b.x - a.x) / l },
      };
    }
    remaining -= l;
  }
  return { point: path[0] ?? { x: 0, y: 0 }, normal: { x: 0, y: -1 } };
}

export function pathLength(path: readonly Point[]): number {
  return path.slice(1).reduce((sum, b, i) => {
    const a = path[i] as Point;
    return sum + Math.hypot(b.x - a.x, b.y - a.y);
  }, 0);
}

export function pathMidpoint(path: readonly Point[]): Point {
  return pointAlongPath(path, 0.5).point;
}

// Where `p` projects onto a path: `t` (0..1 by length) and the signed
// distance along that segment's normal.
export function projectOnPath(path: readonly Point[], p: Point): { t: number; offset: number } {
  let best = { t: 0.5, offset: 0, distance: Number.POSITIVE_INFINITY };
  const total = path.slice(1).reduce((sum, b, i) => {
    const a = path[i] as Point;
    return sum + Math.hypot(b.x - a.x, b.y - a.y);
  }, 0);
  let walked = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy);
    if (l > 0) {
      const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (l * l)));
      const q = { x: a.x + dx * u, y: a.y + dy * u };
      const distance = Math.hypot(p.x - q.x, p.y - q.y);
      if (distance < best.distance) {
        const offset = ((p.x - q.x) * -dy + (p.y - q.y) * dx) / l;
        best = { t: total > 0 ? (walked + l * u) / total : 0.5, offset, distance };
      }
    }
    walked += l;
  }
  return { t: best.t, offset: best.offset };
}

// The (zero-height) box a line's label centres in.
// `t`/`offset`: where along the line (0..1) and how far beside it the label
// was dragged; by default centred on the middle of the line.
export function lineLabelBox(path: readonly Point[], t = 0.5, offset = 0): Box {
  const { point, normal } = pointAlongPath(path, t);
  const m = { x: point.x + normal.x * offset, y: point.y + normal.y * offset };
  return { x: m.x - LINE_LABEL_WIDTH / 2, y: m.y, width: LINE_LABEL_WIDTH, height: 0 };
}
