// Containers hold ordinary canvas nodes without becoming printable sheets.
// Geometry stays in page coordinates, like frames, so moving/reparenting is lossless.
import type { StyledNode } from "./doc";
import { ancestors, descendants, drawOrder, type FrameTree, visibleAt } from "./frames";
import {
  type Box,
  type LineNode,
  linePath,
  nodeBounds,
  type Point,
  type ShapeNode,
} from "./geometry";
import { rowsLayout, treemapLayout } from "./treemap";
import { boundaryCrossings, ZONE_INFO, type ZoneKind } from "./zone";

export const MAX_CONTAINER_DEPTH = 4;
export const CONTAINER_HEADER = 40;
export const CONTAINER_PADDING = 16;
export interface ContainerSettings {
  layout: "free" | "rows" | "treemap";
  treemapWeight: "blocks" | "edges" | "manual";
  showWeight: boolean;
  weight: number;
  zone: "none" | ZoneKind;
  encryption: { on: boolean; protocol: "TLS" | "mTLS"; lockMarks: boolean };
  border: "solid" | "dashed" | "none";
  cornerLabel: boolean;
  color: string;
  fill: boolean;
}
export type ContainerPatch = Partial<Omit<ContainerSettings, "encryption">> & {
  encryption?: Partial<ContainerSettings["encryption"]>;
  name?: string;
};
const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
export function parseContainer(value: unknown): ContainerSettings {
  const raw = record(value);
  const encryption = record(raw.encryption);
  const zone =
    raw.zone === "dmz" || raw.zone === "internet" || raw.zone === "internal" ? raw.zone : "none";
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
    zone,
    encryption: {
      on: encryption.on === true,
      protocol: encryption.protocol === "mTLS" ? "mTLS" : "TLS",
      lockMarks: encryption.lockMarks !== false,
    },
    border: raw.border === "none" || raw.border === "dashed" ? raw.border : "solid",
    cornerLabel: raw.cornerLabel !== false,
    color:
      typeof raw.color === "string" && /^#[\da-f]{6}$/i.test(raw.color)
        ? raw.color
        : zone === "none"
          ? "#8b8494"
          : ZONE_INFO[zone].border,
    fill: raw.fill !== false,
  };
}
export function patchContainer(
  current: ContainerSettings,
  patch: ContainerPatch,
): ContainerSettings {
  const next = { ...current, ...patch, encryption: { ...current.encryption, ...patch.encryption } };
  // A zone changes its default colour; an explicit colour remains a user choice.
  if (patch.zone && !patch.color)
    next.color = patch.zone === "none" ? "#8b8494" : ZONE_INFO[patch.zone].border;
  return parseContainer(next);
}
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
export function containerDepth(nodes: readonly StyledNode[], tree: FrameTree, id: string): number {
  const containers = new Set(
    nodes.filter((node) => node.type === "container").map((node) => node.id),
  );
  return [id, ...ancestors(tree, id)].filter((up) => containers.has(up)).length;
}
export function canContain(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  parent: string | null,
  ids: readonly string[],
): boolean {
  if (!parent) return true;
  const holder = nodes.find((node) => node.id === parent);
  if (!holder || (holder.type !== "frame" && holder.type !== "container")) return false;
  const moving = new Set([...ids, ...descendants(tree, ids)]);
  if (moving.has(parent)) return false;
  // Sheets and diagrams remain children of a sheet (containers are for blocks).
  if (
    holder.type === "container" &&
    nodes.some(
      (node) =>
        ids.includes(node.id) &&
        (node.type === "frame" ||
          node.type === "sequence" ||
          node.type === "mindmap" ||
          node.type === "datamodel"),
    )
  )
    return false;
  const parentDepth = containerDepth(nodes, tree, parent);
  const branchDepth = (id: string, level: number): number => {
    const node = nodes.find((item) => item.id === id);
    const depth = level + (node?.type === "container" ? 1 : 0);
    return Math.max(
      depth,
      ...(tree.children.get(id) ?? []).map((child) => branchDepth(child, depth)),
    );
  };
  return ids.every((id) => parentDepth + branchDepth(id, 0) <= MAX_CONTAINER_DEPTH);
}
// Innermost visible eligible holder. A moved block is tested by its centre.
export function holderAt(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  point: Point,
  exclude: ReadonlySet<string> = new Set(),
  moving: readonly string[] = [],
): string | null {
  const banned = new Set([...exclude, ...descendants(tree, exclude)]);
  const order = drawOrder(nodes, tree);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (let i = order.length - 1; i >= 0; i--) {
    const node = order[i];
    if (!node || (node.type !== "container" && node.type !== "frame") || banned.has(node.id))
      continue;
    if (
      boxContains(node, point) &&
      visibleAt(byId, tree, node.id, point) &&
      canContain(nodes, tree, node.id, moving)
    )
      return node.id;
  }
  return null;
}
export function containerBounds(nodes: readonly StyledNode[]): Box | null {
  if (nodes.length === 0) return null;
  const boxes = nodes.map(nodeBounds);
  const x = Math.min(...boxes.map((box) => box.x)) - CONTAINER_PADDING;
  const y = Math.min(...boxes.map((box) => box.y)) - CONTAINER_HEADER;
  return {
    x,
    y,
    width: Math.max(
      160,
      Math.max(...boxes.map((box) => box.x + box.width)) - x + CONTAINER_PADDING,
    ),
    height: Math.max(
      112,
      Math.max(...boxes.map((box) => box.y + box.height)) - y + CONTAINER_PADDING,
    ),
  };
}
export function capturedChildren(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  box: Box,
  parent: string | null,
): string[] {
  return nodes
    .filter(
      (node) =>
        node.type !== "line" &&
        node.type !== "sticker" &&
        node.type !== "frame" &&
        node.type !== "sequence" &&
        node.type !== "mindmap" &&
        node.type !== "datamodel" &&
        (tree.parent.get(node.id) ?? null) === parent &&
        whollyInside(box, nodeBounds(node)),
    )
    .map((node) => node.id);
}
export function containerWeight(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  id: string,
  mode: ContainerSettings["treemapWeight"],
): number {
  const node = nodes.find((item) => item.id === id);
  if (mode === "manual")
    return node?.type === "container" ? parseContainer(node.container).weight : 1;
  const children = descendants(tree, [id]);
  if (mode === "edges")
    return nodes.filter(
      (item) =>
        item.type === "line" &&
        (children.has(item.startBinding?.nodeId ?? "") ||
          children.has(item.endBinding?.nodeId ?? "")),
    ).length;
  return nodes.filter(
    (item) =>
      children.has(item.id) &&
      item.type !== "line" &&
      item.type !== "container" &&
      item.type !== "frame" &&
      item.type !== "sticker",
  ).length;
}
// Deterministic layout patches. Descendants translate with each resized container;
// inner layouts are then recomputed from the outer layout in one pass.
export type ContainerGeometryPatch = Partial<Box> &
  Partial<Pick<LineNode, "x1" | "y1" | "x2" | "y2" | "points">>;

// Capture the geometry currently on screen before its automatic parent changes.
// Lines have no stored parent, but the frame tree includes those inside a holder.
export function containerGeometryPatches(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  roots: readonly string[],
): Map<string, ContainerGeometryPatch> {
  const included = new Set([...roots, ...descendants(tree, roots)]);
  return new Map(
    nodes
      .filter((node) => included.has(node.id))
      .map((node) => [
        node.id,
        node.type === "line"
          ? {
              x1: node.x1,
              y1: node.y1,
              x2: node.x2,
              y2: node.y2,
              ...(node.points && { points: node.points.map((point) => ({ ...point })) }),
            }
          : { x: node.x, y: node.y, width: node.width, height: node.height },
      ]),
  );
}

// The parent's weight mode controls both the areas and the child captions.
export function containerCaptionWeights(
  nodes: readonly StyledNode[],
  tree: FrameTree,
): Map<string, number> {
  const weights = new Map<string, number>();
  for (const node of nodes) {
    if (node.type !== "container") continue;
    const settings = parseContainer(node.container);
    if (settings.layout !== "treemap" || !settings.showWeight) continue;
    for (const id of tree.children.get(node.id) ?? []) {
      if (nodes.find((child) => child.id === id)?.type === "container")
        weights.set(id, containerWeight(nodes, tree, id, settings.treemapWeight));
    }
  }
  return weights;
}

export function containerCaption(name: string, weight?: number): string {
  const title = name.trim().split("\n")[0] || "Контейнер";
  return weight === undefined ? title : `${title} · ${weight}`;
}

export function containerLayoutPatches(
  nodes: readonly StyledNode[],
  tree: FrameTree,
): Map<string, ContainerGeometryPatch> {
  const current = new Map(nodes.map((node) => [node.id, node]));
  const patches = new Map<string, ContainerGeometryPatch>();
  const write = (id: string, patch: ContainerGeometryPatch) => {
    const node = current.get(id);
    if (!node) return;
    const changed = Object.entries(patch).some(
      ([key, value]) => (node as unknown as Record<string, unknown>)[key] !== value,
    );
    if (!changed) return;
    current.set(id, { ...node, ...patch });
    patches.set(id, { ...patches.get(id), ...patch });
  };
  for (const original of drawOrder(nodes, tree)) {
    const node = current.get(original.id);
    if (node?.type !== "container") continue;
    const settings = parseContainer(node.container);
    if (settings.layout === "free") continue;
    const children = (tree.children.get(node.id) ?? []).flatMap((id) => {
      const child = current.get(id);
      return child?.type === "container" ? [child] : [];
    });
    if (!children.length) continue;
    const box = {
      x: node.x + CONTAINER_PADDING,
      y: node.y + CONTAINER_HEADER,
      width: Math.max(1, node.width - CONTAINER_PADDING * 2),
      height: Math.max(1, node.height - CONTAINER_HEADER - CONTAINER_PADDING),
    };
    const gap = 8;
    // Even an empty group retains a legible header. Grow a too-small parent.
    const minWidth = 128;
    const minHeight = 56;
    if (box.width < minWidth) {
      box.width = minWidth;
      write(node.id, { width: minWidth + CONTAINER_PADDING * 2 });
    }
    const minAreaHeight =
      settings.layout === "rows"
        ? children.length * (minHeight + gap) - gap
        : Math.ceil((children.length * (minWidth + gap) * (minHeight + gap)) / (box.width + gap));
    if (box.height < minAreaHeight) {
      box.height = minAreaHeight;
      write(node.id, { height: box.height + CONTAINER_HEADER + CONTAINER_PADDING });
    }
    let rects =
      settings.layout === "rows"
        ? rowsLayout(
            box,
            children.map((child) => ({
              id: child.id,
              height: Math.max(
                minHeight,
                Math.floor((box.height - gap * (children.length - 1)) / children.length),
              ),
            })),
            gap,
          )
        : treemapLayout(
            box,
            children.map((child) => ({
              id: child.id,
              weight: containerWeight(nodes, tree, child.id, settings.treemapWeight),
            })),
            {
              gap,
              minSize: { width: minWidth, height: minHeight },
            },
          );
    // Reserve caption area only when a tile actually needs it. Using the
    // parent's entire height as every tile's minimum made ordinary weighted
    // treemaps split into equal areas. Very small/empty groups still get a
    // short readable caption rather than a narrow sliver.
    if (settings.layout === "treemap") {
      let minimumHeight = minHeight;
      for (let attempt = 0; attempt < 8; attempt++) {
        const shortage = Math.max(
          ...rects.map((rect) =>
            Math.max(
              80 / Math.max(1, rect.width),
              32 / Math.max(1, rect.height),
              (minWidth * minHeight) / Math.max(1, rect.width * rect.height),
            ),
          ),
        );
        if (shortage <= 1) break;
        minimumHeight = Math.ceil((minimumHeight + gap) * shortage) - gap;
        rects = treemapLayout(
          box,
          children.map((child) => ({
            id: child.id,
            weight: containerWeight(nodes, tree, child.id, settings.treemapWeight),
          })),
          { gap, minSize: { width: minWidth, height: minimumHeight } },
        );
      }
    }
    for (const rect of rects) {
      const child = current.get(rect.id);
      if (!child || child.type === "line") continue;
      const dx = rect.x - child.x,
        dy = rect.y - child.y;
      for (const id of descendants(tree, [rect.id])) {
        const nested = current.get(id);
        if (nested?.type === "line")
          write(id, {
            x1: nested.x1 + dx,
            y1: nested.y1 + dy,
            x2: nested.x2 + dx,
            y2: nested.y2 + dy,
            ...(nested.points && {
              points: nested.points.map((point) => ({ x: point.x + dx, y: point.y + dy })),
            }),
          });
        else if (nested) write(id, { x: nested.x + dx, y: nested.y + dy });
      }
      write(rect.id, { x: rect.x, y: rect.y, width: rect.width, height: rect.height });
    }
  }
  return patches;
}
export interface BoundaryMark extends Point {
  label: string;
  lock?: boolean;
}
export function containerBoundaryMarks(nodes: readonly StyledNode[]): Map<string, BoundaryMark[]> {
  const containers = nodes.filter(
    (node): node is StyledNode & ShapeNode =>
      node.type === "container" && parseContainer(node.container).encryption.on,
  );
  const marks = new Map<string, BoundaryMark[]>();
  for (const node of nodes) {
    if (node.type !== "line") continue;
    const hits = containers.flatMap((container) => {
      const encryption = parseContainer(container.container).encryption;
      return boundaryCrossings(linePath(node), container).map((point) => ({
        ...point,
        label: encryption.protocol,
        lock: encryption.lockMarks,
      }));
    });
    if (hits.length) marks.set(node.id, hits);
  }
  return marks;
}
export function containerCrossingCount(nodes: readonly StyledNode[], box: Box): number {
  return nodes.filter(
    (node) => node.type === "line" && boundaryCrossings(linePath(node), box).length > 0,
  ).length;
}
