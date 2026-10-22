// Lines attached to shapes, port distribution, orthogonal routing and
// curves (pure, world coordinates).
//
// A bound end's position is derived from its shape every time nodes are read,
// so moving a shape moves its connectors without extra document writes, and
// undo / collaboration need no special handling.
//
// Ports: line ends sitting on the same side of a shape share it evenly — one
// in the middle, two at 1/3 and 2/3, and so on. They are ordered by where
// their other ends are (so they do not cross) until someone orders them by
// hand (Binding.order).

import type { BlockPort } from "./block-ports";
import { curvedPath, keepCurve } from "./curve";
import type { StyledNode } from "./doc";
import {
  type Binding,
  type Box,
  GRID,
  type LineNode,
  linePath,
  nodeBounds,
  type Point,
  type ShapeNode,
  SIDES,
  type Side,
} from "./geometry";
import { nudgePaths } from "./nudge";
import { nodeOutline } from "./outline";
import { simplifyBends } from "./polyline";
import {
  CLEARANCE,
  countCrossings,
  findRouteCached,
  inflate,
  type Preferred,
  pathCrosses,
  RoutedSegments,
  routeCost,
  SEARCH_MARGIN,
  type Segment,
  TIGHT_CLEARANCE,
} from "./routing";
import { BoxGrid } from "./spatial";

export type StyledShape = Extract<StyledNode, ShapeNode>;
export type StyledLine = Extract<StyledNode, LineNode>;
export type LineEnd = "start" | "end";

export const SIDE_DIRECTION: Record<Side, Point> = {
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

// Each shape's outline, made once: nodes are never changed in place (a moved
// shape is a new object), and every port and floating end casts onto it.
const outlines = new WeakMap<StyledShape, readonly Point[]>();
function outlineOf(shape: StyledShape): readonly Point[] {
  let points = outlines.get(shape);
  if (!points) {
    points = nodeOutline(shape, shape.style.radius).points;
    outlines.set(shape, points);
  }
  return points;
}

// Where the ray from `origin` along `direction` first crosses the shape's
// outline (rounded corners, ellipse and triangle included), or null.
function rayExit(shape: StyledShape, origin: Point, direction: Point): Point | null {
  const bounds = nodeBounds(shape);
  const len = Math.hypot(direction.x, direction.y);
  if (len === 0) {
    return null;
  }
  const reach = (bounds.width + bounds.height) * 2 + 1;
  const far = {
    x: origin.x + (direction.x / len) * reach,
    y: origin.y + (direction.y / len) * reach,
  };
  const outline = outlineOf(shape);
  let best: Point | null = null;
  let bestT = Number.POSITIVE_INFINITY;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i] as Point;
    const b = outline[(i + 1) % outline.length] as Point;
    const t = rayHit(origin, far, a, b);
    if (t !== null && t < bestT) {
      bestT = t;
      best = { x: origin.x + (far.x - origin.x) * t, y: origin.y + (far.y - origin.y) * t };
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

// Where the ray from the shape's centre towards `target` leaves its outline.
export function boundaryPoint(shape: StyledShape, target: Point): Point {
  const c = boxCenter(nodeBounds(shape));
  return rayExit(shape, c, { x: target.x - c.x, y: target.y - c.y }) ?? c;
}

// The point `t` (0..1) along a side, on the outline: cast outwards from the
// shape's middle line at that position.
export function sidePoint(shape: StyledShape, side: Side, t: number): Point {
  const b = nodeBounds(shape);
  const c = boxCenter(b);
  const horizontalSide = side === "top" || side === "bottom";
  const origin = horizontalSide
    ? { x: b.x + b.width * t, y: c.y }
    : { x: c.x, y: b.y + b.height * t };
  return rayExit(shape, origin, SIDE_DIRECTION[side]) ?? boxSidePoint(b, side, t);
}

export function boxSidePoint(b: Box, side: Side, t: number): Point {
  switch (side) {
    case "top":
      return { x: b.x + b.width * t, y: b.y };
    case "bottom":
      return { x: b.x + b.width * t, y: b.y + b.height };
    case "left":
      return { x: b.x, y: b.y + b.height * t };
    case "right":
      return { x: b.x + b.width, y: b.y + b.height * t };
  }
}

// The connection point in the middle of a side (on the outline).
export function anchorPoint(shape: StyledShape, side: Side): Point {
  return sidePoint(shape, side, 0.5);
}

export function anchorPoints(shape: StyledShape): Record<Side, Point> {
  return Object.fromEntries(SIDES.map((side) => [side, anchorPoint(shape, side)])) as Record<
    Side,
    Point
  >;
}

// Fraction along a side for port `index` of `count`: evenly spread.
export function portFraction(index: number, count: number): number {
  return (index + 1) / (count + 1);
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
// dominant axis towards the other end. With `obstacles` (shape boxes) the
// route goes round the ones in its way.
// Gap between parallel channels of connectors leaving the same side.
export const CHANNEL_GAP = GRID;

export function orthogonalRoute(
  start: Point,
  startSide: Side | null,
  end: Point,
  endSide: Side | null,
  obstacles: readonly Box[] | Obstacles = [],
  // The start's place among the ends on its side: staggers where the route
  // turns, so connectors fanning out of one side do not run on top of each other.
  channel?: { index: number; count: number },
  // Lines routed before this one: crossing them is avoided when cheap.
  others: readonly Segment[] | RoutedSegments = [],
  // Where the user put the middle runs (see LineNode.channels).
  preferred: Preferred = {},
): Point[] {
  // Only lines near a path can cross it, only shapes near it block it.
  const near = (path: readonly Point[]) =>
    others instanceof RoutedSegments ? others.nearPath(path) : others;
  const any = others instanceof RoutedSegments ? others.size > 0 : others.length > 0;
  const shapes: Obstacles =
    "all" in obstacles ? obstacles : { near: () => obstacles, all: () => obstacles };
  // Slightly less than the stub, so the stub ends sit just outside.
  const inflated = (boxes: readonly Box[]) => boxes.map((box) => inflate(box, CLEARANCE - 0.5));
  const sd = startSide ? SIDE_DIRECTION[startSide] : dominantDirection(start, end);
  const ed = endSide ? SIDE_DIRECTION[endSide] : dominantDirection(end, start);
  const close = closeFacingRoute(start, startSide, end, endSide, shapes, channel, preferred);
  if (close) return close;
  const p1 = startSide ? { x: start.x + sd.x * STUB, y: start.y + sd.y * STUB } : start;
  const p2 = endSide ? { x: end.x + ed.x * STUB, y: end.y + ed.y * STUB } : end;
  let middle = elbow(p1, sd, p2, ed, channel, preferred);
  // A run placed by hand stays unless it runs into a shape: no detours round
  // other lines then.
  const placed = preferred.x !== undefined || preferred.y !== undefined;
  const full = (inner: Point[]) => [start, p1, ...inner, p2, end];
  const plain = [p1, ...middle, p2];
  const blocked = pathCrosses(plain, inflated(shapes.near(plain)));
  const cost = (path: Point[]) => routeCost(path, near(path));
  const crossing = !placed && any && countCrossings(full(middle), near(full(middle))) > 0;
  if (blocked || crossing) {
    let around = findRouteCached(p1, sd, p2, ed, inflated(shapes.all()), others, preferred);
    // No way round because a stub end sits within a neighbour's clearance
    // (blocks a grid row apart): squeeze through the gaps at a tighter one
    // instead of crossing the shapes. Only then — a second search where an
    // end lies in a shape would fail just as slowly.
    if (!around && blocked) {
      const tight = shapes.all().map((box) => inflate(box, TIGHT_CLEARANCE - 0.5));
      const crowded = (p: Point) =>
        inflated(shapes.all()).some((box) => insideBox(p, box)) &&
        !tight.some((box) => insideBox(p, box));
      if (crowded(p1) || crowded(p2)) {
        around = findRouteCached(p1, sd, p2, ed, tight, others, preferred);
      }
    }
    // A detour round other lines only when it is cheaper than crossing them.
    if (around && (blocked || cost(full(around.slice(1, -1))) < cost(full(middle)))) {
      middle = around.slice(1, -1);
    }
  }
  return simplify(start, [p1, ...middle, p2], end);
}

// Ends facing each other closer than two stubs (blocks stacked less than
// 2 × STUB apart): full stubs would overshoot each other, sit in the other
// block's clearance and send the route round a shape in a loop. Each stub
// takes half the gap instead, so the route stays in the gap — straight when
// the ends line up, one step across its middle otherwise. Null when the ends
// do not face each other that closely, or the step would cut through a shape.
function closeFacingRoute(
  start: Point,
  startSide: Side | null,
  end: Point,
  endSide: Side | null,
  shapes: Obstacles,
  channel?: { index: number; count: number },
  preferred: Preferred = {},
): Point[] | null {
  if (!startSide || !endSide) return null;
  const sd = SIDE_DIRECTION[startSide];
  const ed = SIDE_DIRECTION[endSide];
  if (sd.x !== -ed.x || sd.y !== -ed.y) return null;
  const gap = dot({ x: end.x - start.x, y: end.y - start.y }, sd);
  if (gap <= 0 || gap >= 2 * STUB) return null;
  const half = gap / 2;
  const q1 = { x: start.x + sd.x * half, y: start.y + sd.y * half };
  const q2 = { x: end.x + ed.x * half, y: end.y + ed.y * half };
  const middle = elbow(q1, sd, q2, ed, channel, preferred);
  const run = [q1, ...middle, q2];
  if (pathCrosses(run, shapes.near(run))) return null;
  return simplify(start, run, end);
}

// Whether a point lies strictly inside a box.
const insideBox = (p: Point, box: Box) =>
  p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height;

// The simple route between the stub ends: one or two turns.
function elbow(
  p1: Point,
  sd: Point,
  p2: Point,
  ed: Point,
  channel?: { index: number; count: number },
  preferred: Preferred = {},
): Point[] {
  const startHorizontal = sd.x !== 0;
  // A middle run placed by hand, kept between the stub ends (beyond them the
  // route would double back over itself).
  const between = (v: number | undefined, a: number, b: number) =>
    v === undefined ? undefined : Math.max(Math.min(a, b), Math.min(Math.max(a, b), v));
  const endHorizontal = ed.x !== 0;
  const delta = { x: p2.x - p1.x, y: p2.y - p1.y };
  // Shift of the middle run along the start direction: a route heading
  // towards the side's far end (down for a right side's lower slots…) turns
  // later than the ones it passes, so it never crosses their stubs.
  const stagger = (span: number, towardsLater: number) => {
    if (!channel || channel.count < 2) {
      return 0;
    }
    const centred = channel.index - (channel.count - 1) / 2;
    const shift = (towardsLater >= 0 ? -centred : centred) * CHANNEL_GAP;
    const limit = Math.max(0, Math.abs(span) / 2 - CHANNEL_GAP);
    return Math.max(-limit, Math.min(limit, shift));
  };
  // Both sides face the same way (left & left…): a bracket — out, along
  // the outermost of the two stub ends, and back in. No detour in between.
  if (startHorizontal && endHorizontal && sd.x === ed.x) {
    // A placed bracket may go further out, not in.
    const x =
      sd.x < 0
        ? Math.min(p1.x, p2.x, preferred.x ?? Number.POSITIVE_INFINITY)
        : Math.max(p1.x, p2.x, preferred.x ?? Number.NEGATIVE_INFINITY);
    return [
      { x, y: p1.y },
      { x, y: p2.y },
    ];
  }
  if (!startHorizontal && !endHorizontal && sd.y === ed.y) {
    const y =
      sd.y < 0
        ? Math.min(p1.y, p2.y, preferred.y ?? Number.POSITIVE_INFINITY)
        : Math.max(p1.y, p2.y, preferred.y ?? Number.NEGATIVE_INFINITY);
    return [
      { x: p1.x, y },
      { x: p2.x, y },
    ];
  }
  if (startHorizontal && endHorizontal) {
    // Heading away from the target: go round via a horizontal middle run.
    if (dot(delta, sd) < 0) {
      const my = preferred.y ?? (p1.y + p2.y) / 2;
      return [
        { x: p1.x, y: my },
        { x: p2.x, y: my },
      ];
    }
    const mx =
      between(preferred.x, p1.x, p2.x) ?? (p1.x + p2.x) / 2 + sd.x * stagger(delta.x, delta.y);
    return [
      { x: mx, y: p1.y },
      { x: mx, y: p2.y },
    ];
  }
  if (!startHorizontal && !endHorizontal) {
    if (dot(delta, sd) < 0) {
      const mx = preferred.x ?? (p1.x + p2.x) / 2;
      return [
        { x: mx, y: p1.y },
        { x: mx, y: p2.y },
      ];
    }
    const my =
      between(preferred.y, p1.y, p2.y) ?? (p1.y + p2.y) / 2 + sd.y * stagger(delta.y, delta.x);
    return [
      { x: p1.x, y: my },
      { x: p2.x, y: my },
    ];
  }
  // One turn; take the other corner when the first would double back.
  const corner = startHorizontal ? { x: p2.x, y: p1.y } : { x: p1.x, y: p2.y };
  const alternative = startHorizontal ? { x: p1.x, y: p2.y } : { x: p2.x, y: p1.y };
  const backwards =
    dot({ x: corner.x - p1.x, y: corner.y - p1.y }, sd) < 0 ||
    dot({ x: corner.x - p2.x, y: corner.y - p2.y }, ed) < 0;
  return [backwards ? alternative : corner];
}

function simplify(start: Point, points: Point[], end: Point): Point[] {
  const line: LineNode = {
    id: "route",
    type: "line",
    x1: start.x,
    y1: start.y,
    x2: end.x,
    y2: end.y,
    points,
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
// The block port a line end sits on (null: none, or it is gone).
export function boundPort(
  binding: Binding | null | undefined,
  shapes: ReadonlyMap<string, StyledShape>,
): BlockPort | null {
  if (!binding?.port) return null;
  return boundShape(binding, shapes)?.ports?.find((port) => port.id === binding.port) ?? null;
}

// The sides of an L between two blocks lying diagonally: out of `from`'s
// side facing `to` across, into `to`'s side facing `from` along — sideways
// first, as the design's flowchart (3.6) draws «Заявка» → «Проверить заказ»
// —, else down/up first. An L fits when each block's middle lies a stub
// beyond the other's near edge (its legs meet at those middles). Null when
// neither fits (the sides then face each other, `facingSide`).
// `blocked(path)`: whether that L would run through something on the way
// (then it is not taken).
export function cornerSides(
  from: Box,
  to: Box,
  blocked: (path: readonly Point[]) => boolean = () => false,
): { start: Side; end: Side } | null {
  const a = boxCenter(from);
  const b = boxCenter(to);
  const right = b.x >= a.x;
  const down = b.y >= a.y;
  // Sideways first: from's side reaches the column of to's middle, then
  // down/up to its near edge.
  const fromEdgeX = right ? from.x + from.width : from.x;
  const toEdgeY = down ? to.y : to.y + to.height;
  // Signed: how far past an edge, in the direction of travel.
  const past = (value: number, edge: number, forward: boolean) =>
    forward ? value - edge : edge - value;
  if (
    past(b.x, fromEdgeX, right) >= STUB &&
    past(toEdgeY, a.y, down) >= STUB &&
    !blocked([
      { x: fromEdgeX, y: a.y },
      { x: b.x, y: a.y },
      { x: b.x, y: toEdgeY },
    ])
  ) {
    return { start: right ? "right" : "left", end: down ? "top" : "bottom" };
  }
  const fromEdgeY = down ? from.y + from.height : from.y;
  const toEdgeX = right ? to.x : to.x + to.width;
  if (
    past(b.y, fromEdgeY, down) >= STUB &&
    past(toEdgeX, a.x, right) >= STUB &&
    !blocked([
      { x: a.x, y: fromEdgeY },
      { x: a.x, y: b.y },
      { x: toEdgeX, y: b.y },
    ])
  ) {
    return { start: down ? "bottom" : "top", end: right ? "left" : "right" };
  }
  return null;
}

// Whether an axis-aligned `path` runs through a shape other than its ends'
// (and those holding them, as routes cross their own containers' borders),
// within the clearance routes keep.
function pathBlocked(
  path: readonly Point[],
  startShape: StyledShape,
  endShape: StyledShape,
  shapes: ReadonlyMap<string, StyledShape>,
): boolean {
  const start = path[0] as Point;
  const end = path.at(-1) as Point;
  const xs = path.map((p) => p.x);
  const ys = path.map((p) => p.y);
  const within = {
    x: Math.min(...xs),
    y: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
  const ends = [nodeBounds(startShape), nodeBounds(endShape)];
  const boxes = obstaclesFor(start, end, startShape, endShape, shapes, within).filter(
    (box) => !ends.some((own) => sameBox(own, box)),
  );
  const pad = TIGHT_CLEARANCE;
  return boxes.some((box) =>
    path.slice(1).some((q, i) => {
      const p = path[i] as Point;
      return (
        Math.max(p.x, q.x) > box.x - pad &&
        Math.min(p.x, q.x) < box.x + box.width + pad &&
        Math.max(p.y, q.y) > box.y - pad &&
        Math.min(p.y, q.y) < box.y + box.height + pad
      );
    }),
  );
}

const sameBox = (a: Box, b: Box) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

export function lineSides(
  line: StyledLine,
  shapes: ReadonlyMap<string, StyledShape>,
): { start: Side | null; end: Side | null } {
  const startShape = boundShape(line.startBinding, shapes);
  const endShape = boundShape(line.endBinding, shapes);
  const startPort = boundPort(line.startBinding, shapes);
  const endPort = boundPort(line.endBinding, shapes);
  if (startPort || endPort) {
    const plain = lineSides(
      {
        ...line,
        startBinding: line.startBinding && { ...line.startBinding, port: undefined },
        endBinding: line.endBinding && { ...line.endBinding, port: undefined },
      },
      shapes,
    );
    return { start: startPort?.side ?? plain.start, end: endPort?.side ?? plain.end };
  }
  // Right angles between two blocks lying diagonally: one bend (an L), not two.
  if (
    startShape &&
    endShape &&
    !line.startBinding?.side &&
    !line.endBinding?.side &&
    line.style.routing === "orthogonal" &&
    !line.channels
  ) {
    const corner = cornerSides(nodeBounds(startShape), nodeBounds(endShape), (path) =>
      pathBlocked(path, startShape, endShape, shapes),
    );
    if (corner) return corner;
  }
  const startRef = startShape ? boxCenter(nodeBounds(startShape)) : { x: line.x1, y: line.y1 };
  const endRef = endShape ? boxCenter(nodeBounds(endShape)) : { x: line.x2, y: line.y2 };
  // A curve's ends face their nearest bends.
  const bends = line.style.routing === "curved" ? (line.points ?? []) : [];
  return {
    start: startShape
      ? (line.startBinding?.side ?? facingSide(startShape, bends[0] ?? endRef))
      : (line.startBinding?.side ?? null),
    end: endShape
      ? (line.endBinding?.side ?? facingSide(endShape, bends.at(-1) ?? startRef))
      : (line.endBinding?.side ?? null),
  };
}

// --- ports ---

export interface Port {
  lineId: string;
  end: LineEnd;
  shapeId: string;
  side: Side;
  order?: number;
  // Where the line's other end is: the automatic order follows it.
  aim: Point;
}

export function portKey(shapeId: string, side: Side): string {
  return `${shapeId}|${side}`;
}

export function shapeMap(nodes: readonly StyledNode[]): Map<string, StyledShape> {
  const shapes = new Map<string, StyledShape>();
  // Stickers and texts take no lines and are no obstacles for them.
  for (const node of nodes) {
    if (
      node.type !== "line" &&
      node.type !== "sticker" &&
      node.type !== "text" &&
      node.type !== "steps" &&
      node.type !== "callout"
    ) {
      shapes.set(node.id, node);
    }
  }
  return shapes;
}

// Line ends sitting on shape sides, grouped by side and ordered: fixed-side
// ends of any line, and every bound end of an orthogonal or curved line.
export function portGroups(
  nodes: readonly StyledNode[],
  shapes: ReadonlyMap<string, StyledShape> = shapeMap(nodes),
): Map<string, Port[]> {
  const groups = new Map<string, Port[]>();
  for (const line of nodes) {
    if (line.type !== "line") {
      continue;
    }
    const sides = line.style.routing !== "straight" ? lineSides(line, shapes) : null;
    const ends: [LineEnd, Binding | null | undefined, LineEnd][] = [
      ["start", line.startBinding, "end"],
      ["end", line.endBinding, "start"],
    ];
    for (const [end, binding, other] of ends) {
      const shape = boundShape(binding, shapes);
      const side = sides ? sides[end] : (binding?.side ?? null);
      // An end on a block port keeps the port's place (placeOnBlockPorts).
      if (!binding || !shape || !side || boundPort(binding, shapes)) {
        continue;
      }
      const otherShape = boundShape(
        other === "start" ? line.startBinding : line.endBinding,
        shapes,
      );
      const aim = otherShape
        ? boxCenter(nodeBounds(otherShape))
        : other === "start"
          ? { x: line.x1, y: line.y1 }
          : { x: line.x2, y: line.y2 };
      const key = portKey(shape.id, side);
      const list = groups.get(key) ?? [];
      list.push({
        lineId: line.id,
        end,
        shapeId: shape.id,
        side,
        aim,
        ...(binding.order !== undefined && { order: binding.order }),
      });
      groups.set(key, list);
    }
  }
  for (const list of groups.values()) {
    list.sort(comparePorts);
  }
  return groups;
}

// Hand-ordered ports first (by their order), then the rest by where their
// other ends are along the side (so connectors do not cross); stable.
function comparePorts(a: Port, b: Port): number {
  const ao = a.order ?? Number.POSITIVE_INFINITY;
  const bo = b.order ?? Number.POSITIVE_INFINITY;
  if (ao !== bo) {
    return ao - bo;
  }
  const along = a.side === "top" || a.side === "bottom" ? "x" : "y";
  if (a.aim[along] !== b.aim[along]) {
    return a.aim[along] - b.aim[along];
  }
  return `${a.lineId}${a.end}`.localeCompare(`${b.lineId}${b.end}`);
}

// --- resolution ---

function contains(outer: Box, inner: Box): boolean {
  return (
    outer.x <= inner.x &&
    outer.y <= inner.y &&
    outer.x + outer.width >= inner.x + inner.width &&
    outer.y + outer.height >= inner.y + inner.height
  );
}

// Shapes far from both ends play no part (the route search looks no farther,
// from the stub ends round the inflated boxes), so they are left out.
const OBSTACLE_REACH = SEARCH_MARGIN + STUB + CLEARANCE;

// Every shape's box and a grid over them, once per resolution (each line
// looks up the ones near it).
interface ShapeBoxes {
  list: [StyledShape, Box][];
  grid: BoxGrid;
}
const shapeBoxes = new WeakMap<ReadonlyMap<string, StyledShape>, ShapeBoxes>();
function boxesOf(shapes: ReadonlyMap<string, StyledShape>): ShapeBoxes {
  let boxes = shapeBoxes.get(shapes);
  if (!boxes) {
    const list = [...shapes.values()].map((shape): [StyledShape, Box] => [
      shape,
      nodeBounds(shape),
    ]);
    const grid = new BoxGrid(256);
    list.forEach(([, box], i) => {
      grid.add(i, box.x, box.y, box.x + box.width, box.y + box.height);
    });
    boxes = { list, grid };
    shapeBoxes.set(shapes, boxes);
  }
  return boxes;
}

// Shapes an orthogonal route goes round: all of them near it except those
// holding one of its ends (a line from inside a container just crosses its
// border).
// `within`: only those meeting that box (of all those near the line).
function obstaclesFor(
  start: Point,
  end: Point,
  startShape: StyledShape | undefined,
  endShape: StyledShape | undefined,
  shapes: ReadonlyMap<string, StyledShape>,
  within?: Box,
): Box[] {
  const startBox = startShape ? nodeBounds(startShape) : { ...start, width: 0, height: 0 };
  const endBox = endShape ? nodeBounds(endShape) : { ...end, width: 0, height: 0 };
  const left = Math.min(start.x, end.x) - OBSTACLE_REACH;
  const right = Math.max(start.x, end.x) + OBSTACLE_REACH;
  const top = Math.min(start.y, end.y) - OBSTACLE_REACH;
  const bottom = Math.max(start.y, end.y) + OBSTACLE_REACH;
  const boxes: Box[] = [];
  const { list, grid } = boxesOf(shapes);
  const ids = within
    ? grid.near(within.x, within.y, within.x + within.width, within.y + within.height)
    : grid.near(left, top, right, bottom);
  for (const i of ids) {
    const [shape, box] = list[i] as [StyledShape, Box];
    if (
      box.x >= right ||
      box.x + box.width <= left ||
      box.y >= bottom ||
      box.y + box.height <= top
    ) {
      continue;
    }
    const holdsStart = shape.id !== startShape?.id && contains(box, startBox);
    const holdsEnd = shape.id !== endShape?.id && contains(box, endBox);
    if (!holdsStart && !holdsEnd) {
      boxes.push(box);
    }
  }
  return boxes;
}

// The shapes a route goes round, gathered only as far as it needs them:
// those near a path to see whether it runs into one, all of those near the
// line to search a way round.
export interface Obstacles {
  near(path: readonly Point[]): readonly Box[];
  all(): readonly Box[];
}

function lineObstacles(
  start: Point,
  end: Point,
  startShape: StyledShape | undefined,
  endShape: StyledShape | undefined,
  shapes: ReadonlyMap<string, StyledShape>,
): Obstacles {
  let all: Box[] | undefined;
  return {
    all: () => {
      all ??= obstaclesFor(start, end, startShape, endShape, shapes);
      return all;
    },
    near: (path) => {
      // A route keeps CLEARANCE off the shapes: those within it of the path.
      const xs = path.map((p) => p.x);
      const ys = path.map((p) => p.y);
      const x = Math.min(...xs) - CLEARANCE;
      const y = Math.min(...ys) - CLEARANCE;
      const within = {
        x,
        y,
        width: Math.max(...xs) + CLEARANCE - x,
        height: Math.max(...ys) + CLEARANCE - y,
      };
      return obstaclesFor(start, end, startShape, endShape, shapes, within);
    },
  };
}

const portPointKey = (lineId: string, end: LineEnd) => `${lineId}|${end}`;

export interface PortPlacement {
  point: Point;
  index: number;
  count: number;
}

// Where each port sits on its side: evenly spread in group order.
// Ends on a block's port sit on it, whatever the other ends on that side do.
function placeOnBlockPorts(
  nodes: readonly StyledNode[],
  shapes: ReadonlyMap<string, StyledShape>,
  points: Map<string, PortPlacement>,
): void {
  for (const line of nodes) {
    if (line.type !== "line") continue;
    for (const [end, binding] of [
      ["start", line.startBinding],
      ["end", line.endBinding],
    ] as const) {
      const shape = boundShape(binding, shapes);
      const port = boundPort(binding, shapes);
      if (shape && port) {
        points.set(portPointKey(line.id, end), {
          point: sidePoint(shape, port.side, port.t),
          index: 0,
          count: 1,
        });
      }
    }
  }
}

export function portPoints(
  groups: ReadonlyMap<string, Port[]>,
  shapes: ReadonlyMap<string, StyledShape>,
): Map<string, PortPlacement> {
  const points = new Map<string, PortPlacement>();
  for (const list of groups.values()) {
    list.forEach((port, index) => {
      const shape = shapes.get(port.shapeId);
      if (shape) {
        points.set(portPointKey(port.lineId, port.end), {
          point: sidePoint(shape, port.side, portFraction(index, list.length)),
          index,
          count: list.length,
        });
      }
    });
  }
  return points;
}

// Facing ports of a connector this close across (less than a grid step) are
// lined up, so it runs straight instead of taking a tiny step.
export const JOG_LIMIT = GRID;
// Least distance kept between a moved port and its neighbours / the corners.
const PORT_MIN_GAP = GRID / 2;

const opposite = (a: Side, b: Side) =>
  SIDE_DIRECTION[a].x === -SIDE_DIRECTION[b].x && SIDE_DIRECTION[a].y === -SIDE_DIRECTION[b].y;

// Moving ports along their sides (after they were spread): how far each may
// go, and moving it there.
// Each port's group and place in it (the first, should a line be there
// twice), once per resolution.
const portPlaces = new WeakMap<ReadonlyMap<string, Port[]>, Map<string, [Port[], number]>>();
function placesOf(groups: ReadonlyMap<string, Port[]>): Map<string, [Port[], number]> {
  let places = portPlaces.get(groups);
  if (!places) {
    const found = new Map<string, [Port[], number]>();
    for (const list of groups.values()) {
      list.forEach((port, index) => {
        const key = portPointKey(port.lineId, port.end);
        if (!found.has(key)) found.set(key, [list, index]);
      });
    }
    places = found;
    portPlaces.set(groups, places);
  }
  return places;
}

function portMover(
  groups: ReadonlyMap<string, Port[]>,
  shapes: ReadonlyMap<string, StyledShape>,
  points: Map<string, PortPlacement>,
) {
  // Where a port may move along its side: between its neighbours and short
  // of the corners.
  const room = (lineId: string, end: LineEnd, side: Side): [number, number] | null => {
    const [list, index] = placesOf(groups).get(portPointKey(lineId, end)) ?? [undefined, -1];
    const port = list?.[index];
    const shape = port ? shapes.get(port.shapeId) : undefined;
    if (!list || !port || !shape) {
      return null;
    }
    const b = nodeBounds(shape);
    const horizontal = side === "top" || side === "bottom";
    const along = horizontal ? "x" : "y";
    const from = horizontal ? b.x : b.y;
    const length = horizontal ? b.width : b.height;
    const margin = Math.min(length / 2, Math.max(PORT_MIN_GAP, shape.style.radius + 2));
    let low = from + margin;
    let high = from + length - margin;
    const neighbour = (other: Port | undefined) =>
      other ? points.get(portPointKey(other.lineId, other.end))?.point[along] : undefined;
    const before = neighbour(list[index - 1]);
    const after = neighbour(list[index + 1]);
    if (before !== undefined) low = Math.max(low, before + PORT_MIN_GAP);
    if (after !== undefined) high = Math.min(high, after - PORT_MIN_GAP);
    return low <= high ? [low, high] : null;
  };
  const move = (lineId: string, end: LineEnd, shapeId: string, side: Side, to: number) => {
    const shape = shapes.get(shapeId);
    const placement = points.get(portPointKey(lineId, end));
    if (!shape || !placement) {
      return;
    }
    const b = nodeBounds(shape);
    const t = side === "top" || side === "bottom" ? (to - b.x) / b.width : (to - b.y) / b.height;
    points.set(portPointKey(lineId, end), { ...placement, point: sidePoint(shape, side, t) });
  };

  return { room, move };
}

// Moves one end of each nearly-straight orthogonal connector (between facing
// sides) in line with the other — only within the room it has on its side.
export function alignFacingPorts(
  nodes: readonly StyledNode[],
  groups: ReadonlyMap<string, Port[]>,
  shapes: ReadonlyMap<string, StyledShape>,
  points: Map<string, PortPlacement>,
): void {
  const { room, move } = portMover(groups, shapes, points);
  for (const line of nodes) {
    if (line.type !== "line" || line.style.routing !== "orthogonal") {
      continue;
    }
    const startShape = boundShape(line.startBinding, shapes);
    const endShape = boundShape(line.endBinding, shapes);
    const start = points.get(portPointKey(line.id, "start"));
    const end = points.get(portPointKey(line.id, "end"));
    if (!startShape || !endShape || !start || !end) {
      continue;
    }
    const sides = lineSides(line, shapes);
    if (!sides.start || !sides.end || !opposite(sides.start, sides.end)) {
      continue;
    }
    // Facing each other (the end lies ahead of the start's side).
    const ahead = SIDE_DIRECTION[sides.start];
    const gap = (end.point.x - start.point.x) * ahead.x + (end.point.y - start.point.y) * ahead.y;
    if (gap <= 0) {
      continue;
    }
    const along = ahead.x !== 0 ? "y" : "x";
    const a = start.point[along];
    const b = end.point[along];
    if (a === b || Math.abs(a - b) >= JOG_LIMIT) {
      continue;
    }
    const startRoom = room(line.id, "start", sides.start);
    const endRoom = room(line.id, "end", sides.end);
    const fits = (r: [number, number] | null, v: number) => r !== null && v >= r[0] && v <= r[1];
    // Move the end sharing its side with more ports first (it is already
    // off-centre); a lone port in the middle of its side stays put.
    const endFirst = end.count >= start.count;
    const tries: [LineEnd, number][] = endFirst
      ? [
          ["end", a],
          ["start", b],
        ]
      : [
          ["start", b],
          ["end", a],
        ];
    const fit = tries.find(([which, to]) => fits(which === "start" ? startRoom : endRoom, to));
    if (fit) {
      const [which, to] = fit;
      const shape = which === "start" ? startShape : endShape;
      move(line.id, which, shape.id, which === "start" ? sides.start : sides.end, to);
      continue;
    }
    // Neither end can reach the other: meet where both can.
    if (startRoom && endRoom) {
      const low = Math.max(startRoom[0], endRoom[0]);
      const high = Math.min(startRoom[1], endRoom[1]);
      if (low <= high) {
        const to = Math.min(high, Math.max(low, (a + b) / 2));
        move(line.id, "start", startShape.id, sides.start, to);
        move(line.id, "end", endShape.id, sides.end, to);
      }
    }
  }
}

// The frame a line's channels are fractions of: the box round both connected
// shapes (a free end counts as a point), per axis.
export function channelFrame(
  line: StyledLine,
  shapes: ReadonlyMap<string, StyledShape>,
): { x: [number, number]; y: [number, number] } {
  const box = (binding: Binding | null | undefined, x: number, y: number): Box => {
    const shape = boundShape(binding, shapes);
    return shape ? nodeBounds(shape) : { x, y, width: 0, height: 0 };
  };
  const a = box(line.startBinding, line.x1, line.y1);
  const b = box(line.endBinding, line.x2, line.y2);
  const span = (lo: number, hi: number): [number, number] =>
    hi - lo < 1 ? [lo - 0.5, lo + 0.5] : [lo, hi];
  return {
    x: span(Math.min(a.x, b.x), Math.max(a.x + a.width, b.x + b.width)),
    y: span(Math.min(a.y, b.y), Math.max(a.y + a.height, b.y + b.height)),
  };
}

// Where a line's placed runs are now (world), from its channel fractions.
export function channelPositions(
  line: StyledLine,
  shapes: ReadonlyMap<string, StyledShape>,
): Preferred {
  const { channels } = line;
  if (!channels) {
    return {};
  }
  const frame = channelFrame(line, shapes);
  const at = ([lo, hi]: [number, number], t: number) => lo + t * (hi - lo);
  return {
    ...(channels.x !== undefined && { x: at(frame.x, channels.x) }),
    ...(channels.y !== undefined && { y: at(frame.y, channels.y) }),
  };
}

// The fraction of the frame a placed run at `value` (world) is at.
export function channelFraction(
  line: StyledLine,
  shapes: ReadonlyMap<string, StyledShape>,
  axis: "x" | "y",
  value: number,
): number {
  const [lo, hi] = channelFrame(line, shapes)[axis];
  return (value - lo) / (hi - lo);
}

// A line with its bound ends (and, when orthogonal, its route; when curved,
// its curve — kept beside it, curve.ts) resolved.
export function resolveLine(
  line: StyledLine,
  shapes: ReadonlyMap<string, StyledShape>,
  ports: ReadonlyMap<string, PortPlacement> = new Map(),
  others: readonly Segment[] | RoutedSegments = [],
): StyledLine {
  const startShape = boundShape(line.startBinding, shapes);
  const endShape = boundShape(line.endBinding, shapes);
  const rawStart = { x: line.x1, y: line.y1 };
  const rawEnd = { x: line.x2, y: line.y2 };
  const startPlacement = startShape ? ports.get(portPointKey(line.id, "start")) : undefined;
  const startPort = startPlacement?.point;
  const endPort = endShape ? ports.get(portPointKey(line.id, "end"))?.point : undefined;

  // An orthogonal or curved line's bound ends sit on their sides' ports.
  const onSide = (shape: StyledShape | undefined, side: Side | null, port?: Point) =>
    shape && side
      ? clearOf(shape, port ?? anchorPoint(shape, side), SIDE_DIRECTION[side])
      : undefined;

  if (line.style.routing === "curved") {
    const { start: startSide, end: endSide } = lineSides(line, shapes);
    const start = onSide(startShape, startSide, startPort) ?? rawStart;
    const end = onSide(endShape, endSide, endPort) ?? rawEnd;
    const resolved: StyledLine = { ...line, x1: start.x, y1: start.y, x2: end.x, y2: end.y };
    keepCurve(resolved, curvedPath(start, startSide, line.points ?? [], end, endSide));
    return resolved;
  }

  if (line.style.routing === "orthogonal") {
    const { start: startSide, end: endSide } = lineSides(line, shapes);
    const start = onSide(startShape, startSide, startPort) ?? rawStart;
    const end = onSide(endShape, endSide, endPort) ?? rawEnd;
    const obstacles = lineObstacles(start, end, startShape, endShape, shapes);
    return {
      ...line,
      x1: start.x,
      y1: start.y,
      x2: end.x,
      y2: end.y,
      points: orthogonalRoute(
        start,
        startSide,
        end,
        endSide,
        obstacles,
        startPlacement,
        others,
        channelPositions(line, shapes),
      ),
    };
  }

  if (!startShape && !endShape) {
    return line;
  }
  const bends = line.points ?? [];
  // Fixed-side ends sit on their port; floating ends aim at the nearest bend,
  // else at the other end.
  const fixed = (
    shape: StyledShape | undefined,
    binding: Binding | null | undefined,
    port?: Point,
  ) => (shape && binding?.side ? (port ?? anchorPoint(shape, binding.side)) : undefined);
  const startFixed = fixed(startShape, line.startBinding, startPort);
  const endFixed = fixed(endShape, line.endBinding, endPort);
  const startAim = bends[0] ?? endFixed ?? (endShape ? boxCenter(nodeBounds(endShape)) : rawEnd);
  const endAim =
    bends.at(-1) ?? startFixed ?? (startShape ? boxCenter(nodeBounds(startShape)) : rawStart);
  const place = (
    shape: StyledShape | undefined,
    binding: Binding | null | undefined,
    fixedPoint: Point | undefined,
    aim: Point,
    raw: Point,
  ) => {
    if (!shape) {
      return raw;
    }
    if (fixedPoint && binding?.side) {
      return clearOf(shape, fixedPoint, SIDE_DIRECTION[binding.side]);
    }
    const point = boundaryPoint(shape, aim);
    const c = boxCenter(nodeBounds(shape));
    return clearOf(shape, point, { x: point.x - c.x, y: point.y - c.y });
  };
  const start = place(startShape, line.startBinding, startFixed, startAim, rawStart);
  const end = place(endShape, line.endBinding, endFixed, endAim, rawEnd);
  return { ...line, x1: start.x, y1: start.y, x2: end.x, y2: end.y };
}

// Gap between an attached end and the outer edge of the shape's border.
export const ATTACH_GAP = 1;

// Moves an end on a shape's outline out along `direction`, past half the
// shape's border width plus ATTACH_GAP, so the line stops just short of it.
function clearOf(shape: StyledShape, point: Point, direction: Point): Point {
  const len = Math.hypot(direction.x, direction.y);
  if (len === 0) {
    return point;
  }
  const border = shape.style.strokeStyle === "none" ? 0 : shape.style.strokeWidth / 2;
  const by = border + ATTACH_GAP;
  return { x: point.x + (direction.x / len) * by, y: point.y + (direction.y / len) * by };
}

// A route that steps aside just before an end (a turn less than JOG_LIMIT
// before the end's stub — the way past a neighbour was a little off the
// port): the port moves along its side by that step, if it has the room, and
// the line is routed again. The new route is kept when it has fewer bends.
function straightenEnds(
  line: StyledLine,
  routed: StyledLine,
  groups: ReadonlyMap<string, Port[]>,
  shapes: ReadonlyMap<string, StyledShape>,
  points: Map<string, PortPlacement>,
  others: RoutedSegments,
): StyledLine {
  if (line.style.routing !== "orthogonal") {
    return routed;
  }
  const sides = lineSides(line, shapes);
  const { room, move } = portMover(groups, shapes, points);
  let best = routed;
  for (const end of ["start", "end"] as const) {
    const side = sides[end];
    const binding = end === "start" ? line.startBinding : line.endBinding;
    const shape = boundShape(binding, shapes);
    const key = portPointKey(line.id, end);
    const placement = points.get(key);
    if (!side || !shape || !placement) {
      continue;
    }
    const path = linePath(best);
    if (path.length < 4) {
      continue;
    }
    // The end, the bend before it (the stub's far end) and the one before that.
    const [, near, far] = end === "start" ? path : [...path].reverse();
    const along = side === "top" || side === "bottom" ? "x" : "y";
    const across = along === "x" ? "y" : "x";
    const step = (far as Point)[along] - (near as Point)[along];
    // A jog: the segment after the stub runs along the side (perpendicular to
    // the stub) and is short.
    if (
      step === 0 ||
      Math.abs(step) >= JOG_LIMIT ||
      Math.abs((far as Point)[across] - (near as Point)[across]) > 1e-6
    ) {
      continue;
    }
    const to = placement.point[along] + step;
    const r = room(line.id, end, side);
    if (!r || to < r[0] || to > r[1]) {
      continue;
    }
    move(line.id, end, shape.id, side, to);
    const again = resolveLine(line, shapes, points, others);
    if ((again.points?.length ?? 0) < (best.points?.length ?? 0)) {
      best = again;
    } else {
      points.set(key, placement); // no better: put the port back
    }
  }
  return best;
}

// Resolves every line in a node list (z-order unchanged).
export function resolveConnectors(nodes: readonly StyledNode[]): StyledNode[] {
  const shapes = shapeMap(nodes);
  const groups = portGroups(nodes, shapes);
  const ports = portPoints(groups, shapes);
  placeOnBlockPorts(nodes, shapes, ports);
  alignFacingPorts(nodes, groups, shapes, ports);
  // In z-order: each orthogonal route knows the ones routed before it and
  // avoids crossing them where a short detour does. (Routing everything once
  // more against all the others crossed more: pairs dodged each other.)
  const routed = new RoutedSegments();
  const resolved = nodes.map((node) => {
    if (node.type !== "line") {
      return node;
    }
    const line = straightenEnds(
      node,
      resolveLine(node, shapes, ports, routed),
      groups,
      shapes,
      ports,
      routed,
    );
    if (line.style.routing === "orthogonal") {
      const path = linePath(line);
      for (let k = 1; k < path.length; k++) {
        routed.add(path[k - 1] as Point, path[k] as Point);
      }
    }
    return line;
  });
  // Orthogonal connectors sharing a track are spread apart.
  const orthogonal = resolved.flatMap((node, index) =>
    node.type === "line" && node.style.routing === "orthogonal" ? [index] : [],
  );
  if (orthogonal.length < 2) {
    return resolved;
  }
  const nudged = nudgePaths(orthogonal.map((index) => linePath(resolved[index] as StyledLine)));
  orthogonal.forEach((index, i) => {
    const line = resolved[index] as StyledLine;
    resolved[index] = { ...line, points: (nudged[i] as Point[]).slice(1, -1) };
  });
  return resolved;
}

// Lines in `nodes` attached to any of `ids`.
export function linesBoundTo(nodes: readonly StyledNode[], ids: ReadonlySet<string>): StyledLine[] {
  return nodes.filter(
    (node): node is StyledLine =>
      node.type === "line" &&
      (ids.has(node.startBinding?.nodeId ?? "") || ids.has(node.endBinding?.nodeId ?? "")),
  );
}
