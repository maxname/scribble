// Lines attached to shapes, and orthogonal routing (pure, world coordinates).
//
// A bound end's position is derived from its shape every time nodes are read,
// so moving a shape moves its connectors without extra document writes, and
// undo / collaboration need no special handling.
import type { StyledNode } from "./doc";
import {
  type Binding,
  type Box,
  GRID,
  type LineNode,
  nodeBounds,
  type Point,
  type ShapeNode,
  SIDES,
  type Side,
} from "./geometry";
import { nodeOutline } from "./outline";
import { simplifyBends } from "./polyline";

export type StyledShape = Extract<StyledNode, ShapeNode>;
export type StyledLine = Extract<StyledNode, LineNode>;

const SIDE_DIRECTION: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

// Length of the straight bit leaving a side before an orthogonal route turns.
export const STUB = GRID;

export function boxCenter(box: Box): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// Where the ray from the shape's centre towards `target` leaves its outline
// (rounded corners, ellipse and triangle included).
export function boundaryPoint(shape: StyledShape, target: Point): Point {
  const bounds = nodeBounds(shape);
  const c = boxCenter(bounds);
  const dx = target.x - c.x;
  const dy = target.y - c.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) {
    return c;
  }
  const reach = (bounds.width + bounds.height) * 2 + 1;
  const far = { x: c.x + (dx / len) * reach, y: c.y + (dy / len) * reach };
  const outline = nodeOutline(shape, shape.style.radius).points;
  let best: Point = c;
  let bestT = Number.POSITIVE_INFINITY;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i] as Point;
    const b = outline[(i + 1) % outline.length] as Point;
    const t = rayHit(c, far, a, b);
    if (t !== null && t < bestT) {
      bestT = t;
      best = { x: c.x + (far.x - c.x) * t, y: c.y + (far.y - c.y) * t };
    }
  }
  return best;
}

// Parameter along p→q where it crosses segment a→b, or null.
function rayHit(p: Point, q: Point, a: Point, b: Point): number | null {
  const r = { x: q.x - p.x, y: q.y - p.y };
  const s = { x: b.x - a.x, y: b.y - a.y };
  const denom = r.x * s.y - r.y * s.x;
  if (Math.abs(denom) < 1e-12) {
    return null;
  }
  const t = ((a.x - p.x) * s.y - (a.y - p.y) * s.x) / denom;
  const u = ((a.x - p.x) * r.y - (a.y - p.y) * r.x) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

// The connection point in the middle of a side (on the outline).
export function anchorPoint(shape: StyledShape, side: Side): Point {
  const c = boxCenter(nodeBounds(shape));
  const d = SIDE_DIRECTION[side];
  return boundaryPoint(shape, { x: c.x + d.x, y: c.y + d.y });
}

export function anchorPoints(shape: StyledShape): Record<Side, Point> {
  return Object.fromEntries(SIDES.map((side) => [side, anchorPoint(shape, side)])) as Record<
    Side,
    Point
  >;
}

// The side of a shape facing `target` (relative to the shape's proportions).
export function facingSide(shape: ShapeNode, target: Point): Side {
  const b = nodeBounds(shape);
  const c = boxCenter(b);
  const dx = (target.x - c.x) / Math.max(b.width / 2, 1);
  const dy = (target.y - c.y) / Math.max(b.height / 2, 1);
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? "right" : "left";
  }
  return dy >= 0 ? "bottom" : "top";
}

function dominantDirection(from: Point, to: Point): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return { x: dx >= 0 ? 1 : -1, y: 0 };
  }
  return { x: 0, y: dy >= 0 ? 1 : -1 };
}

const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;

// Interior points of an axis-aligned route from `start` to `end`. A bound end
// leaves its side straight for STUB first; a free end heads along the
// dominant axis towards the other end.
export function orthogonalRoute(
  start: Point,
  startSide: Side | null,
  end: Point,
  endSide: Side | null,
): Point[] {
  const sd = startSide ? SIDE_DIRECTION[startSide] : dominantDirection(start, end);
  const ed = endSide ? SIDE_DIRECTION[endSide] : dominantDirection(end, start);
  const p1 = startSide ? { x: start.x + sd.x * STUB, y: start.y + sd.y * STUB } : start;
  const p2 = endSide ? { x: end.x + ed.x * STUB, y: end.y + ed.y * STUB } : end;
  const startHorizontal = sd.x !== 0;
  const endHorizontal = ed.x !== 0;
  const delta = { x: p2.x - p1.x, y: p2.y - p1.y };
  let middle: Point[];
  if (startHorizontal && endHorizontal) {
    // Heading away from the target: go round via a horizontal middle run.
    if (dot(delta, sd) < 0) {
      const my = (p1.y + p2.y) / 2;
      middle = [
        { x: p1.x, y: my },
        { x: p2.x, y: my },
      ];
    } else {
      const mx = (p1.x + p2.x) / 2;
      middle = [
        { x: mx, y: p1.y },
        { x: mx, y: p2.y },
      ];
    }
  } else if (!startHorizontal && !endHorizontal) {
    if (dot(delta, sd) < 0) {
      const mx = (p1.x + p2.x) / 2;
      middle = [
        { x: mx, y: p1.y },
        { x: mx, y: p2.y },
      ];
    } else {
      const my = (p1.y + p2.y) / 2;
      middle = [
        { x: p1.x, y: my },
        { x: p2.x, y: my },
      ];
    }
  } else {
    // One turn; take the other corner when the first would double back.
    const corner = startHorizontal ? { x: p2.x, y: p1.y } : { x: p1.x, y: p2.y };
    const alternative = startHorizontal ? { x: p1.x, y: p2.y } : { x: p2.x, y: p1.y };
    const backwards =
      dot({ x: corner.x - p1.x, y: corner.y - p1.y }, sd) < 0 ||
      dot({ x: corner.x - p2.x, y: corner.y - p2.y }, ed) < 0;
    middle = [backwards ? alternative : corner];
  }
  const raw = [p1, ...middle, p2];
  const line: LineNode = {
    id: "route",
    type: "line",
    x1: start.x,
    y1: start.y,
    x2: end.x,
    y2: end.y,
    points: raw,
  };
  return simplifyBends(line).points ?? [];
}

function boundShape(
  binding: Binding | null | undefined,
  shapes: ReadonlyMap<string, StyledShape>,
): StyledShape | undefined {
  return binding ? shapes.get(binding.nodeId) : undefined;
}

// The sides an orthogonal route leaves/enters by. A binding whose shape is
// gone keeps its side (set when the shape was deleted), so the route keeps
// its shape around the frozen end.
export function lineSides(
  line: StyledLine,
  shapes: ReadonlyMap<string, StyledShape>,
): { start: Side | null; end: Side | null } {
  const startShape = boundShape(line.startBinding, shapes);
  const endShape = boundShape(line.endBinding, shapes);
  const startRef = startShape ? boxCenter(nodeBounds(startShape)) : { x: line.x1, y: line.y1 };
  const endRef = endShape ? boxCenter(nodeBounds(endShape)) : { x: line.x2, y: line.y2 };
  return {
    start: startShape
      ? (line.startBinding?.side ?? facingSide(startShape, endRef))
      : (line.startBinding?.side ?? null),
    end: endShape
      ? (line.endBinding?.side ?? facingSide(endShape, startRef))
      : (line.endBinding?.side ?? null),
  };
}

// A line with its bound ends (and, when orthogonal, its route) resolved.
export function resolveLine(
  line: StyledLine,
  shapes: ReadonlyMap<string, StyledShape>,
): StyledLine {
  const startShape = boundShape(line.startBinding, shapes);
  const endShape = boundShape(line.endBinding, shapes);
  const rawStart = { x: line.x1, y: line.y1 };
  const rawEnd = { x: line.x2, y: line.y2 };

  if (line.style.routing === "orthogonal") {
    const { start: startSide, end: endSide } = lineSides(line, shapes);
    const start = startShape && startSide ? anchorPoint(startShape, startSide) : rawStart;
    const end = endShape && endSide ? anchorPoint(endShape, endSide) : rawEnd;
    return {
      ...line,
      x1: start.x,
      y1: start.y,
      x2: end.x,
      y2: end.y,
      points: orthogonalRoute(start, startSide, end, endSide),
    };
  }

  if (!startShape && !endShape) {
    return line;
  }
  const bends = line.points ?? [];
  // What each end aims at: the nearest bend, else the other end.
  const fixedEnd = (shape: StyledShape | undefined, binding: Binding | null | undefined) =>
    shape && binding?.side ? anchorPoint(shape, binding.side) : undefined;
  const startFixed = fixedEnd(startShape, line.startBinding);
  const endFixed = fixedEnd(endShape, line.endBinding);
  const startAim = bends[0] ?? endFixed ?? (endShape ? boxCenter(nodeBounds(endShape)) : rawEnd);
  const endAim =
    bends.at(-1) ?? startFixed ?? (startShape ? boxCenter(nodeBounds(startShape)) : rawStart);
  const start = startFixed ?? (startShape ? boundaryPoint(startShape, startAim) : rawStart);
  const end = endFixed ?? (endShape ? boundaryPoint(endShape, endAim) : rawEnd);
  return { ...line, x1: start.x, y1: start.y, x2: end.x, y2: end.y };
}

// Resolves every line in a node list (z-order unchanged).
export function resolveConnectors(nodes: readonly StyledNode[]): StyledNode[] {
  const shapes = new Map<string, StyledShape>();
  for (const node of nodes) {
    if (node.type !== "line") {
      shapes.set(node.id, node);
    }
  }
  return nodes.map((node) => (node.type === "line" ? resolveLine(node, shapes) : node));
}

// Lines in `nodes` attached to any of `ids`.
export function linesBoundTo(nodes: readonly StyledNode[], ids: ReadonlySet<string>): StyledLine[] {
  return nodes.filter(
    (node): node is StyledLine =>
      node.type === "line" &&
      (ids.has(node.startBinding?.nodeId ?? "") || ids.has(node.endBinding?.nodeId ?? "")),
  );
}
