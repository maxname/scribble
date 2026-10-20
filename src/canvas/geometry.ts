// Pure canvas geometry in world coordinates. Everything a user creates or
// edits lands on the 16px grid.
import type { BlockBadges, Replicas } from "./block-meta";
import type { BlockPort } from "./block-ports";
import type { BundleSettings } from "./bundle";
import type { CalloutSettings } from "./callout";
import { curveOf } from "./curve";
import type { TableSettings } from "./er";
import type { Orientation, SheetFormat } from "./frames";
import type { IconLook } from "./icon-look";
import { LANE_HEADER, LANE_HEADER_VERTICAL, type LanesSettings } from "./lanes";
import type { LegendSettings } from "./legend";
import type { MindmapSettings } from "./mindmap";
import type { SequenceSettings } from "./sequence";
import type { ShapeKind } from "./shapes";
import type { LineSheetLink, SheetLink } from "./sheet-links";
import type { FrameStamp } from "./stamp";
import type { StepsSettings } from "./steps";
import type { StickerNote } from "./sticker";
import type { ZoneSettings } from "./zone";

export const GRID = 16;
// Size of a shape created by a click (no drag).
export const DEFAULT_SIZE = GRID * 6;

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

// A frame is a rectangle that holds other nodes (see frames.ts).
// "shape": a block drawn with an outline from the shape library (`kind`).
export type ShapeType =
  | "rect"
  | "ellipse"
  | "triangle"
  | "shape"
  | "frame"
  | "sticker"
  | "steps"
  | "callout"
  | "zone"
  | "lanes"
  | "table"
  | "sequence"
  | "mindmap";

// A group a node is in (groups.ts): its id and name.
export interface GroupRef {
  id: string;
  name: string;
}

export interface ShapeNode extends Box {
  id: string;
  type: ShapeType;
  // The groups this node is in, outermost first (groups.ts).
  groups?: GroupRef[];
  // Images from the project library shown inside (asset ids, in order from
  // the icon corner).
  icons?: string[];
  // How those icons look, by asset id (icon-look.ts; absent: plain).
  iconLooks?: Record<string, IconLook>;
  // The frame this node is in (absent: on the page itself). Lines have no
  // stored parent: they belong to the frame holding both their ends.
  parent?: string | null;
  // Frames: whether content is cut off at the frame's edge (default true).
  clip?: boolean;
  // Frames: the sheet's format (absent: «Свой размер») and orientation, its
  // print margins (mm, absent: none) and whether its bounds are shown while
  // editing (frames.ts).
  format?: SheetFormat;
  orientation?: Orientation;
  printMargins?: number;
  sheetBounds?: true;
  // Frames: the sheet's stamp and legend, drawn in its corners (stamp.ts,
  // legend.ts).
  stamp?: FrameStamp;
  legend?: LegendSettings;
  // Library shapes (type "shape"): which outline (shapes.ts).
  kind?: ShapeKind;
  // Stickers (type "sticker"): colour, size, author… (sticker.ts).
  note?: StickerNote;
  // Step lists (type "steps"): each step's words (steps.ts).
  steps?: StepsSettings;
  // Callouts (type "callout"): kind, block, footnote… (callout.ts).
  callout?: CalloutSettings;
  // Security zones (type "zone"): kind, locks (zone.ts); `text` is the name.
  zone?: ZoneSettings;
  // Swimlanes (type "lanes"): the lanes and their sizes (lanes.ts).
  lanes?: LanesSettings;
  // Tables of a data model (type "table"): name, schema, columns (er.ts).
  table?: TableSettings;
  // Sequence diagrams (type "sequence"): participants and the scenario
  // (sequence.ts); laid out from their order.
  sequence?: SequenceSettings;
  // Mind maps (type "mindmap"): the tree of ideas (mindmap.ts), laid out
  // by its structure.
  mindmap?: MindmapSettings;
  // Sequence diagrams and mind maps: how big their layout is drawn (absent:
  // 1; diagram.ts). The box is the scaled one.
  scale?: number;
  // Blocks: their step number («3a»), drawn at their corner (steps.ts).
  step?: string;
  // Blocks: another sheet of the project they point at (sheet-links.ts).
  link?: SheetLink;
  // Blocks: the block they stand for — its name, form and icons (refs.ts).
  ref?: string;
  // Blocks: their links laid along a shared route (bundle.ts).
  bundle?: BundleSettings;
  // Blocks: ports on their edges (block-ports.ts).
  ports?: BlockPort[];
  // Blocks: replicas drawn as a stack, badges on the top edge (block-meta.ts).
  replicas?: Replicas;
  badges?: BlockBadges;
}

export interface LineNode {
  id: string;
  type: "line";
  // The groups this line is in, outermost first (groups.ts).
  groups?: GroupRef[];
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  // Its step number («3a»), drawn on it (steps.ts).
  step?: string;
  // A jump to another sheet at one of its ends (sheet-links.ts).
  link?: LineSheetLink;
  // Bend points between the ends, in order (none for a straight line).
  points?: Point[];
  // Ends attached to shapes (null/absent: free end at x1,y1 / x2,y2). When the
  // shape exists, the end's position is derived from it (see connectors.ts);
  // the stored coordinates are the fallback.
  startBinding?: Binding | null;
  endBinding?: Binding | null;
  // Label position: fraction of the way along the line and distance beside
  // it (along the segment's normal); default the middle, on the line.
  labelT?: number;
  labelOffset?: number;
  // Orthogonal lines: where the middle runs go, once dragged — per axis (x:
  // a vertical run, y: a horizontal one), as a fraction of the frame spanned
  // by the two connected shapes (connectors.ts `channelFrame`), so it keeps
  // its place relative to them when they move. Absent: automatic.
  channels?: Channels | null;
}

export interface Channels {
  x?: number;
  y?: number;
}

export type Side = "top" | "right" | "bottom" | "left";
export const SIDES: readonly Side[] = ["top", "right", "bottom", "left"];

// A line end attached to a shape: at the middle of one side, or floating
// (side null: where the line towards the other end crosses the outline).
export interface Binding {
  nodeId: string;
  side: Side | null;
  // Position among the line ends on the same side, once set by hand (lower
  // first); without it ends are ordered automatically (see connectors.ts).
  order?: number;
  // A port of the block (block-ports.ts): the end sits on it.
  port?: string;
}

// All vertices of a line: start, bends, end — a resolved curved line's
// sampled curve (curve.ts).
export function linePath(line: LineNode): Point[] {
  const curve = curveOf(line);
  if (curve) {
    return curve.path.slice();
  }
  return [{ x: line.x1, y: line.y1 }, ...(line.points ?? []), { x: line.x2, y: line.y2 }];
}

export type CanvasNode = ShapeNode | LineNode;

export type BoxHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export type LineHandle = "start" | "end";
export type Handle = BoxHandle | LineHandle;

export const BOX_HANDLES: readonly BoxHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

export function snap(value: number, grid = GRID): number {
  // `+ 0` turns -0 into 0 so results compare cleanly.
  return Math.round(value / grid) * grid + 0;
}

// `grid`: the step (GRID; 1 with snapping off — whole px).
export function snapPoint(point: Point, grid = GRID): Point {
  return { x: snap(point.x, grid), y: snap(point.y, grid) };
}

// Positive width/height regardless of drag direction.
export function normalizeBox(x1: number, y1: number, x2: number, y2: number): Box {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}

// Box spanned by a drag. `square` (Shift) makes both sides equal, growing
// toward the pointer. A click without drag gets a default-size box.
export function boxFromDrag(from: Point, to: Point, { square = false, grid = GRID } = {}): Box {
  const a = snapPoint(from, grid);
  const b = snapPoint(to, grid);
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  if (dx === 0 && dy === 0) {
    return { x: a.x, y: a.y, width: DEFAULT_SIZE, height: DEFAULT_SIZE };
  }
  if (square) {
    const size = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx < 0 ? -1 : 1) * size;
    dy = (dy < 0 ? -1 : 1) * size;
  }
  const box = normalizeBox(a.x, a.y, a.x + dx, a.y + dy);
  // A drag along one axis still needs some size on the other.
  return { ...box, width: box.width || GRID, height: box.height || GRID };
}

// Keeps `to` at a 0/45/90° angle from `from` (Shift while drawing lines).
export function constrainAngle(from: Point, to: Point): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) > 2 * Math.abs(dy)) {
    return { x: to.x, y: from.y };
  }
  if (Math.abs(dy) > 2 * Math.abs(dx)) {
    return { x: from.x, y: to.y };
  }
  const size = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: from.x + Math.sign(dx || 1) * size, y: from.y + Math.sign(dy || 1) * size };
}

export function lineFromDrag(from: Point, to: Point, { constrain = false, grid = GRID } = {}) {
  const a = snapPoint(from, grid);
  let b = snapPoint(to, grid);
  if (constrain) {
    b = snapPoint(constrainAngle(a, b), grid);
  }
  if (a.x === b.x && a.y === b.y) {
    b = { x: a.x + DEFAULT_SIZE, y: a.y };
  }
  return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
}

// Isosceles triangle inscribed in the box: apex at the top centre.
export function trianglePoints(box: Box): [Point, Point, Point] {
  return [
    { x: box.x + box.width / 2, y: box.y },
    { x: box.x + box.width, y: box.y + box.height },
    { x: box.x, y: box.y + box.height },
  ];
}

export function nodeBounds(node: CanvasNode): Box {
  if (node.type !== "line") {
    return { x: node.x, y: node.y, width: node.width, height: node.height };
  }
  const path = linePath(node);
  const xs = path.map((p) => p.x);
  const ys = path.map((p) => p.y);
  return normalizeBox(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
}

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t =
    lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function insideTriangle(p: Point, [a, b, c]: [Point, Point, Point]): boolean {
  const sign = (p1: Point, p2: Point, p3: Point) =>
    (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
  const d1 = sign(p, a, b);
  const d2 = sign(p, b, c);
  const d3 = sign(p, c, a);
  const hasNegative = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPositive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNegative && hasPositive);
}

// Closed shapes are picked anywhere inside (they have no fill yet, so their
// outline alone would be a tiny target); lines within `tolerance` of the segment.
export function hitTest(node: CanvasNode, p: Point, tolerance: number): boolean {
  switch (node.type) {
    case "line": {
      const path = linePath(node);
      return path.slice(1).some((b, i) => distanceToSegment(p, path[i] as Point, b) <= tolerance);
    }
    case "rect":
    case "shape":
    case "frame":
    case "sticker":
    case "steps":
    case "callout":
    case "table":
    case "sequence":
    case "mindmap":
      return (
        p.x >= node.x - tolerance &&
        p.x <= node.x + node.width + tolerance &&
        p.y >= node.y - tolerance &&
        p.y <= node.y + node.height + tolerance
      );
    case "lanes": {
      // Lanes are picked by their headers or their outer edge: inside, a
      // press reaches the blocks or starts a marquee.
      const band = tolerance + 4;
      const near =
        p.x >= node.x - band &&
        p.x <= node.x + node.width + band &&
        p.y >= node.y - band &&
        p.y <= node.y + node.height + band;
      if (!near) return false;
      const header = node.lanes?.vertical
        ? p.y <= node.y + LANE_HEADER_VERTICAL
        : p.x <= node.x + LANE_HEADER;
      const deep =
        p.x > node.x + band &&
        p.x < node.x + node.width - band &&
        p.y > node.y + band &&
        p.y < node.y + node.height - band;
      return header || !deep;
    }
    case "zone": {
      // A zone is picked by its boundary or its tag: inside, a press
      // reaches the blocks or starts a marquee.
      const band = tolerance + 6;
      const inside =
        p.x >= node.x - band &&
        p.x <= node.x + node.width + band &&
        p.y >= node.y - band &&
        p.y <= node.y + node.height + band;
      const deep =
        p.x > node.x + band &&
        p.x < node.x + node.width - band &&
        p.y > node.y + band &&
        p.y < node.y + node.height - band;
      const tag =
        p.y >= node.y - 11 && p.y <= node.y + 9 && p.x >= node.x + 12 && p.x <= node.x + 172;
      return (inside && !deep) || tag;
    }
    case "ellipse": {
      const rx = node.width / 2 + tolerance;
      const ry = node.height / 2 + tolerance;
      const nx = (p.x - (node.x + node.width / 2)) / rx;
      const ny = (p.y - (node.y + node.height / 2)) / ry;
      return nx * nx + ny * ny <= 1;
    }
    case "triangle": {
      const points = trianglePoints(node);
      return (
        insideTriangle(p, points) ||
        points.some((a, i) => distanceToSegment(p, a, points[(i + 1) % 3] as Point) <= tolerance)
      );
    }
  }
}

// `nodes` are in z-order (last drawn on top).
export function topmostAt<T extends CanvasNode>(
  nodes: readonly T[],
  p: Point,
  tolerance: number,
): T | undefined {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i] as T;
    if (hitTest(node, p, tolerance)) {
      return node;
    }
  }
  return undefined;
}

// Moves by the drag delta, keeping the node on the grid.
export function moveNode<T extends CanvasNode>(original: T, dx: number, dy: number): T {
  if (original.type === "line") {
    const x = snap(original.x1 + dx) - original.x1;
    const y = snap(original.y1 + dy) - original.y1;
    return {
      ...original,
      x1: original.x1 + x,
      y1: original.y1 + y,
      x2: original.x2 + x,
      y2: original.y2 + y,
      ...(original.points && {
        points: original.points.map((p) => ({ x: p.x + x, y: p.y + y })),
      }),
    };
  }
  return { ...original, x: snap(original.x + dx), y: snap(original.y + dy) };
}

export function boxHandlePoint(box: Box, handle: BoxHandle): Point {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  const points: Record<BoxHandle, Point> = {
    nw: { x: box.x, y: box.y },
    n: { x: cx, y: box.y },
    ne: { x: right, y: box.y },
    e: { x: right, y: cy },
    se: { x: right, y: bottom },
    s: { x: cx, y: bottom },
    sw: { x: box.x, y: bottom },
    w: { x: box.x, y: cy },
  };
  return points[handle];
}

// Drags one handle of a box to `pointer`; the opposite side stays put. Crossing
// over flips the box. `square` (Shift) keeps sides equal for corner handles.
export function resizeBox(
  box: Box,
  handle: BoxHandle,
  pointer: Point,
  { square = false, grid = GRID } = {},
): Box {
  const p = snapPoint(pointer, grid);
  let left = box.x;
  let top = box.y;
  let right = box.x + box.width;
  let bottom = box.y + box.height;
  if (handle.includes("w")) left = p.x;
  if (handle.includes("e")) right = p.x;
  if (handle.includes("n")) top = p.y;
  if (handle.includes("s")) bottom = p.y;

  if (square && handle.length === 2) {
    // Anchor = the corner opposite the dragged one.
    const anchorX = handle.includes("w") ? right : left;
    const anchorY = handle.includes("n") ? bottom : top;
    const movingX = handle.includes("w") ? left : right;
    const movingY = handle.includes("n") ? top : bottom;
    const size = Math.max(Math.abs(movingX - anchorX), Math.abs(movingY - anchorY));
    const signX = Math.sign(movingX - anchorX) || (handle.includes("w") ? -1 : 1);
    const signY = Math.sign(movingY - anchorY) || (handle.includes("n") ? -1 : 1);
    const result = normalizeBox(anchorX, anchorY, anchorX + signX * size, anchorY + signY * size);
    return { ...result, width: result.width || GRID, height: result.height || GRID };
  }

  const result = normalizeBox(left, top, right, bottom);
  return { ...result, width: result.width || GRID, height: result.height || GRID };
}

// Moves one end of a line to `pointer` (Shift: 0/45/90° from the other end).
export function moveLineEnd(
  line: LineNode,
  end: LineHandle,
  pointer: Point,
  { constrain = false, grid = GRID } = {},
) {
  const fixed = end === "start" ? { x: line.x2, y: line.y2 } : { x: line.x1, y: line.y1 };
  let moved = snapPoint(pointer, grid);
  if (constrain) {
    moved = snapPoint(constrainAngle(fixed, moved), grid);
  }
  return end === "start"
    ? { ...line, x1: moved.x, y1: moved.y }
    : { ...line, x2: moved.x, y2: moved.y };
}

export const BOX_HANDLE_CURSORS: Record<BoxHandle, string> = {
  nw: "nwse-resize",
  se: "nwse-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
};
