// The page outline for «Структура страницы» (pure): nodes as a tree by
// frame, topmost first (like Figma's layers), with display names.
import type { StyledNode } from "./doc";
import { type FrameTree, frameTree } from "./frames";
import { type GroupRef, nodeBounds, type Point } from "./geometry";
import { chainOf, inContext } from "./groups";
import { type ShapeKind, shapeInfo } from "./shapes";

export interface LayerRow {
  // A node's id, or a group's (type "group").
  id: string;
  type: StyledNode["type"] | "group";
  name: string;
  depth: number;
  // Direct children (frames and groups).
  count: number;
  // The groups the row is inside here, outermost first.
  groups: string[];
  // Groups: every member node (at any depth).
  members?: string[];
  // Library shapes: which one (the row shows its outline).
  kind?: ShapeKind;
}

const TYPE_NAMES: Record<StyledNode["type"], string> = {
  rect: "Прямоугольник",
  ellipse: "Эллипс",
  triangle: "Треугольник",
  shape: "Фигура",
  frame: "Фрейм",
  line: "Линия",
};

// A node's name: the first line of its label, else its type.
export function layerName(node: StyledNode): string {
  return (
    node.text.trim().split("\n")[0]?.trim() ||
    (node.type === "shape" && node.kind ? shapeInfo(node.kind).name : TYPE_NAMES[node.type])
  );
}

// Lines attached to shapes take their ends from those shapes (centres are
// enough to tell which frame holds them), so no routing is needed here.
function withEnds(nodes: readonly StyledNode[]): StyledNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const centre = (id: string | undefined, fallback: Point): Point => {
    const node = id ? byId.get(id) : undefined;
    if (!node || node.type === "line") return fallback;
    const box = nodeBounds(node);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  return nodes.map((node) => {
    if (node.type !== "line") return node;
    const a = centre(node.startBinding?.nodeId, { x: node.x1, y: node.y1 });
    const b = centre(node.endBinding?.nodeId, { x: node.x2, y: node.y2 });
    return { ...node, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  });
}

export function pageTree(nodes: readonly StyledNode[]): FrameTree {
  return frameTree(withEnds(nodes));
}

// Siblings (topmost first) as the units shown at a level inside groups
// `path`: a group (at the place of its topmost member) or a node.
function unitsAt(
  ids: readonly string[],
  byId: ReadonlyMap<string, StyledNode>,
  path: readonly string[],
): ({ group: GroupRef; members: string[] } | { node: StyledNode })[] {
  const units: ({ group: GroupRef; members: string[] } | { node: StyledNode })[] = [];
  const groups = new Map<string, { group: GroupRef; members: string[] }>();
  for (let i = ids.length - 1; i >= 0; i--) {
    const node = byId.get(ids[i] as string);
    if (!node) continue;
    const chain = chainOf(node);
    const ref = inContext(chain, path) ? chain[path.length] : undefined;
    if (!ref) {
      units.push({ node });
      continue;
    }
    let unit = groups.get(ref.id);
    if (!unit) {
      unit = { group: ref, members: [] };
      groups.set(ref.id, unit);
      units.push(unit);
    }
    unit.members.push(node.id);
  }
  return units;
}

// Rows in display order: siblings topmost first, each frame followed by its
// content and each group by its members, unless collapsed.
export function layerRows(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  collapsed: ReadonlySet<string> = new Set(),
): LayerRow[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const rows: LayerRow[] = [];
  // `ids` bottom first, as in the z-order.
  const visit = (ids: readonly string[], depth: number, path: string[]) => {
    for (const unit of unitsAt(ids, byId, path)) {
      if ("group" in unit) {
        const inner = [...path, unit.group.id];
        const members = [...unit.members].reverse();
        const deep = nodes.filter((node) => chainOf(node).some((ref) => ref.id === unit.group.id));
        rows.push({
          id: unit.group.id,
          type: "group",
          name: unit.group.name,
          depth,
          count: unitsAt(members, byId, inner).length,
          groups: path,
          members: deep.map((node) => node.id),
        });
        if (!collapsed.has(unit.group.id)) {
          visit(members, depth + 1, inner);
        }
        continue;
      }
      const { node } = unit;
      const children = tree.children.get(node.id) ?? [];
      rows.push({
        id: node.id,
        type: node.type,
        name: layerName(node),
        depth,
        count: node.type === "frame" ? children.length : 0,
        groups: path,
        ...(node.type === "shape" && node.kind && { kind: node.kind }),
      });
      if (children.length > 0 && !collapsed.has(node.id)) {
        // A frame's content is grouped on its own (not with the frame).
        visit(children, depth + 1, []);
      }
    }
  };
  visit(
    nodes.filter((node) => !tree.parent.has(node.id)).map((node) => node.id),
    0,
    [],
  );
  return rows;
}
