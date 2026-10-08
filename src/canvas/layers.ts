// The page outline for «Структура страницы» (pure): nodes as a tree by
// frame, topmost first (like Figma's layers), with display names.
import type { StyledNode } from "./doc";
import { type FrameTree, frameTree } from "./frames";
import { nodeBounds, type Point } from "./geometry";

export interface LayerRow {
  id: string;
  type: StyledNode["type"];
  name: string;
  depth: number;
  // Direct children (frames only).
  count: number;
}

const TYPE_NAMES: Record<StyledNode["type"], string> = {
  rect: "Прямоугольник",
  ellipse: "Эллипс",
  triangle: "Треугольник",
  frame: "Фрейм",
  line: "Линия",
};

// A node's name: the first line of its label, else its type.
export function layerName(node: StyledNode): string {
  return node.text.trim().split("\n")[0]?.trim() || TYPE_NAMES[node.type];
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

// Rows in display order: siblings topmost first, each frame followed by its
// content unless collapsed.
export function layerRows(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  collapsed: ReadonlySet<string> = new Set(),
): LayerRow[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const rows: LayerRow[] = [];
  const visit = (ids: readonly string[], depth: number) => {
    for (let i = ids.length - 1; i >= 0; i--) {
      const node = byId.get(ids[i] as string);
      if (!node) continue;
      const children = tree.children.get(node.id) ?? [];
      rows.push({
        id: node.id,
        type: node.type,
        name: layerName(node),
        depth,
        count: node.type === "frame" ? children.length : 0,
      });
      if (children.length > 0 && !collapsed.has(node.id)) {
        visit(children, depth + 1);
      }
    }
  };
  visit(
    nodes.filter((node) => !tree.parent.has(node.id)).map((node) => node.id),
    0,
  );
  return rows;
}
