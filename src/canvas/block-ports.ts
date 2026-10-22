// Block ports (pure, the design's sheet 11): a point on a block's edge with
// a number or a protocol (:5432, SQL). A line attaches to the port itself —
// it keeps its place on the side whatever the other line ends there do — and
// takes the protocol as its label. Drawn as a dot (filled when a line uses
// it, hollow when free) with a mono chip outside the block.
import type { Side } from "./geometry";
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
