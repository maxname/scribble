// Diagrams (pure): sequences, mind maps and data models are one object on a sheet.
// Outside it is picked, moved and its box resized as a whole; its items are
// reached only in its edit mode (editor.ts). Its content (sequence.ts,
// mindmap.ts, er-diagram.ts) keeps its natural size: the box's corner
// handles give it room, never scale it.

import { type DiagramRoom, diagramBox, diagramInset } from "@shared/diagram-room";
import { type Box, type BoxHandle, GRID, type Point, snap } from "./geometry";

export { type DiagramRoom, diagramInset, parseDiagramRoom } from "@shared/diagram-room";

export const DIAGRAM_KINDS = ["sequence", "mindmap", "datamodel"] as const;
export type DiagramKind = (typeof DIAGRAM_KINDS)[number];

export const DIAGRAM_INFO: Record<
  DiagramKind,
  {
    name: string;
    // Its text beside it on the canvas (SequenceText).
    text: string;
    // Its icon: SVG path data in a 24×24 box, stroked.
    icon: string;
  }
> = {
  datamodel: {
    name: "Модель данных",
    text: "Открыть как DDL",
    icon: "M3 4h8v7H3zM13 13h8v7h-8zM3 7h8M13 16h8M7 11v5h6",
  },
  sequence: {
    name: "Последовательность",
    text: "Открыть как Mermaid",
    icon: "M4 3h4a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM16 3h4a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM6 7v14M18 7v14M6 12h10.5M15 10.5l2 1.5-2 1.5",
  },
  mindmap: {
    name: "Карта мыслей",
    text: "Открыть как текст",
    icon: "M11 10h2a2 2 0 0 1 0 4h-2a2 2 0 0 1 0-4zM9 12C6 12 6 6 3 6M9 12C6 12 6 18 3 18M15 12c3 0 3-6 6-6M15 12c3 0 3 6 6 6",
  },
};

export function isDiagramKind(type: unknown): type is DiagramKind {
  return (DIAGRAM_KINDS as readonly unknown[]).includes(type);
}

// --- the box ---

// A diagram's content is laid out at its natural size from the node's
// corner and drawn `diagramInset` in from it (the room its handles gave the
// box reaching left of or above the content: @shared/diagram-room). Its
// layout's units are world px; only the offset maps between the two.

// A canvas point in the layout's own coordinates (laid out from the node's
// corner), for a diagram whose content sits `inset` in.
export function toLocal(inset: Point, world: Point): Point {
  return { x: world.x - inset.x, y: world.y - inset.y };
}

// A point of the diagram's own layout on the canvas.
export function toWorld(inset: Point, local: Point): Point {
  return { x: local.x + inset.x, y: local.y + inset.y };
}

// A box of the diagram's own layout on the canvas.
export function toWorldBox(inset: Point, box: Box): Box {
  return { ...box, ...toWorld(inset, box) };
}

// The content's corner on the canvas.
export function contentCorner(node: Point & { room?: DiagramRoom | null }): Point {
  return toWorld(diagramInset(node), node);
}

// The box a diagram whose content is `size` takes: the content where it is
// with the room it was given (the node's x, y, width, height).
export function fitDiagram(
  node: Point & { room?: DiagramRoom | null },
  size: { width: number; height: number },
): Box {
  return diagramBox(contentCorner(node), size, node.room);
}

// Whether `node`'s stored box is `box` (within 1px).
export function sameBox(node: Box, box: Box): boolean {
  return (
    Math.abs(node.x - box.x) < 1 &&
    Math.abs(node.y - box.y) < 1 &&
    Math.abs(node.width - box.width) < 1 &&
    Math.abs(node.height - box.height) < 1
  );
}

export type CornerHandle = Extract<BoxHandle, "nw" | "ne" | "se" | "sw">;

export const CORNER_HANDLES: readonly CornerHandle[] = ["nw", "ne", "se", "sw"];

// A diagram's box pulled by corner `handle` to `pointer` (world px): only
// the box changes — the content (`content`, its box on the canvas) keeps its
// size and place. The pulled corner lands on `grid`, the opposite one stays;
// the box never gets smaller than the content (pulled in, it stops there)
// and never turns over. Returns the box and the room to store (from the
// content's corner; null once the box is the content's own).
export function resizeDiagram(
  box: Box,
  content: Box,
  handle: CornerHandle,
  pointer: Point,
  grid = GRID,
): { box: Box; room: DiagramRoom | null } {
  const left = handle === "nw" || handle === "sw";
  const top = handle === "nw" || handle === "ne";
  const p = { x: snap(pointer.x, grid), y: snap(pointer.y, grid) };
  const x1 = left ? Math.min(p.x, content.x) : box.x;
  const x2 = left ? box.x + box.width : Math.max(p.x, content.x + content.width);
  const y1 = top ? Math.min(p.y, content.y) : box.y;
  const y2 = top ? box.y + box.height : Math.max(p.y, content.y + content.height);
  const next = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  const own = sameBox(next, content);
  return {
    box: own ? content : next,
    room: own
      ? null
      : { x: next.x - content.x, y: next.y - content.y, width: next.width, height: next.height },
  };
}

// --- edit mode ---

// The dashed frame round a diagram being edited stands this far off its box
// (screen px); a press inside it stays in the diagram.
export const EDIT_FRAME_PAD = 10;
export const EDIT_FRAME_RADIUS = 8;
// The type tag on its top edge: its height and how far in from the left.
export const EDIT_TAG_HEIGHT = 20;
export const EDIT_TAG_INSET = 12;

// The dashed frame (screen px) round a diagram's box on screen, and where its
// type tag's top-left goes (on the frame's top edge).
export function editFrame(screen: Box): { frame: Box; tag: Point } {
  const frame = {
    x: screen.x - EDIT_FRAME_PAD,
    y: screen.y - EDIT_FRAME_PAD,
    width: screen.width + 2 * EDIT_FRAME_PAD,
    height: screen.height + 2 * EDIT_FRAME_PAD,
  };
  return { frame, tag: { x: frame.x + EDIT_TAG_INSET, y: frame.y - EDIT_TAG_HEIGHT / 2 } };
}

// The gap kept between the type tag and a frame's name it would cover.
export const EDIT_TAG_GAP = 8;

// Where the type tag (`width` wide) goes on the edit frame's top edge so it
// covers none of `avoid` (frames' names on screen, which sit just above a
// frame — so on the tag's place when a diagram starts at its frame's top):
// past their right ends along the edge; when that leaves the frame's top
// edge, under them instead.
export function editTagPlace(frame: Box, width: number, avoid: readonly Box[]): Point {
  const y = frame.y - EDIT_TAG_HEIGHT / 2;
  const hits = (x: number, top: number) =>
    avoid.filter(
      (box) =>
        box.x < x + width &&
        x < box.x + box.width &&
        box.y < top + EDIT_TAG_HEIGHT &&
        top < box.y + box.height,
    );
  let x = frame.x + EDIT_TAG_INSET;
  for (let tries = 0; tries <= avoid.length; tries += 1) {
    const covered = hits(x, y);
    if (covered.length === 0) break;
    x = Math.max(...covered.map((box) => box.x + box.width)) + EDIT_TAG_GAP;
  }
  if (x + width <= frame.x + frame.width - EDIT_TAG_INSET && hits(x, y).length === 0) {
    return { x, y };
  }
  const left = frame.x + EDIT_TAG_INSET;
  const below = Math.max(y, ...hits(left, y).map((box) => box.y + box.height + EDIT_TAG_GAP / 2));
  return { x: left, y: below };
}

// What entering a diagram brings into view (world px): its box with the
// dashed frame and the tag over it, at `zoom`. Kept clear of what covers the
// canvas' edges then (screen px): the breadcrumbs above, the toolbar below.
export const EDIT_REVEAL_COVER = { top: 40, bottom: 64 };

export function editRevealBox(box: Box, zoom: number): Box {
  const pad = (EDIT_FRAME_PAD + EDIT_TAG_HEIGHT) / zoom;
  return {
    x: box.x - pad,
    y: box.y - pad,
    width: box.width + 2 * pad,
    height: box.height + 2 * pad,
  };
}

// Whether a press (screen px) is within the edit frame of a diagram whose
// box is `screen` on screen.
export function inEditFrame(screen: Box, at: Point): boolean {
  const { frame } = editFrame(screen);
  return (
    at.x >= frame.x &&
    at.x <= frame.x + frame.width &&
    at.y >= frame.y &&
    at.y <= frame.y + frame.height
  );
}

// What Esc does: inside a diagram it first drops what is picked in it, then
// leaves it (the diagram stays selected); outside, the canvas' own chain.
export function escapeAction(editing: boolean, picked: boolean): "unpick" | "exit" | "canvas" {
  if (!editing) return "canvas";
  return picked ? "unpick" : "exit";
}

// What a press does while a diagram is edited: outside its frame it leaves
// the diagram (and does nothing else: the diagram stays selected); inside,
// on an item it picks it, elsewhere it drops what was picked.
export function pressAction(inside: boolean, onItem: boolean): "exit" | "pick" | "unpick" {
  if (!inside) return "exit";
  return onItem ? "pick" : "unpick";
}

// «Последовательность · 523 × 338» under a selected diagram.
export function diagramChip(kind: DiagramKind, box: { width: number; height: number }): string {
  return `${DIAGRAM_INFO[kind].name} · ${Math.round(box.width)} × ${Math.round(box.height)}`;
}

// --- placing a new diagram ---

// The space kept round a new diagram, and how far the search for a free spot
// goes (grid steps of SPOT_STEP).
const SPOT_GAP = 32;
const SPOT_STEP = GRID * 2;
const SPOT_RINGS = 40;

// Where a new `size` box goes: the free spot nearest `start` (rings of grid
// steps round it, `gap` from every obstacle), inside `area` when given (a
// frame); when there is none, right of the obstacles.
export function freeSpot(
  size: { width: number; height: number },
  obstacles: readonly Box[],
  start: Point,
  area: Box | null,
  gap = SPOT_GAP,
): Point {
  const free = (at: Point) =>
    obstacles.every(
      (box) =>
        at.x + size.width + gap <= box.x ||
        box.x + box.width + gap <= at.x ||
        at.y + size.height + gap <= box.y ||
        box.y + box.height + gap <= at.y,
    );
  const fits = (at: Point) =>
    !area ||
    (at.x >= area.x &&
      at.y >= area.y &&
      at.x + size.width <= area.x + area.width &&
      at.y + size.height <= area.y + area.height);
  const origin = { x: snap(start.x), y: snap(start.y) };
  for (let ring = 0; ring <= SPOT_RINGS; ring++) {
    // Row by row, top first; on a ring only its border.
    for (let j = -ring; j <= ring; j++) {
      for (let i = -ring; i <= ring; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        const at = { x: origin.x + i * SPOT_STEP, y: origin.y + j * SPOT_STEP };
        if (fits(at) && free(at)) return at;
      }
    }
  }
  const right = Math.max(origin.x - gap, ...obstacles.map((box) => box.x + box.width));
  return { x: snap(right + gap), y: origin.y };
}
