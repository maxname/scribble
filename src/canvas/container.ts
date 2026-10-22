// Containers (pure, the design's 4.1–4.4 and 3.6): visible frames round
// blocks inside a sheet — the parents of what they hold, nested up to four
// deep —, with a name in the corner, a colour, a security zone with
// encryption at its border, and a layout of their child containers:
// «Свободно» (where they were put), «Ряды» (full-width bands, a flowchart's
// lanes) or «Тримап» (areas by weight). Geometry stays in page coordinates,
// like frames', so moving and re-parenting are lossless.
//
// A laid-out container's children are stored where the layout puts them:
// `containerLayoutPatches` says what to write after a change, and the editor
// that made the change writes it (editor.ts `settleLayouts`; the agent's
// writes: src/agent/edits.ts). Nothing is moved for display only, so what is
// drawn is what is stored.
import {
  CONTAINER_GAP,
  CONTAINER_HEADER,
  CONTAINER_PADDING,
  type ContainerZone,
  containerColor,
  isContainerZone,
  MAX_CONTAINER_DEPTH,
  MIN_CONTAINER_WIDTH,
  MIN_ROW_HEIGHT,
  ROW_LABEL_WIDTH,
  ROWS_HEADER,
  ZONE_NAMES,
} from "@shared/containers";
import { plural } from "@/lib/plural";
import type { StyledNode } from "./doc";
import { ancestors, descendants, drawOrder, type FrameTree, outermost } from "./frames";
import {
  type Box,
  GRID,
  type LineNode,
  linePath,
  nodeBounds,
  type Point,
  type ShapeNode,
} from "./geometry";
import { rowsLayout, treemapLayout } from "./treemap";
import { boundaryCrossings } from "./zone";

export { CONTAINER_HEADER, CONTAINER_PADDING, MAX_CONTAINER_DEPTH, ROW_LABEL_WIDTH, ROWS_HEADER };

export interface ContainerSettings {
  layout: "free" | "rows" | "treemap";
  // What a treemap's tiles are sized by: their blocks, their links or the
  // weight set on each child (`weight`).
  treemapWeight: "blocks" | "edges" | "manual";
  // A treemap's children show their weight after their name («Ingest · 6»).
  showWeight: boolean;
  // This container's weight in its parent's treemap «Вручную».
  weight: number;
  zone: "none" | ContainerZone;
  encryption: { on: boolean; protocol: "TLS" | "mTLS"; lockMarks: boolean };
  border: "solid" | "dashed" | "none";
  cornerLabel: boolean;
  // As drawn: the one picked (`ownColor`), else the zone's, else blue.
  color: string;
  ownColor: boolean;
  fill: boolean;
}

export type ContainerPatch = Partial<Omit<ContainerSettings, "encryption" | "ownColor">> & {
  encryption?: Partial<ContainerSettings["encryption"]>;
  name?: string;
};

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

const HEX = /^#[\da-f]{6}$/i;

// A container's settings from untrusted data (anything malformed: its default).
export function parseContainer(value: unknown): ContainerSettings {
  const raw = record(value);
  const encryption = record(raw.encryption);
  return {
    layout: raw.layout === "rows" || raw.layout === "treemap" ? raw.layout : "free",
    treemapWeight:
      raw.treemapWeight === "edges" || raw.treemapWeight === "manual"
        ? raw.treemapWeight
        : "blocks",
    showWeight: raw.showWeight === true,
    weight:
      typeof raw.weight === "number" && Number.isFinite(raw.weight)
        ? Math.min(1e6, Math.max(0, raw.weight))
        : 1,
    zone: isContainerZone(raw.zone) ? raw.zone : "none",
    encryption: {
      on: encryption.on === true,
      protocol: encryption.protocol === "mTLS" ? "mTLS" : "TLS",
      lockMarks: encryption.lockMarks !== false,
    },
    border: raw.border === "none" || raw.border === "dashed" ? raw.border : "solid",
    cornerLabel: raw.cornerLabel !== false,
    color: containerColor(raw),
    ownColor: raw.ownColor === true && typeof raw.color === "string" && HEX.test(raw.color),
    fill: raw.fill !== false,
  };
}

// The settings after a change in the panel. A colour picked is the
// container's own from then on; until one is, the zone sets it.
export function patchContainer(
  current: ContainerSettings,
  patch: ContainerPatch,
): ContainerSettings {
  const { name: _name, ...settings } = patch;
  // A container made a zone takes a zone's dashed boundary (the design's
  // 4.1–4.3: trust ends there); its border can be set again after.
  const zoned =
    patch.zone !== undefined &&
    patch.zone !== "none" &&
    current.zone === "none" &&
    patch.border === undefined &&
    current.border === "solid";
  return parseContainer({
    ...current,
    ...settings,
    ...(zoned && { border: "dashed" }),
    encryption: { ...current.encryption, ...patch.encryption },
    ...(patch.color !== undefined && { ownColor: true }),
  });
}

// The zone's name on a container's chip and tag («DMZ»); null: no zone.
export const zoneName = (settings: ContainerSettings): string | null =>
  settings.zone === "none" ? null : ZONE_NAMES[settings.zone];

// Geometry of boxes: a point in one, its centre, one wholly in another.
export const boxContains = (box: Box, point: Point): boolean =>
  point.x >= box.x &&
  point.x <= box.x + box.width &&
  point.y >= box.y &&
  point.y <= box.y + box.height;
export const centerOf = (box: Box): Point => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});
export const whollyInside = (outer: Box, inner: Box): boolean =>
  boxContains(outer, inner) &&
  boxContains(outer, { x: inner.x + inner.width, y: inner.y + inner.height });

// The nodes by id, made once for a pass over them (not a find per node).
type Lookup = ReadonlyMap<string, StyledNode>;
export const nodeLookup = (nodes: readonly StyledNode[]): Lookup =>
  new Map(nodes.map((node) => [node.id, node]));

const DIAGRAMS = new Set(["sequence", "mindmap", "datamodel"]);

// What a container may hold: blocks and containers — not lines (they belong
// to what holds both their ends), stickers, sheets or diagrams.
export function containable(node: StyledNode): boolean {
  return (
    node.type !== "line" &&
    node.type !== "sticker" &&
    node.type !== "frame" &&
    !DIAGRAMS.has(node.type)
  );
}

// How many containers deep a node is: the containers it is in, itself too.
export function containerDepth(byId: Lookup, tree: FrameTree, id: string): number {
  let depth = byId.get(id)?.type === "container" ? 1 : 0;
  for (const up of ancestors(tree, id)) if (byId.get(up)?.type === "container") depth++;
  return depth;
}

// The most containers stacked in a node's branch (itself and what it holds).
function branchDepth(byId: Lookup, tree: FrameTree, id: string): number {
  const own = byId.get(id)?.type === "container" ? 1 : 0;
  let inner = 0;
  for (const child of tree.children.get(id) ?? []) {
    inner = Math.max(inner, branchDepth(byId, tree, child));
  }
  return own + inner;
}

// Whether `ids` may go into `parent` (null: the page): a frame or a
// container, not among them or inside them; a frame stands on the page
// only, a diagram on a sheet; four containers deep at most.
export function canContain(
  byId: Lookup,
  tree: FrameTree,
  parent: string | null,
  ids: readonly string[],
): boolean {
  const moving = ids.flatMap((id) => byId.get(id) ?? []);
  if (!parent) return true;
  const holder = byId.get(parent);
  if (!holder || (holder.type !== "frame" && holder.type !== "container")) return false;
  if (moving.some((node) => node.type === "frame")) return false;
  if (holder.type === "container" && moving.some((node) => DIAGRAMS.has(node.type))) return false;
  if (ids.includes(parent) || ancestors(tree, parent).some((up) => ids.includes(up))) return false;
  const depth = containerDepth(byId, tree, parent);
  return ids.every((id) => depth + branchDepth(byId, tree, id) <= MAX_CONTAINER_DEPTH);
}

// Where something at `point` lands: the innermost (then topmost) frame or
// container holding the point, visible there and able to take `moving` (a
// moved block is tested by its centre). `exclude` and what is inside it
// are left out.
export function holderAt(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  point: Point,
  exclude: ReadonlySet<string> = new Set(),
  moving: readonly string[] = [],
): string | null {
  const byId = nodeLookup(nodes);
  const banned = new Set([...exclude, ...descendants(tree, exclude)]);
  // A frame that clips hides what is outside it.
  const visible = (id: string) =>
    ancestors(tree, id).every((up) => {
      const frame = byId.get(up);
      return frame?.type !== "frame" || frame.clip === false || boxContains(frame, point);
    });
  const order = drawOrder(nodes, tree);
  for (let i = order.length - 1; i >= 0; i--) {
    const node = order[i];
    if (!node || (node.type !== "container" && node.type !== "frame") || banned.has(node.id))
      continue;
    if (boxContains(node, point) && visible(node.id) && canContain(byId, tree, node.id, moving))
      return node.id;
  }
  return null;
}

// Where a copy goes: the holder its original is in while the copy's centre
// lies in it, else the nearest holder round that one holding it (a copy
// dragged off a row stays in the rows' container); null: the page.
export function copyHolder(
  byId: Lookup,
  tree: FrameTree,
  parent: string,
  centre: Point,
  id: string,
): string | null {
  for (let at: string | undefined = parent; at; at = tree.parent.get(at)) {
    const holder = byId.get(at);
    if (
      holder &&
      (holder.type === "frame" || holder.type === "container") &&
      boxContains(holder, centre) &&
      canContain(byId, tree, at, [id])
    ) {
      return at;
    }
  }
  return null;
}

const snapDown = (value: number) => Math.floor(value / GRID) * GRID;
const snapUp = (value: number) => Math.ceil(value / GRID) * GRID;

// A new container round these nodes: their box with room for the name above
// and padding round them, on the grid (at least 160 × 112).
export function containerBounds(nodes: readonly StyledNode[]): Box | null {
  if (nodes.length === 0) return null;
  const boxes = nodes.map(nodeBounds);
  const x = snapDown(Math.min(...boxes.map((box) => box.x)) - CONTAINER_PADDING);
  const y = snapDown(Math.min(...boxes.map((box) => box.y)) - CONTAINER_HEADER);
  const right = snapUp(Math.max(...boxes.map((box) => box.x + box.width)) + CONTAINER_PADDING);
  const bottom = snapUp(Math.max(...boxes.map((box) => box.y + box.height)) + CONTAINER_PADDING);
  return { x, y, width: Math.max(160, right - x), height: Math.max(112, bottom - y) };
}

// What a container drawn over `box` takes in («Захватить блоки»): the
// blocks and containers on its level lying in it whole, as long as they
// stay within four containers.
export function capturedChildren(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  box: Box,
  parent: string | null,
): string[] {
  const byId = nodeLookup(nodes);
  const depth = parent ? containerDepth(byId, tree, parent) : 0;
  return nodes
    .filter(
      (node) =>
        containable(node) &&
        (tree.parent.get(node.id) ?? null) === parent &&
        whollyInside(box, nodeBounds(node)) &&
        depth + 1 + branchDepth(byId, tree, node.id) <= MAX_CONTAINER_DEPTH,
    )
    .map((node) => node.id);
}

// «В контейнер» (⌘/Ctrl+Alt+G) for the selection: the outermost blocks and
// containers in it, the holder they share (the new container goes there —
// inside their container when they are in one) and its box; a notice when
// they cannot go together.
export type WrapPlan =
  | { members: string[]; parent: string | null; box: Box }
  | { notice: string }
  | null;

export function wrapPlan(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  ids: readonly string[],
): WrapPlan {
  const byId = nodeLookup(nodes);
  const members = outermost(tree, ids).filter((id) => {
    const node = byId.get(id);
    return node !== undefined && containable(node);
  });
  if (members.length === 0) return null;
  const parents = new Set(members.map((id) => tree.parent.get(id) ?? null));
  if (parents.size > 1) return { notice: "В контейнер можно собрать элементы одного уровня" };
  const parent = tree.parent.get(members[0] as string) ?? null;
  const depth = parent ? containerDepth(byId, tree, parent) : 0;
  const deepest = Math.max(...members.map((id) => branchDepth(byId, tree, id)));
  if (depth + 1 + deepest > MAX_CONTAINER_DEPTH) {
    return { notice: "Контейнеры можно вкладывать до четырёх уровней" };
  }
  const box = containerBounds(members.flatMap((id) => byId.get(id) ?? []));
  return box && { members, parent, box };
}

// A new child container's box in `parent`, on the grid: under its last
// child for rows (the parent grows by it: `grow`), the free room's upper
// half otherwise (a treemap places it itself). Null when it would be five
// deep.
export function childContainerBox(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  parent: StyledNode & ShapeNode,
): { box: Box; grow: number } | null {
  const byId = nodeLookup(nodes);
  if (containerDepth(byId, tree, parent.id) >= MAX_CONTAINER_DEPTH) return null;
  const settings = parseContainer(parent.container);
  if (settings.layout === "rows") {
    // A lane across the whole table, under the last one.
    const rows = containerRows(nodes, tree, parent.id);
    const height = GRID * 7;
    return {
      box: {
        x: parent.x,
        y: rows.length > 0 ? parent.y + parent.height : parent.y + ROWS_HEADER,
        width: parent.width,
        height,
      },
      grow: rows.length > 0 ? height : 0,
    };
  }
  const x = snapUp(parent.x + CONTAINER_PADDING);
  const width = Math.max(160, snapDown(parent.x + parent.width - CONTAINER_PADDING) - x);
  return {
    box: {
      x,
      y: snapUp(parent.y + CONTAINER_HEADER),
      width,
      height: Math.max(112, snapDown((parent.height - CONTAINER_HEADER - CONTAINER_PADDING) / 2)),
    },
    grow: 0,
  };
}

// The weight of each child container in a treemap: the blocks inside it,
// the links touching them, or its own weight («Вручную»).
export function treemapWeights(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  children: readonly (StyledNode & ShapeNode)[],
  mode: ContainerSettings["treemapWeight"],
): number[] {
  if (mode === "manual") return children.map((child) => parseContainer(child.container).weight);
  const byId = nodeLookup(nodes);
  const insides = children.map((child) => descendants(tree, [child.id]));
  if (mode === "blocks") {
    return insides.map(
      (inside) =>
        [...inside].filter((id) => {
          const node = byId.get(id);
          return node !== undefined && containable(node) && node.type !== "container";
        }).length,
    );
  }
  const weights = children.map(() => 0);
  for (const node of nodes) {
    if (node.type !== "line") continue;
    const ends = [node.startBinding?.nodeId, node.endBinding?.nodeId];
    insides.forEach((inside, i) => {
      if (ends.some((end) => end !== undefined && inside.has(end)))
        weights[i] = (weights[i] ?? 0) + 1;
    });
  }
  return weights;
}

// One child container's weight in its parent's treemap measure.
export function containerWeight(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  id: string,
  mode: ContainerSettings["treemapWeight"],
): number {
  const node = nodes.find((item) => item.id === id);
  if (node?.type !== "container") return mode === "manual" ? 1 : 0;
  return treemapWeights(nodes, tree, [node], mode)[0] ?? 0;
}

// The child containers of a container, in its tree's (z-) order.
function childContainers(byId: Lookup, tree: FrameTree, id: string): (StyledNode & ShapeNode)[] {
  return (tree.children.get(id) ?? []).flatMap((child) => {
    const node = byId.get(child);
    return node?.type === "container" ? [node] : [];
  });
}

// A «Ряды» container's rows, top to bottom: its child containers by their
// y (those level by their z-order).
export function containerRows(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  id: string,
): (StyledNode & ShapeNode)[] {
  const rows = childContainers(nodeLookup(nodes), tree, id);
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => a.row.y - b.row.y || a.index - b.index)
    .map(({ row }) => row);
}

// The caption weights of every treemap child whose parent shows them.
export function containerCaptionWeights(
  nodes: readonly StyledNode[],
  tree: FrameTree,
): Map<string, number> {
  const byId = nodeLookup(nodes);
  const weights = new Map<string, number>();
  for (const node of nodes) {
    if (node.type !== "container") continue;
    const settings = parseContainer(node.container);
    if (settings.layout !== "treemap" || !settings.showWeight) continue;
    const children = childContainers(byId, tree, node.id);
    treemapWeights(nodes, tree, children, settings.treemapWeight).forEach((weight, i) => {
      weights.set((children[i] as StyledNode).id, weight);
    });
  }
  return weights;
}

// The panel's caption under «Контейнер»: «DMZ · зона безопасности»,
// «Платформа данных · тримап», «Оплата · ряды», or the name alone.
export function containerHeading(name: string, settings: ContainerSettings): string {
  const title = containerCaption(name);
  if (settings.zone !== "none") return `${title} · зона безопасности`;
  if (settings.layout === "treemap") return `${title} · тримап`;
  return settings.layout === "rows" ? `${title} · ряды` : title;
}

// «Ingest · 6»: a container's name (its first line) and its weight.
export function containerCaption(name: string, weight?: number): string {
  const title = name.trim().split("\n")[0] || "Контейнер";
  return weight === undefined ? title : `${title} · ${weight}`;
}

// A container's name stands this far in from its top (or bottom) edge.
export const CAPTION_INSET = 7;

// Free containers whose name goes to the bottom-left corner (the design's
// 6.1–6.4, «Поиск и CRM»): two links or more reach their blocks from
// outside, all of them coming down onto the blocks' tops — the top band is
// where they arrive. A link's way in is taken from the other end's block
// centre (its point when loose) to the block's centre, so it is the same
// whatever route the link takes (bundled or not: bundle.ts keeps its lanes
// off the name with the same rule).
export function captionsBelow(nodes: readonly StyledNode[], tree: FrameTree): Set<string> {
  const byId = nodeLookup(nodes);
  const below = new Set<string>();
  // Each free container's ways in: from above, or not.
  const ways = new Map<string, { above: number; other: number }>();
  const holder = (id: string): (StyledNode & ShapeNode) | null => {
    const up = tree.parent.get(id);
    const node = up ? byId.get(up) : undefined;
    if (node?.type !== "container") return null;
    const settings = parseContainer(node.container);
    if (settings.zone !== "none" || settings.layout !== "free" || !settings.cornerLabel)
      return null;
    const outer = tree.parent.get(node.id);
    const parent = outer ? byId.get(outer) : undefined;
    // A tile or a lane is laid out by its parent, its name with it.
    if (parent?.type === "container" && parseContainer(parent.container).layout !== "free") {
      return null;
    }
    return node;
  };
  const centre = (node: StyledNode): Point | null =>
    node.type === "line" ? null : { x: node.x + node.width / 2, y: node.y + node.height / 2 };
  for (const line of nodes) {
    if (line.type !== "line") continue;
    const ends = [
      { binding: line.startBinding, point: { x: line.x1, y: line.y1 } },
      { binding: line.endBinding, point: { x: line.x2, y: line.y2 } },
    ];
    ends.forEach((end, i) => {
      const block = end.binding ? byId.get(end.binding.nodeId) : undefined;
      if (!block || block.type === "line" || block.type === "container") return;
      const box = holder(block.id);
      if (!box) return;
      const other = ends[1 - i] as (typeof ends)[number];
      const from = other.binding ? byId.get(other.binding.nodeId) : undefined;
      const p = from ? centre(from) : other.point;
      if (!p || (from && ancestors(tree, from.id).includes(box.id))) return;
      // Out from the block's centre towards the other end: through its top?
      const dx = p.x - (block.x + block.width / 2);
      const dy = p.y - (block.y + block.height / 2);
      const top = dy < 0 && Math.abs(dx) * block.height <= -dy * block.width;
      const way = ways.get(box.id) ?? { above: 0, other: 0 };
      if (top) way.above++;
      else way.other++;
      ways.set(box.id, way);
    });
  }
  for (const [id, way] of ways) if (way.above >= 2 && way.other === 0) below.add(id);
  return below;
}

// Where a container's name is drawn (render.ts drawContainerTag), estimated
// without measuring text — 0.62 em a letter, 12px 600, a little wide on
// purpose —: a zone's tag over its top edge, a «Ряды» title in its band,
// else its top-left corner, cut to the container's width; null when it shows
// none (what routes keep clear of: bundle.ts).
export function containerTagBox(node: StyledNode, below = false): Box | null {
  if (node.type !== "container") return null;
  const settings = parseContainer(node.container);
  const text = containerCaption(node.text ?? "").length * 12 * 0.62;
  if (settings.zone !== "none") {
    return {
      x: node.x + 12,
      y: node.y - 10,
      width: Math.min(text + 33, node.width - 12),
      height: 20,
    };
  }
  if (!settings.cornerLabel) return null;
  const top =
    settings.layout === "rows"
      ? node.y + (ROWS_HEADER - 16) / 2
      : below
        ? node.y + node.height - CAPTION_INSET - 16
        : node.y + CAPTION_INSET;
  return {
    x: node.x + 10,
    y: top,
    width: Math.min(text, Math.max(24, node.width - 20)),
    height: 16,
  };
}

// What a layout writes: a box, or a line's ends and bends.
export type ContainerGeometryPatch = Partial<Box> &
  Partial<Pick<LineNode, "x1" | "y1" | "x2" | "y2" | "points">>;

const sameValue = (a: unknown, b: unknown) =>
  a === b || (typeof a === "object" && JSON.stringify(a) === JSON.stringify(b));

// The laid-out containers a change touches, to be laid out again: those
// holding (or being) a changed node — in the tree as it is now and as it
// was (`before`: a node that left, or was deleted, leaves its old holders
// to settle) —, and the laid-out containers inside them (moved or resized
// by their parents' layout). An open page changes nothing, so it settles
// nothing (no write, no «Сохранено» on a mere open).
export function layoutsTouched(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  changed: Iterable<string>,
  before?: FrameTree,
): Set<string> {
  const byId = nodeLookup(nodes);
  const laidOut = (id: string) => {
    const node = byId.get(id);
    return node?.type === "container" && parseContainer(node.container).layout !== "free";
  };
  const touched = new Set<string>();
  for (const id of changed) {
    for (const at of [id, ...ancestors(tree, id), ...(before ? ancestors(before, id) : [])]) {
      if (laidOut(at)) touched.add(at);
    }
  }
  for (const id of descendants(tree, [...touched])) if (laidOut(id)) touched.add(id);
  return touched;
}

// How far a container's content reaches from its corner (its padding
// added), so a tile is never laid out narrower or lower than what it holds.
function contentExtent(
  current: ReadonlyMap<string, StyledNode>,
  tree: FrameTree,
  kid: StyledNode & ShapeNode,
): { width: number; height: number } {
  let width = 0;
  let height = 0;
  for (const id of descendants(tree, [kid.id])) {
    const node = current.get(id);
    if (!node || node.type === "line") continue;
    const box = nodeBounds(node);
    width = Math.max(width, box.x + box.width - kid.x + CONTAINER_PADDING);
    height = Math.max(height, box.y + box.height - kid.y + CONTAINER_PADDING);
  }
  return { width, height };
}

// What makes the «Ряды» and «Тримап» containers true in the document: per
// node, the fields to write. Outer containers first, so inner ones are laid
// out where their parents put them; a child moved by a layout takes its
// content along (blocks, lines, the stickers and callouts attached to
// them). `order`: a container's rows in a new order (moving a row up or
// down). `scope`: only these containers (`layoutsTouched`), else every one.
// Empty when everything is in place — so writing the patches and asking
// again gives none.
//
// Rows: a table of lanes under the title band (`ROWS_HEADER`), edge to edge
// across the whole width, each as tall as it is (at least
// `MIN_ROW_HEIGHT`); the last one takes the rest. A treemap: tiles by
// weight, each with room for its name and never smaller than what it holds
// (the treemap grows instead). A container grows when its children need
// more room.
export function containerLayoutPatches(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  order: ReadonlyMap<string, readonly string[]> = new Map(),
  scope?: ReadonlySet<string>,
): Map<string, ContainerGeometryPatch> {
  const laidOut = nodes.filter(
    (node): node is StyledNode & ShapeNode =>
      node.type === "container" &&
      parseContainer(node.container).layout !== "free" &&
      (!scope || scope.has(node.id)),
  );
  const patches = new Map<string, ContainerGeometryPatch>();
  if (laidOut.length === 0) return patches;
  const current = new Map(nodes.map((node) => [node.id, node]));
  const index = new Map(nodes.map((node, i) => [node.id, i]));
  const write = (id: string, patch: ContainerGeometryPatch) => {
    const node = current.get(id);
    if (!node) return;
    const fields = node as unknown as Record<string, unknown>;
    const changed = Object.fromEntries(
      Object.entries(patch).filter(([key, value]) => !sameValue(fields[key], value)),
    );
    if (Object.keys(changed).length === 0) return;
    current.set(id, { ...node, ...changed } as StyledNode);
    patches.set(id, { ...patches.get(id), ...changed });
  };
  // Stickers and callouts go with the element they are attached to.
  const attachedTo = new Map<string, string[]>();
  for (const node of nodes) {
    const to =
      node.type === "sticker"
        ? node.note?.attached
        : node.type === "callout"
          ? node.callout?.target
          : undefined;
    if (to) attachedTo.set(to, [...(attachedTo.get(to) ?? []), node.id]);
  }
  const translate = (id: string, dx: number, dy: number) => {
    const inside = descendants(tree, [id]);
    for (const moved of [id, ...inside]) {
      for (const attached of attachedTo.get(moved) ?? []) inside.add(attached);
    }
    for (const moved of inside) {
      const node = current.get(moved);
      if (!node) continue;
      if (node.type === "line") {
        write(moved, {
          x1: node.x1 + dx,
          y1: node.y1 + dy,
          x2: node.x2 + dx,
          y2: node.y2 + dy,
          ...(node.points &&
            node.style.routing !== "orthogonal" && {
              points: node.points.map((point) => ({ x: point.x + dx, y: point.y + dy })),
            }),
        });
      } else {
        write(moved, { x: node.x + dx, y: node.y + dy });
      }
    }
  };
  const depth = (id: string) => ancestors(tree, id).length;
  for (const { id } of [...laidOut].sort((a, b) => depth(a.id) - depth(b.id))) {
    const node = current.get(id);
    if (node?.type !== "container") continue;
    const settings = parseContainer(node.container);
    const kids = (tree.children.get(id) ?? []).flatMap((child) => {
      const kid = current.get(child);
      return kid?.type === "container" ? [kid] : [];
    });
    if (kids.length === 0) continue;
    let rects: { id: string; x: number; y: number; width: number; height: number }[];
    if (settings.layout === "rows") {
      const area = {
        x: node.x,
        y: node.y + ROWS_HEADER,
        width: Math.max(MIN_CONTAINER_WIDTH, node.width),
        height: Math.max(0, node.height - ROWS_HEADER),
      };
      const wanted = order.get(id);
      const rows = wanted
        ? wanted.flatMap((row) => kids.filter((kid) => kid.id === row))
        : [...kids].sort((a, b) => a.y - b.y || (index.get(a.id) ?? 0) - (index.get(b.id) ?? 0));
      const heights = rows.map((row) => Math.max(MIN_ROW_HEIGHT, Math.round(row.height)));
      const above = heights.slice(0, -1).reduce((sum, height) => sum + height, 0);
      area.height = Math.max(area.height, above + MIN_ROW_HEIGHT);
      heights[heights.length - 1] = area.height - above;
      rects = rowsLayout(
        area,
        rows.map((row, i) => ({ id: row.id, height: heights[i] as number })),
        0,
      );
      write(id, { width: area.width, height: Math.max(node.height, area.height + ROWS_HEADER) });
    } else {
      const area = {
        x: node.x + CONTAINER_PADDING,
        y: node.y + CONTAINER_HEADER,
        width: Math.max(MIN_CONTAINER_WIDTH, node.width - CONTAINER_PADDING * 2),
        height: Math.max(0, node.height - CONTAINER_HEADER - CONTAINER_PADDING),
      };
      const weights = treemapWeights([...current.values()], tree, kids, settings.treemapWeight);
      const min = { width: MIN_CONTAINER_WIDTH, height: MIN_ROW_HEIGHT };
      const needed = Math.ceil(
        (kids.length * (min.width + CONTAINER_GAP) * (min.height + CONTAINER_GAP)) /
          (area.width + CONTAINER_GAP),
      );
      area.height = Math.max(area.height, needed);
      const items = kids.map((kid, i) => ({ id: kid.id, weight: weights[i] ?? 0 }));
      rects = treemapLayout(area, items, { gap: CONTAINER_GAP, minSize: min });
      // A tile too small for its name gets more room: every tile's minimum
      // grows until the smallest can show it (a few tries at most).
      let minHeight = min.height;
      for (let attempt = 0; attempt < 8; attempt++) {
        const shortage = Math.max(
          ...rects.map((rect) =>
            Math.max(
              80 / Math.max(1, rect.width),
              32 / Math.max(1, rect.height),
              (min.width * min.height) / Math.max(1, rect.width * rect.height),
            ),
          ),
        );
        if (shortage <= 1) break;
        minHeight = Math.ceil((minHeight + CONTAINER_GAP) * shortage) - CONTAINER_GAP;
        rects = treemapLayout(area, items, {
          gap: CONTAINER_GAP,
          minSize: { width: min.width, height: minHeight },
        });
      }
      // A tile narrower or lower than what it holds: the treemap grows by
      // the worst shortfall on that axis and is laid out again, until every
      // tile holds its content (a few tries at most).
      const extents = new Map(kids.map((kid) => [kid.id, contentExtent(current, tree, kid)]));
      for (let attempt = 0; attempt < 8; attempt++) {
        let wide = 1;
        let tall = 1;
        for (const rect of rects) {
          const extent = extents.get(rect.id);
          if (!extent) continue;
          wide = Math.max(wide, extent.width / Math.max(1, rect.width));
          tall = Math.max(tall, extent.height / Math.max(1, rect.height));
        }
        if (wide <= 1 && tall <= 1) break;
        area.width = Math.ceil((area.width + CONTAINER_GAP) * wide) - CONTAINER_GAP;
        area.height = Math.ceil((area.height + CONTAINER_GAP) * tall) - CONTAINER_GAP;
        rects = treemapLayout(area, items, {
          gap: CONTAINER_GAP,
          minSize: { width: min.width, height: minHeight },
        });
      }
      write(id, {
        width: area.width + CONTAINER_PADDING * 2,
        height: Math.max(node.height, area.height + CONTAINER_HEADER + CONTAINER_PADDING),
      });
    }
    for (const rect of rects) {
      const kid = current.get(rect.id);
      if (!kid || kid.type === "line") continue;
      const dx = rect.x - kid.x;
      const dy = rect.y - kid.y;
      if (dx !== 0 || dy !== 0) translate(rect.id, dx, dy);
      write(rect.id, { x: rect.x, y: rect.y, width: rect.width, height: rect.height });
    }
  }
  return patches;
}

// The rows of `id` with `row` moved one place up (-1) or down (1): what
// to write (the rows swap places with their content), or null at an end.
export function moveRowPatches(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  id: string,
  row: string,
  by: -1 | 1,
): Map<string, ContainerGeometryPatch> | null {
  const rows = containerRows(nodes, tree, id).map((node) => node.id);
  const at = rows.indexOf(row);
  const other = at + by;
  if (at === -1 || other < 0 || other >= rows.length) return null;
  [rows[at], rows[other]] = [rows[other] as string, rows[at] as string];
  return containerLayoutPatches(nodes, tree, new Map([[id, rows]]));
}

// The row of a selected «Ряды» container (or of the container a selected
// row is in) whose far edge is within `reach` of `p`: pulling it sets the
// row's height. Null when none is.
export function rowEdgeAt(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  selected: string,
  p: Point,
  reach: number,
): { rows: StyledNode & ShapeNode; row: StyledNode & ShapeNode } | null {
  const byId = nodeLookup(nodes);
  const node = byId.get(selected);
  const up = tree.parent.get(selected);
  const holder =
    node?.type === "container" && parseContainer(node.container).layout === "rows"
      ? node
      : up
        ? byId.get(up)
        : undefined;
  if (holder?.type !== "container" || parseContainer(holder.container).layout !== "rows") {
    return null;
  }
  for (const row of containerRows(nodes, tree, holder.id)) {
    const bottom = row.y + row.height;
    if (Math.abs(p.y - bottom) <= reach && p.x >= row.x && p.x <= row.x + row.width) {
      return { rows: holder, row };
    }
  }
  return null;
}

// A row's far edge pulled to `y` (on the grid): the row's new height (at
// least `MIN_ROW_HEIGHT`) and its container's, which grows or shrinks by
// the change — the rows after it keep their heights and move with it.
export function resizeRow(rows: Box, row: Box, y: number): { row: number; rows: number } {
  const height = Math.max(MIN_ROW_HEIGHT, Math.round(y - row.y));
  return { row: height, rows: rows.height + height - row.height };
}

// The protocol pill (and lock) on a line where it crosses an encrypted
// container's boundary.
export interface BoundaryMark extends Point {
  label: string;
  lock?: boolean;
}

// Strictly inside a box (a start on its edge is out).
const insideBox = (box: Box, p: Point) =>
  p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height;

// The pills of the lines crossing encrypted containers' boundaries, nested
// ones too: where they go in (or out, when they only leave).
export function containerBoundaryMarks(nodes: readonly StyledNode[]): Map<string, BoundaryMark[]> {
  const marks = new Map<string, BoundaryMark[]>();
  const encrypted = nodes.flatMap((node) => {
    if (node.type !== "container") return [];
    const { encryption } = parseContainer(node.container);
    return encryption.on ? [{ box: nodeBounds(node), encryption }] : [];
  });
  if (encrypted.length === 0) return marks;
  for (const node of nodes) {
    if (node.type !== "line") continue;
    const path = linePath(node);
    // «Шифрование на входе»: a pill where the line goes into an encrypted
    // container (its first crossing, from a start outside), none where it
    // comes out of another on the way (the design's 4.1: Nginx → API shows
    // mTLS only); a line that only leaves still gets one there.
    const start = path[0];
    const ways = encrypted.flatMap(({ box, encryption }) => {
      const [first] = boundaryCrossings(path, box);
      if (!first) return [];
      const mark = { ...first, label: encryption.protocol, lock: encryption.lockMarks };
      return [{ mark, into: !(start && insideBox(box, start)) }];
    });
    // A line only leaving encrypted containers still gets its pill there.
    const into = ways.filter((way) => way.into);
    const hits = (into.length > 0 ? into : ways).map((way) => way.mark);
    if (hits.length) marks.set(node.id, hits);
  }
  return marks;
}

// A line whose label is the protocol its pills already show («TLS» on a
// line with a TLS pill): the pill says it, the label is not drawn again
// (the design's 4.1 draws the one pill).
export function labelInMarks(
  text: string,
  marks: readonly BoundaryMark[] | null | undefined,
): boolean {
  const words = text.trim().toLowerCase();
  return words !== "" && !!marks?.some((mark) => mark.label.trim().toLowerCase() === words);
}

// How many lines cross a box's edge.
export function containerCrossingCount(nodes: readonly StyledNode[], box: Box): number {
  return nodes.filter(
    (node) => node.type === "line" && boundaryCrossings(linePath(node), box).length > 0,
  ).length;
}

// What the panel shows for a selected container.
export interface ContainerInfo {
  settings: ContainerSettings;
  // Blocks and containers right inside it.
  children: number;
  // Lines crossing its boundary (counted for a zone).
  crossings: number;
  // One more container fits inside it (four deep at most).
  canNest: boolean;
  // Its rows top to bottom («Ряды»): names and how much each holds.
  rows: { id: string; name: string; count: number }[];
  // The container it is in, when that one lays it out: how, by what weight
  // (its own is set in its panel with «Вручную»), and its row's place.
  laidOut: {
    layout: "rows" | "treemap";
    weight: ContainerSettings["treemapWeight"];
    row: number;
    rows: number;
  } | null;
}

export function containerInfo(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  id: string,
  crossings: number,
): ContainerInfo {
  const byId = nodeLookup(nodes);
  const node = byId.get(id);
  const settings = parseContainer(node?.type === "container" ? node.container : null);
  const held = (holder: string) =>
    (tree.children.get(holder) ?? []).filter((child) => byId.get(child)?.type !== "line").length;
  const up = tree.parent.get(id);
  const parent = up ? byId.get(up) : undefined;
  const outer = parent?.type === "container" ? parseContainer(parent.container) : null;
  const siblings = outer?.layout === "rows" && up ? containerRows(nodes, tree, up) : [];
  return {
    settings,
    children: held(id),
    crossings,
    canNest: containerDepth(byId, tree, id) < MAX_CONTAINER_DEPTH,
    rows:
      settings.layout === "rows"
        ? containerRows(nodes, tree, id).map((row) => ({
            id: row.id,
            name: containerCaption(row.text),
            count: held(row.id),
          }))
        : [],
    laidOut:
      outer && outer.layout !== "free"
        ? {
            layout: outer.layout,
            weight: outer.treemapWeight,
            row: siblings.findIndex((row) => row.id === id),
            rows: siblings.length,
          }
        : null,
  };
}

// Whether a node's box is its container's layout's to set (a row, a tile):
// it has no handles of its own.
export function laidOutChild(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  node: StyledNode,
): boolean {
  if (node.type !== "container") return false;
  const up = tree.parent.get(node.id);
  const parent = up ? nodes.find((other) => other.id === up) : undefined;
  return parent?.type === "container" && parseContainer(parent.container).layout !== "free";
}

// What a container's view draws besides its settings (render.ts): how its
// parent lays it out — a lane of a «Ряды» table (by its place: the lanes
// alternate tones) or a treemap tile —, its weight there («Ingest · 6»)
// and, for a treemap, how many blocks it holds («· 17 блоков»).
export interface ContainerDraw {
  weight?: number;
  blocks?: number;
  role?: "tile" | { row: number };
  // Its name in the bottom-left corner (captionsBelow).
  below?: boolean;
}

// What the canvas keeps about containers per document change (not per
// frame drawn): the lines' pills, what each container's view draws and how
// many lines cross each zone's boundary.
export interface ContainerScene {
  marks: Map<string, BoundaryMark[]>;
  draws: Map<string, ContainerDraw>;
  crossings: Map<string, number>;
}

export function containerScene(nodes: readonly StyledNode[], tree: FrameTree): ContainerScene {
  const byId = nodeLookup(nodes);
  const crossings = new Map<string, number>();
  const draws = new Map<string, ContainerDraw>();
  const draw = (id: string, patch: ContainerDraw) => draws.set(id, { ...draws.get(id), ...patch });
  for (const node of nodes) {
    if (node.type !== "container") continue;
    const settings = parseContainer(node.container);
    if (settings.zone !== "none") crossings.set(node.id, containerCrossingCount(nodes, node));
    if (settings.layout === "rows") {
      containerRows(nodes, tree, node.id).forEach((row, i) => {
        draw(row.id, { role: { row: i } });
      });
    } else if (settings.layout === "treemap") {
      for (const kid of childContainers(byId, tree, node.id)) draw(kid.id, { role: "tile" });
      const blocks = [...descendants(tree, [node.id])].filter((id) => {
        const inner = byId.get(id);
        return inner !== undefined && containable(inner) && inner.type !== "container";
      }).length;
      draw(node.id, { blocks });
    }
  }
  for (const [id, weight] of containerCaptionWeights(nodes, tree)) draw(id, { weight });
  for (const id of captionsBelow(nodes, tree)) draw(id, { below: true });
  return { marks: containerBoundaryMarks(nodes), draws, crossings };
}

// The lane of a «Ряды» table whose header column (its name on the left)
// holds `p`: pressed there, the lane is picked (inside it, a press reaches
// what it holds or starts a marquee). The innermost when tables nest.
export function rowHeaderAt(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  p: Point,
): (StyledNode & ShapeNode) | null {
  const byId = nodeLookup(nodes);
  let found: (StyledNode & ShapeNode) | null = null;
  for (const node of nodes) {
    if (node.type !== "container") continue;
    const up = tree.parent.get(node.id);
    const parent = up ? byId.get(up) : undefined;
    if (parent?.type !== "container" || parseContainer(parent.container).layout !== "rows") {
      continue;
    }
    const header = { x: node.x, y: node.y, width: ROW_LABEL_WIDTH, height: node.height };
    if (boxContains(header, p) && (!found || ancestors(tree, node.id).includes(found.id))) {
      found = node;
    }
  }
  return found;
}

// A new «Ряды» table at `at`, `width` wide, of `count` lanes `lane` tall:
// its box and its lanes' (the canvas' «Добавить дорожки»).
export function newLanes(
  at: Point,
  width: number,
  lane: number,
  count: number,
): { box: Box; rows: Box[] } {
  const rows = Array.from({ length: count }, (_, n) => ({
    x: at.x,
    y: at.y + ROWS_HEADER + n * lane,
    width,
    height: lane,
  }));
  return { box: { ...at, width, height: ROWS_HEADER + lane * count }, rows };
}

// The chip on a selected container with a zone: «DMZ · 3 связи пересекают».
export function zoneChipLabel(zone: string, crossings: number): string {
  const words = plural(crossings, ["связь пересекает", "связи пересекают", "связей пересекают"]);
  return `${zone} · ${crossings} ${words}`;
}
