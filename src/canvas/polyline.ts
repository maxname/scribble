// Editing bend points of lines (pure, world coordinates).
import {
  constrainAngle,
  distanceToSegment,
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

// Midpoints of the path segments: where new bends can be pulled out.
export function segmentMidpoints(line: LineNode): Point[] {
  const path = linePath(line);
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
  { constrain = false } = {},
): LineNode {
  const points = [...(line.points ?? [])];
  const previous = linePath(line)[index] as Point; // path[index] precedes points[index]
  let at = snapPoint(pointer);
  if (constrain) {
    at = snapPoint(constrainAngle(previous, at));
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
