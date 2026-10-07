// Pure helpers for multi-selection, in world coordinates.
import { type Box, type CanvasNode, nodeBounds, normalizeBox, type Point, snap } from "./geometry";

// The marquee box spanned by a drag (any direction).
export function marqueeBox(from: Point, to: Point): Box {
  return normalizeBox(from.x, from.y, to.x, to.y);
}

// Nodes lying entirely inside the marquee (draw.io style: a big background
// zone is not grabbed while selecting what sits on it).
export function nodesInBox<T extends CanvasNode>(nodes: readonly T[], box: Box): T[] {
  return nodes.filter((node) => {
    const b = nodeBounds(node);
    return (
      b.x >= box.x &&
      b.y >= box.y &&
      b.x + b.width <= box.x + box.width &&
      b.y + b.height <= box.y + box.height
    );
  });
}

export function unionBounds(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) {
    return null;
  }
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function translateNode<T extends CanvasNode>(node: T, dx: number, dy: number): T {
  return node.type === "line"
    ? {
        ...node,
        x1: node.x1 + dx,
        y1: node.y1 + dy,
        x2: node.x2 + dx,
        y2: node.y2 + dy,
        ...(node.points && { points: node.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) }),
      }
    : { ...node, x: node.x + dx, y: node.y + dy };
}

// Drag delta for a group: the grabbed node snaps to the grid and everything
// else moves by the same amount, so the group keeps its exact layout.
export function groupDelta(grabbed: CanvasNode, dx: number, dy: number): Point {
  const [x, y] = grabbed.type === "line" ? [grabbed.x1, grabbed.y1] : [grabbed.x, grabbed.y];
  return { x: snap(x + dx) - x, y: snap(y + dy) - y };
}

export function toggled(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];
}
