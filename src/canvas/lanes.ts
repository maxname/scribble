// Swimlanes (pure, the design's sheet 13): a process split by who is
// responsible — a title (and an owner) in a header on the left, a row per
// lane. A block belongs to the lane its centre lies in and moves with the
// lanes; a lane's height is pulled by its bottom edge, which shifts the lanes
// below together with their blocks. Lanes may also stand as columns.
import type { Box, Point } from "./geometry";

export interface Lane {
  id: string;
  title: string;
  // An owner or a note under the title («команда данных»).
  subtitle?: string;
  // Its height (its width for columns), as a weight: the lanes share the
  // node's size in these proportions, so resizing the whole node keeps them.
  size: number;
}

export interface LanesSettings {
  items: Lane[];
  // Columns instead of rows.
  vertical?: true;
}

// The header: a column on the left for rows, a row on top for columns.
export const LANE_HEADER = 150;
export const LANE_HEADER_VERTICAL = 48;
export const LANE_SIZE = 128;
export const LANE_MIN = 48;
export const MAX_LANES = 24;

export const LANE_COLORS = {
  border: "#ddd8d5",
  header: "#f4f1ef",
  odd: "#fbfaf9",
  even: "#ffffff",
  title: "#28211d",
  subtitle: "#8a817c",
};

const text = (value: unknown, max: number) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;

export function parseLanes(value: unknown): LanesSettings {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const items: Lane[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(raw.items) ? raw.items.slice(0, MAX_LANES) : []) {
    if (typeof item !== "object" || item === null) continue;
    const lane = item as Record<string, unknown>;
    const id = text(lane.id, 100);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const size =
      typeof lane.size === "number" && Number.isFinite(lane.size) && lane.size > 0
        ? lane.size
        : LANE_SIZE;
    const subtitle = text(lane.subtitle, 80);
    items.push({ id, title: text(lane.title, 80) ?? "", ...(subtitle && { subtitle }), size });
  }
  if (items.length === 0) items.push({ id: "lane-1", title: "Дорожка 1", size: LANE_SIZE });
  return { items, ...(raw.vertical === true && { vertical: true as const }) };
}

export interface LaneBox {
  lane: Lane;
  index: number;
  // The whole lane, header included.
  box: Box;
  header: Box;
  // The lane without its header: where its blocks lie.
  body: Box;
}

// Each lane's place: the node's length shared by the lanes' sizes.
export function laneBoxes(node: Box, settings: LanesSettings): LaneBox[] {
  const total = settings.items.reduce((sum, lane) => sum + lane.size, 0) || 1;
  const length = settings.vertical ? node.width : node.height;
  const result: LaneBox[] = [];
  let at = 0;
  settings.items.forEach((lane, index) => {
    const size = (lane.size / total) * length;
    if (settings.vertical) {
      const header = Math.min(LANE_HEADER_VERTICAL, node.height);
      const box = { x: node.x + at, y: node.y, width: size, height: node.height };
      result.push({
        lane,
        index,
        box,
        header: { ...box, height: header },
        body: { ...box, y: box.y + header, height: Math.max(0, box.height - header) },
      });
    } else {
      const header = Math.min(LANE_HEADER, node.width);
      const box = { x: node.x, y: node.y + at, width: node.width, height: size };
      result.push({
        lane,
        index,
        box,
        header: { ...box, width: header },
        body: { ...box, x: box.x + header, width: Math.max(0, box.width - header) },
      });
    }
    at += size;
  });
  return result;
}

const within = (box: Box, p: Point) =>
  p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height;

// The lane a point lies in (-1: none).
export function laneAt(node: Box, settings: LanesSettings, p: Point): number {
  return laneBoxes(node, settings).findIndex((lane) => within(lane.box, p));
}

// The lane whose far edge (bottom for rows, right for columns) is near `p`.
export function laneEdgeAt(node: Box, settings: LanesSettings, p: Point, reach: number): number {
  if (
    !within(
      {
        x: node.x - reach,
        y: node.y - reach,
        width: node.width + 2 * reach,
        height: node.height + 2 * reach,
      },
      p,
    )
  ) {
    return -1;
  }
  return laneBoxes(node, settings).findIndex((lane) =>
    settings.vertical
      ? Math.abs(lane.box.x + lane.box.width - p.x) <= reach
      : Math.abs(lane.box.y + lane.box.height - p.y) <= reach,
  );
}

// Which lane each block is in, by its centre (blocks outside are left out).
export function laneMembers(
  node: Box,
  settings: LanesSettings,
  blocks: readonly { id: string; box: Box }[],
): Map<string, number> {
  const lanes = laneBoxes(node, settings);
  const members = new Map<string, number>();
  for (const block of blocks) {
    const centre = { x: block.box.x + block.box.width / 2, y: block.box.y + block.box.height / 2 };
    const index = lanes.findIndex((lane) => within(lane.box, centre));
    if (index !== -1) members.set(block.id, index);
  }
  return members;
}

// The lanes in real sizes (the node's pixels), with lane `index` set to
// `size`: the new settings, the node's new length and how far each lane's
// content moves (the lanes after it, by the change).
export function resizeLane(
  node: Box,
  settings: LanesSettings,
  index: number,
  size: number,
): { settings: LanesSettings; length: number; shifts: number[] } {
  const lanes = laneBoxes(node, settings);
  const sizes = lanes.map((lane) => (settings.vertical ? lane.box.width : lane.box.height));
  const next = Math.max(LANE_MIN, size);
  const change = next - (sizes[index] ?? next);
  const items = settings.items.map((lane, i) => ({
    ...lane,
    size: i === index ? next : (sizes[i] as number),
  }));
  return {
    settings: { ...settings, items },
    length: items.reduce((sum, lane) => sum + lane.size, 0),
    shifts: items.map((_, i) => (i > index ? change : 0)),
  };
}

// Lane `index` swapped with its neighbour (`by` = -1 up/left, 1 down/right):
// the new order and how far each lane's content moves.
export function moveLane(
  node: Box,
  settings: LanesSettings,
  index: number,
  by: -1 | 1,
): { settings: LanesSettings; shifts: number[] } | null {
  const other = index + by;
  if (other < 0 || other >= settings.items.length) return null;
  const lanes = laneBoxes(node, settings);
  const sizes = lanes.map((lane) => (settings.vertical ? lane.box.width : lane.box.height));
  const items = [...settings.items];
  [items[index], items[other]] = [items[other] as Lane, items[index] as Lane];
  const shifts = settings.items.map(() => 0);
  shifts[index] = by * (sizes[other] as number);
  shifts[other] = -by * (sizes[index] as number);
  return { settings: { ...settings, items }, shifts };
}
