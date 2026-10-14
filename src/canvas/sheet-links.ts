// Links between sheets (pure, the design's sheet 13): a block can point at
// another sheet of the project (a tag under it, «↗ Лист 1 · Контуры»; ⌘-click
// opens it, hovering shows its thumbnail), and a line can end in a jump to
// one («на лист» at its end, «из листа» at its start). Printed with the
// sheet's number and name; a link whose sheet is gone reads «Лист удалён».
import type { Point } from "./geometry";

export interface SheetLink {
  page: string;
  frame: string;
}

export interface LineSheetLink extends SheetLink {
  // Which end of the line jumps.
  end: "start" | "end";
}

const id = (value: unknown) =>
  typeof value === "string" && value.length > 0 && value.length <= 100 ? value : null;

export function parseSheetLink(value: unknown): SheetLink | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  const page = id(raw.page);
  const frame = id(raw.frame);
  return page && frame ? { page, frame } : null;
}

export function parseLineSheetLink(value: unknown): LineSheetLink | null {
  const link = parseSheetLink(value);
  if (!link) return null;
  const end = (value as { end?: unknown }).end === "start" ? "start" : "end";
  return { ...link, end };
}

// Where a line's jump tag goes: out from the line's end (its last segment's
// way, or against its first at the start), laid along the main axis.
export function jumpDirection(path: readonly Point[], end: "start" | "end"): Point {
  const [a, b] =
    end === "end"
      ? [path.at(-2) as Point, path.at(-1) as Point]
      : [path[1] as Point, path[0] as Point];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) >= Math.abs(dy)) return { x: dx >= 0 ? 1 : -1, y: 0 };
  return { x: 0, y: dy >= 0 ? 1 : -1 };
}
