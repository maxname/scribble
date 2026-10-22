// Pure layout math for shape labels, in world px.

import { calloutTextBox, parseCallout } from "./callout";
import type { Box, Point, ShapeNode } from "./geometry";
import { labelBelow, shapeTextArea } from "./shapes";
import { parseNote, stickerTextBox } from "./sticker";
import type { IconCorner, IconFlow, TextAlign, VerticalAlign } from "./style";

export const TEXT_PADDING = 8;
export const LINE_HEIGHT = 1.25; // × font size

// The area a shape's label wraps in: the whole rectangle, the rectangle
// inscribed in an ellipse, the wide lower half of a triangle; minus padding.
export function textBox(node: ShapeNode): Box {
  let box: Box;
  switch (node.type) {
    case "sticker":
      // Its own padding, the «Агент» label and the footer (sticker.ts).
      return stickerTextBox(node, node.note ?? parseNote(null));
    case "callout":
      return calloutTextBox(node, node.callout ?? parseCallout(null));
    case "text":
      // Words alone, from the box's corner (text-element.ts).
      return node;
    case "steps":
    case "sequence":
    case "mindmap":
    case "datamodel":
      // Drawn from their rows and fields, no label of their own.
      return node;
    case "rect":
    case "frame":
    case "container":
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
    case "shape":
      box = shapeTextArea(node.kind ?? "process", node);
      break;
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
// The smallest an icon is drawn in a block too low for its size (world px).
export const ICON_SHOWN_MIN = 10;

// A position's column and row in the 3×3 grid (0 = left/top, 2 = right/bottom).
export function iconCell(position: IconCorner): [column: number, row: number] {
  const column = position.endsWith("left") ? 0 : position.endsWith("right") ? 2 : 1;
  const row = position.startsWith("top") ? 0 : position.startsWith("bottom") ? 2 : 1;
  return [column, row];
}

// Where a shape's icons go, in its text area: from `position`, a row (or,
// with flow "column", a stack) running inwards from a corner or edge, or
// centred on the middle of a side / the centre. Icons taller (or wider) than
// the area across the run are drawn as large as it allows; icons that do
// not fit along it are left out.
export function iconBoxes(
  node: ShapeNode,
  count: number,
  size: number,
  position: IconCorner,
  flow: IconFlow = "row",
): Box[] {
  // A label under the block leaves the icons in the block itself.
  const area = labelsBelow(node) ? padded(node) : textBox(node);
  const [column, row] = iconCell(position);
  const along = flow === "row" ? area.width : area.height;
  const across = flow === "row" ? area.height : area.width;
  // A block too low (or narrow) for the icons draws them smaller, down to
  // ICON_SHOWN_MIN, rather than leaving them out without a word.
  size = size <= across ? size : across >= ICON_SHOWN_MIN ? Math.floor(across) : 0;
  const step = size + ICON_GAP;
  const fits = size > 0 ? Math.max(0, Math.floor((along + ICON_GAP) / step)) : 0;
  const n = Math.min(count, fits);
  const span = n * step - ICON_GAP;
  // Start of the run along its axis, and the place across it.
  const place = (cell: number, start: number, length: number, extent: number) =>
    cell === 0 ? start : cell === 2 ? start + length - extent : start + (length - extent) / 2;
  return Array.from({ length: n }, (_, i) => {
    if (flow === "row") {
      const x =
        column === 2
          ? area.x + area.width - size - i * step
          : place(column, area.x, area.width, span) + i * step;
      return { x, y: place(row, area.y, area.height, size), width: size, height: size };
    }
    const y =
      row === 2
        ? area.y + area.height - size - i * step
        : place(row, area.y, area.height, span) + i * step;
    return { x: place(column, area.x, area.width, size), y, width: size, height: size };
  });
}

// The area a shape's label wraps in, leaving room for the icons on the edge
// they are on: a row on the top/bottom edge or a column on the left/right
// one takes a strip; a row from the middle of the left/right side (or a
// column from the middle of the top/bottom) takes its length, so the label
// sits beside it. Icons in the centre leave the label where it is — for
// blocks that are just a logo.
// Whether the label goes under the block (people, devices, drawn-in shapes);
// it then hangs from the block's bottom (always aligned to the top).
export function labelsBelow(node: ShapeNode): boolean {
  return node.type === "shape" && labelBelow(node.kind ?? "process");
}

export function labelVerticalAlign(node: ShapeNode, align: VerticalAlign): VerticalAlign {
  return labelsBelow(node) ? "top" : align;
}

function padded(box: Box): Box {
  const pad = Math.min(TEXT_PADDING, box.width / 4, box.height / 4);
  return {
    x: box.x + pad,
    y: box.y + pad,
    width: box.width - 2 * pad,
    height: box.height - 2 * pad,
  };
}

export function labelBox(
  node: ShapeNode,
  iconCount: number,
  size: number,
  position: IconCorner,
  flow: IconFlow = "row",
): Box {
  const area = textBox(node);
  const icons = labelsBelow(node) ? [] : iconBoxes(node, iconCount, size, position, flow);
  if (icons.length === 0) {
    return area;
  }
  const [column, row] = iconCell(position);
  const run = icons.length * (size + ICON_GAP);
  if (flow === "row" && row === 1 && column !== 1) {
    const room = Math.min(area.width - 1, run);
    return {
      x: column === 0 ? area.x + room : area.x,
      y: area.y,
      width: area.width - room,
      height: area.height,
    };
  }
  if (flow === "column" && column === 1 && row !== 1) {
    const room = Math.min(area.height - 1, run);
    return {
      x: area.x,
      y: row === 0 ? area.y + room : area.y,
      width: area.width,
      height: area.height - room,
    };
  }
  if (flow === "row" && row !== 1) {
    const room = Math.min(area.height - 1, size + ICON_GAP);
    return {
      x: area.x,
      y: row === 0 ? area.y + room : area.y,
      width: area.width,
      height: area.height - room,
    };
  }
  if (flow === "column" && column !== 1) {
    const room = Math.min(area.width - 1, size + ICON_GAP);
    return {
      x: column === 0 ? area.x + room : area.x,
      y: area.y,
      width: area.width - room,
      height: area.height,
    };
  }
  return area;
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
  spacing = LINE_HEIGHT,
): [Point, Point][] {
  const blockWidth = Math.max(0, ...lineWidths);
  const lineHeight = fontSize * spacing;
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

// `text` cut to fit `maxWidth` with an ellipsis ("Платёжный шл…"), as measured
// by `measure`; "" when not even the first letter and the ellipsis fit.
export function ellipsize(text: string, maxWidth: number, measure: (s: string) => number): string {
  if (measure(text) <= maxWidth) {
    return text;
  }
  const chars = [...text];
  let lo = 0;
  let hi = chars.length - 1;
  // The longest prefix that fits with the ellipsis.
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(`${chars.slice(0, mid).join("").trimEnd()}…`) <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo === 0 ? "" : `${chars.slice(0, lo).join("").trimEnd()}…`;
}
