// Containers' page-model facts shared by the canvas (src/canvas/container.ts)
// and what reads pages without it (the page conversion, thumbnails): how a
// container's inside is laid out, how deep containers nest, their colours —
// and the page conversion that turns the older ways of grouping blocks into
// containers (`legacyIntoContainers`, at the end).
import type { MigrationContext } from "./page-schema.ts";

// Room for the name above the content, and round it.
export const CONTAINER_HEADER = 40;
export const CONTAINER_PADDING = 16;
// Between the child containers of «Тримап».
export const CONTAINER_GAP = 8;
// «Ряды» is a table of lanes (the design's 3.6): a title band on top (the
// container's name; pressed, it picks the container), then the rows edge to
// edge across its whole width, each with its name in a header column on
// the left.
export const ROWS_HEADER = 32;
export const ROW_LABEL_WIDTH = 120;
// A row (and a treemap tile) keeps room for its name.
export const MIN_ROW_HEIGHT = 56;
export const MIN_CONTAINER_WIDTH = 128;
// Containers in containers: four levels at most (a frame is not counted).
export const MAX_CONTAINER_DEPTH = 4;

// The security zones a container may stand for (R8).
export const CONTAINER_ZONES = ["internet", "dmz", "internal"] as const;
export type ContainerZone = (typeof CONTAINER_ZONES)[number];

export const ZONE_NAMES: Record<ContainerZone, string> = {
  internet: "Интернет",
  dmz: "DMZ",
  internal: "Внутренний контур",
};

const HEX = /^#[\da-f]{6}$/i;

// The seven colours a container takes (print colours, the panel's swatches).
export const CONTAINER_COLORS = [
  { value: "#7fa0da", name: "Синий" },
  { value: "#de8a84", name: "Красный" },
  { value: "#6fb08c", name: "Зелёный" },
  { value: "#a28ae0", name: "Фиолетовый" },
  { value: "#e39a62", name: "Оранжевый" },
  { value: "#d2ae3c", name: "Жёлтый" },
  { value: "#a8a09b", name: "Серый" },
] as const;

export const DEFAULT_CONTAINER_COLOR = "#7fa0da";

// Each colour's deep tone, for words in it (a container's caption, a zone's
// tag); the design's 4.1 and 4.4.
const CONTAINER_INKS: Record<string, string> = {
  "#7fa0da": "#1e3a8a",
  "#de8a84": "#7f1d1d",
  "#6fb08c": "#14532d",
  "#a28ae0": "#4c1d95",
  "#e39a62": "#7c2d12",
  "#d2ae3c": "#5c4500",
  "#a8a09b": "#3b3430",
};

// The deep tone of a container's colour: the design's for the seven, else
// the colour taken two thirds of the way to ink.
export function containerInk(color: string): string {
  const known = CONTAINER_INKS[color.toLowerCase()];
  if (known) return known;
  if (!HEX.test(color)) return "#3b3430";
  const ink = [0x28, 0x21, 0x1d];
  const channel = (i: number) =>
    Math.round(
      Number.parseInt(color.slice(1 + 2 * i, 3 + 2 * i), 16) / 3 + ((ink[i] as number) * 2) / 3,
    )
      .toString(16)
      .padStart(2, "0");
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}

// A zone's colour while its container has none of its own.
export const ZONE_COLORS: Record<ContainerZone, string> = {
  internet: "#a8a09b",
  dmz: "#de8a84",
  internal: "#7fa0da",
};

export const isContainerZone = (value: unknown): value is ContainerZone =>
  (CONTAINER_ZONES as readonly unknown[]).includes(value);

// A container's colour as drawn, from its stored settings (untrusted): the
// one picked for it (`ownColor`), else its zone's, else blue.
export function containerColor(settings: unknown): string {
  const raw = (typeof settings === "object" && settings !== null ? settings : {}) as Record<
    string,
    unknown
  >;
  if (raw.ownColor === true && typeof raw.color === "string" && HEX.test(raw.color)) {
    return raw.color.toLowerCase();
  }
  return isContainerZone(raw.zone) ? ZONE_COLORS[raw.zone] : DEFAULT_CONTAINER_COLOR;
}

// --- the page conversion: nested frames, zones and lanes become containers ---
//
// Before containers a page had three ways of grouping blocks inside a sheet:
// frames in frames, security zones (`zone` nodes over the blocks, holding
// nothing) and swimlanes (`lanes` nodes taking the blocks by their centres).
// `legacyIntoContainers` (a step of shared/page-schema.ts) turns them all
// into containers, the parents of what they hold:
// - a frame in a frame becomes a free container (its id, name, colour, fill
//   and border kept); a diagram in it goes to the sheet, and a frame that
//   held nothing but diagrams goes (the old frame of a diagram);
// - lanes become «Ряды» (columns: a free container) with a container per
//   lane, its blocks by their centres;
// - a zone becomes a container with that zone: encryption on when its locks
//   were, mTLS when a line crossing it says so; the blocks (and smaller
//   containers) whose centres lie in it, on its level, go into it;
// - a frame stands on the page, never in a container;
// - containers deeper than four levels move up to the fourth.
// Ids of what it makes come from `stableId` (the same on every replica), so
// two replicas converting one page at once merge into the same page; a
// second run finds nothing left to convert.

type Fields = Record<string, unknown>;

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const record = (value: unknown): Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : {};

// A node's box (null: no sensible geometry).
function boxOf(fields: Fields): Rect | null {
  const { x, y, width, height } = fields;
  if (!finite(x) || !finite(y) || !finite(width) || !finite(height)) return null;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

const centreOf = (box: Rect): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

const inside = (box: Rect, p: Point) =>
  p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height;

const strictlyInside = (box: Rect, p: Point) =>
  p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height;

// A stored parent (null: none, or nothing sensible).
const parentOf = (fields: Fields | undefined): string | null =>
  typeof fields?.parent === "string" && fields.parent.length > 0 ? fields.parent : null;

// Diagram objects stand on a sheet, never in a container.
const DIAGRAMS = new Set(["sequence", "mindmap", "datamodel"]);
// What a container never takes as a child: lines (they have no parent),
// stickers, sheets and diagrams, and a sheet's old decorations.
const NOT_BLOCKS = new Set(["line", "sticker", "frame", ...DIAGRAMS, "stamp", "legend"]);

// A container's settings as stored (src/canvas/container.ts parses them).
// `color`: one of its own (else it takes its zone's).
function containerSettings(over: {
  layout?: "free" | "rows";
  zone?: ContainerZone;
  encryption?: { on: boolean; protocol: "TLS" | "mTLS" };
  border?: "solid" | "dashed" | "none";
  color?: string;
  fill?: boolean;
}): Fields {
  const zone = over.zone ?? "none";
  const ownColor = over.color !== undefined;
  return {
    layout: over.layout ?? "free",
    treemapWeight: "blocks",
    showWeight: false,
    weight: 1,
    zone,
    encryption: { on: false, protocol: "TLS", lockMarks: true, ...over.encryption },
    border: over.border ?? "solid",
    cornerLabel: true,
    color: containerColor({ color: over.color, ownColor, zone }),
    ownColor,
    fill: over.fill ?? true,
  };
}

// A frame's border colour as a container's own (undefined: none to take).
function frameColor(value: unknown): string | undefined {
  if (value === "ink") return "#28211d";
  if (value === "paper") return "#ffffff";
  if (typeof value === "string" && /^#[\da-f]{6}([\da-f]{2})?$/i.test(value)) {
    return value.slice(0, 7).toLowerCase();
  }
  return undefined;
}

const frameBorder = (value: unknown): "solid" | "dashed" | "none" =>
  value === "dashed" || value === "none" ? value : "solid";

// A frame's fields that mean nothing to a container.
const SHEET_FIELDS = [
  "clip",
  "format",
  "orientation",
  "printMargins",
  "sheetBounds",
  "stamp",
  "legend",
  "frameType",
  "agentCreated",
];

// --- lanes as they were stored (src/canvas/lanes.ts) ---

interface LegacyLane {
  id: string;
  title: string;
  subtitle?: string;
  size: number;
}

interface LegacyLanes {
  items: LegacyLane[];
  vertical: boolean;
}

const LEGACY_LANE_SIZE = 128;
const LEGACY_MAX_LANES = 24;

const laneText = (value: unknown, max: number) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;

function legacyLanes(value: unknown): LegacyLanes {
  const raw = record(value);
  const items: LegacyLane[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(raw.items) ? raw.items.slice(0, LEGACY_MAX_LANES) : []) {
    const lane = record(item);
    const id = laneText(lane.id, 100);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const size = finite(lane.size) && lane.size > 0 ? lane.size : LEGACY_LANE_SIZE;
    const subtitle = laneText(lane.subtitle, 80);
    items.push({ id, title: laneText(lane.title, 80) ?? "", ...(subtitle && { subtitle }), size });
  }
  if (items.length === 0) items.push({ id: "lane-1", title: "Дорожка 1", size: LEGACY_LANE_SIZE });
  return { items, vertical: raw.vertical === true };
}

// Each lane's box: the node's length shared by the lanes' sizes (weights).
function legacyLaneBoxes(node: Rect, lanes: LegacyLanes): Rect[] {
  const total = lanes.items.reduce((sum, lane) => sum + lane.size, 0) || 1;
  const length = lanes.vertical ? node.width : node.height;
  let at = 0;
  return lanes.items.map((lane) => {
    const size = (lane.size / total) * length;
    const box = lanes.vertical
      ? { x: node.x + at, y: node.y, width: size, height: node.height }
      : { x: node.x, y: node.y + at, width: node.width, height: size };
    at += size;
    return box;
  });
}

// --- lines crossing a box's edge ---

// Whether segment a→b meets the closed box (Liang–Barsky clipping).
function segmentMeets(a: Point, b: Point, box: Rect): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [
    [-dx, a.x - box.x],
    [dx, box.x + box.width - a.x],
    [-dy, a.y - box.y],
    [dy, box.y + box.height - a.y],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return true;
}

// Whether a path crosses the box's edge: some segment meets the box without
// lying wholly inside it.
function crossesEdge(path: readonly Point[], box: Rect): boolean {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    if (segmentMeets(a, b, box) && !(strictlyInside(box, a) && strictlyInside(box, b))) {
      return true;
    }
  }
  return false;
}

// Turns the page's frames in frames, zones and lanes into containers (see
// above). A step of the page conversion (shared/page-schema.ts).
export function legacyIntoContainers(ctx: MigrationContext): void {
  // The nodes as plain fields, in z-order, kept up to date with what this
  // step writes (later parts see what earlier ones did).
  const order: string[] = [];
  const nodes = new Map<string, Fields>();
  for (const [id, map] of ctx.list()) {
    order.push(id);
    nodes.set(id, map.toJSON() as Fields);
  }
  const typeOf = (id: string | null) => (id === null ? undefined : nodes.get(id)?.type);
  const write = (id: string, patch: Fields) => {
    const fields = nodes.get(id);
    if (!fields) return;
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete fields[key];
      else fields[key] = value;
    }
    ctx.write(id, patch);
  };
  const remove = (id: string) => {
    nodes.delete(id);
    order.splice(order.indexOf(id), 1);
    ctx.remove(id);
  };
  const isFrame = (id: string | null) => typeOf(id) === "frame";
  const isHolder = (id: string | null) => isFrame(id) || typeOf(id) === "container";

  // Parent loops (remote edits can make them): walking up from each node in
  // z-order, the node that would close one drops its parent.
  for (const id of order) {
    const seen = new Set([id]);
    let at = id;
    for (let up = parentOf(nodes.get(at)); up !== null && nodes.has(up); ) {
      if (seen.has(up)) {
        write(at, { parent: undefined });
        break;
      }
      seen.add(up);
      at = up;
      up = parentOf(nodes.get(at));
    }
  }

  // 1. Frames in frames, each with the sheet its chain of frames ends at.
  const sheetOf = (id: string): string => {
    let at = id;
    for (let up = parentOf(nodes.get(at)); up !== null && isFrame(up); ) {
      at = up;
      up = parentOf(nodes.get(at));
    }
    return at;
  };
  const nested = order.filter((id) => isFrame(id) && isFrame(parentOf(nodes.get(id))));
  const sheets = new Map(nested.map((id) => [id, sheetOf(id)]));
  for (const id of nested) {
    const fields = nodes.get(id) as Fields;
    const color = frameColor(fields.strokeColor);
    const patch: Fields = {
      type: "container",
      container: containerSettings({
        border: frameBorder(fields.strokeStyle),
        ...(color && { color }),
        fill: fields.fillStyle !== "none",
      }),
    };
    for (const key of SHEET_FIELDS) patch[key] = undefined;
    write(id, patch);
  }
  for (const id of nested) {
    const children = order.filter((child) => parentOf(nodes.get(child)) === id);
    const diagrams = children.filter((child) => DIAGRAMS.has(String(typeOf(child))));
    for (const diagram of diagrams) write(diagram, { parent: sheets.get(id) });
    // A frame that held a diagram and nothing else was that diagram's frame.
    if (diagrams.length > 0 && diagrams.length === children.length) remove(id);
  }

  // What a container may take as a child (its box), and what holds a node.
  const blockBox = (id: string): Rect | null => {
    const fields = nodes.get(id);
    return fields && !NOT_BLOCKS.has(String(fields.type)) ? boxOf(fields) : null;
  };
  const ancestorsOf = (id: string): Set<string> => {
    const out = new Set<string>();
    for (let up = parentOf(nodes.get(id)); up !== null && !out.has(up); ) {
      out.add(up);
      up = parentOf(nodes.get(up));
    }
    return out;
  };

  // 2. Lanes: «Ряды» with a container per lane (columns: a free container).
  for (const id of order.filter((node) => typeOf(node) === "lanes")) {
    const fields = nodes.get(id) as Fields;
    const box = boxOf(fields);
    if (!box) continue;
    const lanes = legacyLanes(fields.lanes);
    const boxes = legacyLaneBoxes(box, lanes);
    const level = parentOf(fields);
    const around = ancestorsOf(id);
    // Its members, found before anything moves: blocks on its level by their
    // centres (not zones or other lanes: they held nothing).
    const members = order.flatMap((other) => {
      const block = other === id || around.has(other) ? null : blockBox(other);
      const type = typeOf(other);
      if (!block || type === "zone" || type === "lanes") return [];
      if (parentOf(nodes.get(other)) !== level) return [];
      const lane = boxes.findIndex((laneBox) => inside(laneBox, centreOf(block)));
      return lane === -1 ? [] : [{ id: other, lane }];
    });
    const outer = {
      x: box.x - CONTAINER_PADDING,
      y: box.y - CONTAINER_HEADER,
      width: box.width + 2 * CONTAINER_PADDING,
    };
    let rows: Rect[] = boxes;
    if (lanes.vertical) {
      write(id, {
        ...outer,
        height: box.height + CONTAINER_HEADER + CONTAINER_PADDING,
        container: containerSettings({ layout: "free" }),
      });
    } else {
      // A table of lanes, as the canvas lays rows out (edge to edge under
      // the title band), so they are stored as shown.
      let y = box.y;
      rows = boxes.map((laneBox) => {
        const height = Math.max(MIN_ROW_HEIGHT, Math.round(laneBox.height));
        const row = { x: box.x, y, width: box.width, height };
        y += height;
        return row;
      });
      write(id, {
        x: box.x,
        y: box.y - ROWS_HEADER,
        width: box.width,
        height: ROWS_HEADER + (y - box.y),
        container: containerSettings({ layout: "rows" }),
      });
    }
    const named = typeof fields.text === "string" && fields.text.trim() !== "";
    write(id, { type: "container", lanes: undefined, ...(!named && { text: "Дорожки" }) });
    let below = id;
    const laneIds = lanes.items.map((lane, index) => {
      const child = ctx.stableId(`${id}/${lane.id}`);
      const title = lane.title || `Дорожка ${index + 1}`;
      const childFields: Fields = {
        type: "container",
        ...(rows[index] as Rect),
        parent: id,
        text: lane.subtitle ? `${title} · ${lane.subtitle}` : title,
        container: containerSettings({}),
      };
      ctx.add(child, childFields, below);
      if (!nodes.has(child)) {
        nodes.set(child, { ...childFields });
        order.splice(order.indexOf(below) + 1, 0, child);
      }
      below = child;
      return child;
    });
    for (const member of members) write(member.id, { parent: laneIds[member.lane] });
  }

  // 3. Zones. The lines' paths first, a bound end at its block's centre.
  const lines = order.flatMap((id) => {
    const fields = nodes.get(id) as Fields;
    if (fields.type !== "line") return [];
    const end = (binding: unknown, x: unknown, y: unknown): Point | null => {
      const bound = record(binding).nodeId;
      const target = typeof bound === "string" ? nodes.get(bound) : undefined;
      const box = target && target.type !== "line" ? boxOf(target) : null;
      if (box) return centreOf(box);
      return finite(x) && finite(y) ? { x, y } : null;
    };
    const start = end(fields.startBinding, fields.x1, fields.y1);
    const stop = end(fields.endBinding, fields.x2, fields.y2);
    if (!start || !stop) return [];
    const points = Array.isArray(fields.points)
      ? fields.points.flatMap((point) => {
          const { x, y } = record(point);
          return finite(x) && finite(y) ? [{ x, y }] : [];
        })
      : [];
    const text = typeof fields.text === "string" ? fields.text : "";
    return [{ path: [start, ...points, stop], text }];
  });
  const zones = order.flatMap((id) => {
    const fields = nodes.get(id) as Fields;
    const box = fields.type === "zone" ? boxOf(fields) : null;
    return box ? [{ id, box, area: box.width * box.height, level: parentOf(fields) }] : [];
  });
  // Children by their centres on the zone's level, decided before anything
  // moves: the innermost (smallest; the topmost of equals) zone holding the
  // centre. A container — a zone too — goes only into a bigger one, so
  // nesting never loops.
  const takes = new Map<string, string>();
  for (const id of order) {
    const box = blockBox(id);
    if (!box) continue;
    const type = typeOf(id);
    const area = box.width * box.height;
    const contained = type === "zone" || type === "container";
    let best: { id: string; area: number } | null = null;
    for (const zone of zones) {
      if (zone.id === id || zone.level !== parentOf(nodes.get(id))) continue;
      if (!inside(zone.box, centreOf(box)) || (contained && zone.area <= area)) continue;
      if (!best || zone.area <= best.area) best = zone;
    }
    if (best) takes.set(id, best.id);
  }
  for (const zone of zones) {
    const fields = nodes.get(zone.id) as Fields;
    const raw = record(fields.zone);
    const kind: ContainerZone = isContainerZone(raw.kind) ? raw.kind : "internal";
    const mtls = lines.some((line) => /mtls/i.test(line.text) && crossesEdge(line.path, zone.box));
    const named = typeof fields.text === "string" && fields.text.trim() !== "";
    write(zone.id, {
      type: "container",
      zone: undefined,
      ...(!named && { text: ZONE_NAMES[kind] }),
      container: containerSettings({
        zone: kind,
        encryption: { on: raw.locks !== false, protocol: mtls ? "mTLS" : "TLS" },
        border: "dashed",
      }),
    });
  }
  for (const [id, zone] of takes) write(id, { parent: zone });

  // A frame stands on the page, never in a container.
  for (const id of order) {
    if (isFrame(id) && typeOf(parentOf(nodes.get(id))) === "container") {
      write(id, { parent: undefined });
    }
  }

  // 4. Four levels at most: a container deeper moves up into the container
  // on the third level of its chain — top down, so what it holds is then
  // checked at its new depth.
  const containersAbove = (id: string): string[] => {
    const out: string[] = [];
    const seen = new Set([id]);
    for (let up = parentOf(nodes.get(id)); up !== null && isHolder(up) && !seen.has(up); ) {
      seen.add(up);
      if (typeOf(up) === "container") out.push(up);
      up = parentOf(nodes.get(up));
    }
    // Innermost first.
    return out;
  };
  const containers = order.filter((id) => typeOf(id) === "container");
  const depth = new Map(containers.map((id) => [id, containersAbove(id).length]));
  containers.sort((a, b) => (depth.get(a) as number) - (depth.get(b) as number));
  for (const id of containers) {
    const above = containersAbove(id);
    if (above.length < MAX_CONTAINER_DEPTH) continue;
    write(id, { parent: above[above.length - (MAX_CONTAINER_DEPTH - 1)] });
  }
}
