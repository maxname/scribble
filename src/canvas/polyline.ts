// Editing bend points of lines (pure, world coordinates). A curved line is
// edited by its control polygon — its ends and bends —, not by the curve
// drawn through them (curve.ts).
import { curveOf } from "./curve";
import {
  type Box,
  constrainAngle,
  distanceToSegment,
  GRID,
  type LineNode,
  linePath,
  type Point,
  snapPoint,
} from "./geometry";

// Hard cap on bends per line (keeps documents and hit tests cheap).
export const MAX_BENDS = 200;

// Index of the path segment (between path[i] and path[i+1]) nearest to `p`
// within `tolerance`, or -1.
export function segmentAt(line: LineNode, p: Point, tolerance: number): number {
  const path = linePath(line);
  let best = -1;
  let bestDistance = tolerance;
  for (let i = 0; i < path.length - 1; i++) {
    const distance = distanceToSegment(p, path[i] as Point, path[i + 1] as Point);
    if (distance <= bestDistance) {
      best = i;
      bestDistance = distance;
    }
  }
  return best;
}

// A line's ends and bends: its path, or a curve's control polygon.
export function controlPath(line: LineNode): Point[] {
  return [{ x: line.x1, y: line.y1 }, ...(line.points ?? []), { x: line.x2, y: line.y2 }];
}

// Midpoints of the segments between the ends and bends (on the curve, for a
// curved line): where new bends can be pulled out.
export function segmentMidpoints(line: LineNode): Point[] {
  const curve = curveOf(line);
  if (curve) {
    return curve.mids.slice();
  }
  const path = controlPath(line);
  return path.slice(1).map((b, i) => {
    const a = path[i] as Point;
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  });
}

// Inserts a bend on segment `segment` (so it becomes points[segment]).
export function insertBend(line: LineNode, segment: number, at: Point): LineNode {
  const points = [...(line.points ?? [])];
  if (points.length >= MAX_BENDS) {
    return line;
  }
  points.splice(segment, 0, at);
  return { ...line, points };
}

export function removeBend(line: LineNode, index: number): LineNode {
  const points = (line.points ?? []).filter((_, i) => i !== index);
  return { ...line, points };
}

// Moves bend `index` to the snapped pointer; `constrain` (Shift) keeps it at
// 0/45/90° from the previous vertex.
export function moveBend(
  line: LineNode,
  index: number,
  pointer: Point,
  { constrain = false, grid = GRID } = {},
): LineNode {
  const points = [...(line.points ?? [])];
  const previous = controlPath(line)[index] as Point; // path[index] precedes points[index]
  let at = snapPoint(pointer, grid);
  if (constrain) {
    at = snapPoint(constrainAngle(previous, at), grid);
  }
  points[index] = at;
  return { ...line, points };
}

// Drops bends that do nothing: on top of a neighbour, or on the straight line
// between their neighbours (dragging a bend back into line removes it).
export function simplifyBends(line: LineNode): LineNode {
  const points = line.points ?? [];
  if (points.length === 0) {
    return line;
  }
  const kept: Point[] = [];
  let previous: Point = { x: line.x1, y: line.y1 };
  const end: Point = { x: line.x2, y: line.y2 };
  points.forEach((p, i) => {
    const next = points[i + 1] ?? end;
    const cross =
      (p.x - previous.x) * (next.y - previous.y) - (p.y - previous.y) * (next.x - previous.x);
    const between = (p.x - previous.x) * (next.x - p.x) + (p.y - previous.y) * (next.y - p.y) >= 0;
    const redundant =
      (p.x === previous.x && p.y === previous.y) || (Math.abs(cross) < 1e-9 && between);
    if (!redundant) {
      kept.push(p);
      previous = p;
    }
  });
  return { ...line, points: kept };
}

// The parts of a polyline outside a box (e.g. a selection outline that must
// not cross the line's label): each segment is clipped (Liang–Barsky) and
// the pieces outside are chained back into polylines.
export function subtractBox(path: readonly Point[], box: Box): Point[][] {
  const pieces: Point[][] = [];
  let current: Point[] = [];
  const flush = () => {
    if (current.length > 1) {
      pieces.push(current);
    }
    current = [];
  };
  const add = (p: Point) => {
    const last = current.at(-1);
    if (!last || last.x !== p.x || last.y !== p.y) {
      current.push(p);
    }
  };
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i] as Point;
    const b = path[i + 1] as Point;
    const inside = clipSegment(a, b, box);
    const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    if (!inside) {
      add(a);
      add(b);
      continue;
    }
    const [t0, t1] = inside;
    if (t0 > 0) {
      add(a);
      add(at(t0));
    }
    flush();
    if (t1 < 1) {
      add(at(t1));
      add(b);
    }
  }
  flush();
  return pieces;
}

// The parameter interval [t0, t1] of segment a→b inside the box, or null.
function clipSegment(a: Point, b: Point, box: Box): [number, number] | null {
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
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return null;
      t0 = Math.max(t0, t);
    } else {
      if (t < t0) return null;
      t1 = Math.min(t1, t);
    }
  }
  return t1 > t0 ? [t0, t1] : null;
}
