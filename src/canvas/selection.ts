// Pure helpers for multi-selection, in world coordinates.
import {
  type Box,
  type CanvasNode,
  GRID,
  linePath,
  nodeBounds,
  normalizeBox,
  type Point,
  snap,
} from "./geometry";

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

// Nodes any part of which lies in the marquee (with ⌥/Alt held): a line by
// its path, anything else by its box. Containers — frames, zones, lanes —
// still only when they lie in it whole, so a marquee drawn inside one does
// not grab it.
export function nodesTouchingBox<T extends CanvasNode>(nodes: readonly T[], box: Box): T[] {
  const whole = new Set(nodesInBox(nodes, box));
  return nodes.filter((node) => {
    if (whole.has(node)) return true;
    if (
      node.type === "frame" ||
      node.type === "container" ||
      node.type === "zone" ||
      node.type === "lanes"
    )
      return false;
    if (node.type === "line") {
      const path = linePath(node);
      return path.some((a, i) => {
        const b = path[i + 1];
        return b !== undefined && segmentTouchesBox(a, b, box);
      });
    }
    return overlapsBox(nodeBounds(node), box);
  });
}

function overlapsBox(a: Box, b: Box): boolean {
  return (
    a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
  );
}

// Whether the segment a–b passes through the box (Liang–Barsky clipping).
function segmentTouchesBox(a: Point, b: Point, box: Box): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let from = 0;
  let to = 1;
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
      if (p < 0) from = Math.max(from, t);
      else to = Math.min(to, t);
      if (from > to) return false;
    }
  }
  return true;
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

// Drag delta for a group: the grabbed node snaps to the grid (`grid`: its
// step, 1 with snapping off) and everything else moves by the same amount,
// so the group keeps its exact layout.
export function groupDelta(grabbed: CanvasNode, dx: number, dy: number, grid = GRID): Point {
  const [x, y] = grabbed.type === "line" ? [grabbed.x1, grabbed.y1] : [grabbed.x, grabbed.y];
  return { x: snap(x + dx, grid) - x, y: snap(y + dy, grid) - y };
}

export function toggled(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];
}
