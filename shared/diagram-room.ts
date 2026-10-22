// A diagram's box (sequences, mind maps, data models: src/canvas/diagram.ts).
// Its content is laid out at its natural size from the content's corner and
// never scaled; the box holds it and the room its corner handles gave it:
// `room` = that box from the content's corner (x, y ≤ 0 when it reaches
// left of or above the content). The node's x, y, width, height are the
// union of the two, so the content sits `diagramInset` in from the node's
// corner. `diagramScaleIntoRoom` converts the pages of the version that
// scaled diagrams (`scale` 0.25–4) into this.
import type { MigrationContext } from "./page-schema.ts";

export interface DiagramRoom {
  x: number;
  y: number;
  width: number;
  height: number;
}

const DIAGRAM_TYPES = new Set(["sequence", "mindmap", "datamodel"]);

// How far a stored room may reach (world px), like a frame's size.
const ROOM_LIMIT = 100_000;

const finite = (value: unknown, limit = ROOM_LIMIT): value is number =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;

// A stored room: finite, positive size; else none.
export function parseDiagramRoom(value: unknown): DiagramRoom | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { x, y, width, height } = value as Record<string, unknown>;
  if (!(finite(x) && finite(y) && finite(width) && finite(height))) return null;
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

// Where the content's corner sits in from the node's corner.
export function diagramInset(node: { room?: DiagramRoom | null }): { x: number; y: number } {
  const room = node.room;
  return room ? { x: Math.max(0, -room.x), y: Math.max(0, -room.y) } : { x: 0, y: 0 };
}

// The box of content `size` with its corner at `corner`, together with
// `room` (from that corner).
export function diagramBox(
  corner: { x: number; y: number },
  size: { width: number; height: number },
  room?: DiagramRoom | null,
): { x: number; y: number; width: number; height: number } {
  if (!room) return { x: corner.x, y: corner.y, width: size.width, height: size.height };
  const left = Math.min(0, room.x);
  const top = Math.min(0, room.y);
  const right = Math.max(size.width, room.x + room.width);
  const bottom = Math.max(size.height, room.y + room.height);
  return { x: corner.x + left, y: corner.y + top, width: right - left, height: bottom - top };
}

// The stored scale of the version that scaled diagrams: within its bounds,
// else 1 (as it read it).
function oldScale(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.min(4, Math.max(0.25, value))
    : 1;
}

// Schema step: a scaled diagram's content goes back to its natural size at
// the same corner (the box was the layout × scale, so the layout is the box
// ÷ scale); the box stays as big as it was when that was bigger (a room as
// large as the old box), else shrinks to the content, and its frame grows
// to keep that content. `scale` goes. Reads only the node and its frame:
// the same on every replica, a second run finds no scale and changes
// nothing.
export function diagramScaleIntoRoom({ list, write, fields }: MigrationContext): void {
  for (const [id, node] of list()) {
    if (!DIAGRAM_TYPES.has(node.get("type") as string) || !node.has("scale")) continue;
    const scale = oldScale(node.get("scale"));
    const width = node.get("width");
    const height = node.get("height");
    if (!(finite(width) && finite(height) && width > 0 && height > 0) || scale === 1) {
      write(id, { scale: undefined });
      continue;
    }
    const content = { width: width / scale, height: height / scale };
    const patch: Record<string, unknown> = { scale: undefined };
    if (scale > 1) {
      // The old box held the content with room to spare: kept as the room.
      patch.room = { x: 0, y: 0, width, height };
    } else {
      patch.width = content.width;
      patch.height = content.height;
      // Back at its natural size it may reach past its frame, which would
      // cut it: the frame grows to keep it, as when a diagram grows
      // (frames.ts grownFrame), unless it is a sheet of a format.
      const x = node.get("x");
      const y = node.get("y");
      const parent = node.get("parent");
      const frame = typeof parent === "string" ? fields(parent) : null;
      if (finite(x) && finite(y) && frame?.type === "frame" && !frame.format) {
        const { x: fx, y: fy, width: fw, height: fh } = frame;
        if (finite(fx) && finite(fy) && finite(fw) && finite(fh)) {
          const right = gridUp(x + content.width + FRAME_CLEAR);
          const bottom = gridUp(y + content.height + FRAME_CLEAR);
          const grown = { width: Math.max(fw, right - fx), height: Math.max(fh, bottom - fy) };
          if (grown.width > fw || grown.height > fh) write(parent as string, grown);
        }
      }
    }
    write(id, patch);
  }
}

// How far a frame grown round a converted diagram keeps clear of it, and
// the grid it lands on (as frames.ts grownFrame).
const FRAME_CLEAR = 32;
const gridUp = (value: number): number => Math.ceil(value / 16) * 16;
