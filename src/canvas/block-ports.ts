// Block ports (pure, the design's sheets 11 and 5.5): a point on a block's
// edge with a number or a protocol (:5432, SQL). A line attaches to the port
// itself — it keeps its place on the side whatever the other line ends there
// do — and takes the protocol as its label. Drawn as a small dot on the
// outline: a free one white, ringed in the block's border tone, with a mono
// chip outside («:5432 SQL»); a used one filled, its number on the line just
// out from the block («:5432»).
import type { Box, Point, Side } from "./geometry";
import { SIDES } from "./geometry";

export interface BlockPort {
  id: string;
  side: Side;
  // Where along the side (0…1, left to right / top to bottom).
  t: number;
  // «5432» (shown as «:5432»), and «SQL».
  number?: string;
  protocol?: string;
}

export const MAX_PORTS = 16;
const MAX_FIELD = 24;

const field = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, MAX_FIELD) : undefined;

// Ports from untrusted data: malformed ones and repeats left out.
export function parsePorts(value: unknown): BlockPort[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const ports: BlockPort[] = [];
  for (const entry of value.slice(0, MAX_PORTS)) {
    if (typeof entry !== "object" || entry === null) continue;
    const raw = entry as Record<string, unknown>;
    const { id, side, t } = raw;
    if (typeof id !== "string" || !id || id.length > 100 || seen.has(id)) continue;
    if (!SIDES.includes(side as Side) || typeof t !== "number" || !Number.isFinite(t)) continue;
    seen.add(id);
    const number = field(raw.number)?.replace(/^:/, "");
    const protocol = field(raw.protocol);
    ports.push({
      id,
      side: side as Side,
      t: Math.max(0.05, Math.min(0.95, t)),
      ...(number && { number }),
      ...(protocol && { protocol }),
    });
  }
  return ports;
}

// What the port's chip says: «:5432 SQL» when free; once a line uses it the
// protocol is on the line, the chip keeps the number (or the protocol when
// there is no number).
export function portLabel(port: BlockPort, used: boolean): string {
  const number = port.number ? `:${port.number}` : "";
  if (used) return number || port.protocol || "";
  return [number, port.protocol].filter(Boolean).join(" ");
}

// How far out from the block a used port's number sits on its line (its
// middle), and the least room kept between the block and its patch.
export const PORT_TAG_DISTANCE = 18;
export const PORT_TAG_CLEAR = 6;

// How far along its line from the port a number of `size` is centred:
// PORT_TAG_DISTANCE, or further when its patch would reach back over the
// block (a wide number on a line leaving a side sideways).
export function portTagDistance(
  path: readonly Point[],
  end: "start" | "end",
  size: { width: number; height: number },
): number {
  const [a, b] = end === "start" ? [path[0], path[1]] : [path.at(-1), path.at(-2)];
  if (!a || !b) return PORT_TAG_DISTANCE;
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const along = (Math.abs(b.x - a.x) * size.width + Math.abs(b.y - a.y) * size.height) / length;
  return Math.max(PORT_TAG_DISTANCE, along / 2 + PORT_TAG_CLEAR);
}

// What a line on a port shows by the port: its number, else its protocol —
// unless that is already the line's label (a line drawn to a port takes it).
export function portTag(port: BlockPort, lineText: string): string {
  if (port.number) return `:${port.number}`;
  return port.protocol && port.protocol !== lineText.trim() ? port.protocol : "";
}

// Where on its line a port's number is centred: `distance` along the path
// from the end at the port, at most halfway along it.
export function portTagPlace(
  path: readonly Point[],
  end: "start" | "end",
  distance = PORT_TAG_DISTANCE,
): Point {
  const points = end === "start" ? path : [...path].reverse();
  const lengths = points.slice(1).map((b, i) => {
    const a = points[i] as Point;
    return Math.hypot(b.x - a.x, b.y - a.y);
  });
  const total = lengths.reduce((sum, l) => sum + l, 0);
  let left = Math.min(distance, total / 2);
  for (let i = 0; i < lengths.length; i++) {
    const l = lengths[i] as number;
    const a = points[i] as Point;
    const b = points[i + 1] as Point;
    if (left <= l && l > 0) {
      return { x: a.x + ((b.x - a.x) * left) / l, y: a.y + ((b.y - a.y) * left) / l };
    }
    left -= l;
  }
  return points[0] ?? { x: 0, y: 0 };
}

// A free port's chip (`size`) outside the block: beyond the dot, `gap`
// away, on the far side from the block.
export function portChipBox(
  at: Point,
  side: Side,
  size: { width: number; height: number },
  gap: number,
): Box {
  const { width, height } = size;
  switch (side) {
    case "left":
      return { x: at.x - gap - width, y: at.y - height / 2, width, height };
    case "right":
      return { x: at.x + gap, y: at.y - height / 2, width, height };
    case "top":
      return { x: at.x - width / 2, y: at.y - gap - height, width, height };
    case "bottom":
      return { x: at.x - width / 2, y: at.y + gap, width, height };
  }
}

// The side and spot of a point on a block's box (for «Добавить порт»): the
// nearest side, and how far along it. The distance is to the side itself (a
// point past its end is measured to that end), not to its line drawn on.
export function nearestSide(
  box: { x: number; y: number; width: number; height: number },
  p: { x: number; y: number },
): { side: Side; t: number; distance: number } {
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  // How far past a side's ends the point lies, along it.
  const pastX = Math.max(box.x - p.x, 0, p.x - right);
  const pastY = Math.max(box.y - p.y, 0, p.y - bottom);
  const options: { side: Side; t: number; distance: number }[] = [
    { side: "top", t: (p.x - box.x) / box.width, distance: Math.hypot(pastX, p.y - box.y) },
    { side: "bottom", t: (p.x - box.x) / box.width, distance: Math.hypot(pastX, p.y - bottom) },
    { side: "left", t: (p.y - box.y) / box.height, distance: Math.hypot(pastY, p.x - box.x) },
    { side: "right", t: (p.y - box.y) / box.height, distance: Math.hypot(pastY, p.x - right) },
  ];
  const best = options.reduce((a, b) => (b.distance < a.distance ? b : a));
  return { ...best, t: Math.max(0.05, Math.min(0.95, best.t)) };
}
