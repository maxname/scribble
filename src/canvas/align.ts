// Pure layout helpers for several selected nodes: align, distribute and
// scale them together. World px; results stay on the grid.
import {
  type Box,
  type BoxHandle,
  type CanvasNode,
  GRID,
  type Point,
  resizeBox,
  snap,
} from "./geometry";

export type AlignOp = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";

function union(boxes: readonly Box[]): Box {
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

// How far each box moves to line up with the others: on the common box's
// edge or centre line.
export function alignDeltas(boxes: readonly Box[], op: AlignOp): Point[] {
  if (boxes.length < 2) {
    return boxes.map(() => ({ x: 0, y: 0 }));
  }
  const all = union(boxes);
  return boxes.map((b) => {
    switch (op) {
      case "left":
        return { x: all.x - b.x, y: 0 };
      case "right":
        return { x: all.x + all.width - (b.x + b.width), y: 0 };
      case "hcenter":
        return { x: snap(all.x + all.width / 2 - b.width / 2) - b.x, y: 0 };
      case "top":
        return { x: 0, y: all.y - b.y };
      case "bottom":
        return { x: 0, y: all.y + all.height - (b.y + b.height) };
      default:
        return { x: 0, y: snap(all.y + all.height / 2 - b.height / 2) - b.y };
    }
  });
}

// How far each box moves so the gaps between neighbours along `axis` are
// equal; the first and the last stay where they are.
export function distributeDeltas(boxes: readonly Box[], axis: "x" | "y"): Point[] {
  const deltas = boxes.map(() => ({ x: 0, y: 0 }));
  if (boxes.length < 3) {
    return deltas;
  }
  const size = (b: Box) => (axis === "x" ? b.width : b.height);
  const order = boxes
    .map((box, index) => ({ box, index }))
    .sort((a, b) => a.box[axis] - b.box[axis] || a.index - b.index);
  const first = order[0] as { box: Box };
  const last = order[order.length - 1] as { box: Box };
  const span = last.box[axis] + size(last.box) - first.box[axis];
  const gap = (span - order.reduce((sum, { box }) => sum + size(box), 0)) / (order.length - 1);
  let at = first.box[axis];
  for (const [i, { box, index }] of order.entries()) {
    if (i > 0 && i < order.length - 1) {
      const delta = deltas[index] as Point;
      delta[axis] = snap(at) - box[axis];
    }
    at += size(box) + gap;
  }
  return deltas;
}

// The box after dragging one of its handles to `pointer` (on the grid —
// `grid`: its step, 1 with snapping off); `keepRatio` (Shift) keeps its
// proportions from a corner.
export function scaleBox(
  box: Box,
  handle: BoxHandle,
  pointer: Point,
  keepRatio = false,
  grid = GRID,
): Box {
  const next = resizeBox(box, handle, pointer, { grid });
  if (!keepRatio || handle.length !== 2 || box.width <= 0 || box.height <= 0) {
    return next;
  }
  const scale = Math.max(next.width / box.width, next.height / box.height);
  const width = Math.max(GRID, snap(box.width * scale, grid));
  const height = Math.max(GRID, snap(box.height * scale, grid));
  // Anchored at the opposite corner.
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  return {
    x: handle.includes("w") ? right - width : box.x,
    y: handle.includes("n") ? bottom - height : box.y,
    width,
    height,
  };
}

// The nodes laid out from box `from` into box `to`: positions and sizes
// scaled (each edge on the grid, shapes at least a grid step), line ends and
// bends moved along. Strokes, text and icons keep their size.
export function scaleNodes<T extends CanvasNode>(
  nodes: readonly T[],
  from: Box,
  to: Box,
  grid = GRID,
): T[] {
  const sx = from.width > 0 ? to.width / from.width : 1;
  const sy = from.height > 0 ? to.height / from.height : 1;
  const mapX = (x: number) => snap(to.x + (x - from.x) * sx, grid);
  const mapY = (y: number) => snap(to.y + (y - from.y) * sy, grid);
  return nodes.map((node) => {
    if (node.type === "line") {
      return {
        ...node,
        x1: mapX(node.x1),
        y1: mapY(node.y1),
        x2: mapX(node.x2),
        y2: mapY(node.y2),
        ...(node.points && { points: node.points.map((p) => ({ x: mapX(p.x), y: mapY(p.y) })) }),
      };
    }
    const x = mapX(node.x);
    const y = mapY(node.y);
    return {
      ...node,
      x,
      y,
      width: Math.max(GRID, mapX(node.x + node.width) - x),
      height: Math.max(GRID, mapY(node.y + node.height) - y),
    };
  });
}

// "1 элемент", "3 элемента", "12 элементов".
export function countLabel(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  const word =
    mod10 === 1 && mod100 !== 11
      ? "элемент"
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? "элемента"
        : "элементов";
  return `${n} ${word}`;
}
