// Pure path math for drawing styled nodes: outlines (with rounded corners),
// dashes, dots, arrowheads and fill patterns. World coordinates throughout.
import { type Box, type CanvasNode, linePath, type Point, trianglePoints } from "./geometry";
import { shapeSilhouette } from "./shapes";
import { stickerOutline } from "./sticker";
import type { ArrowHead, StrokeStyle } from "./style";

export interface Outline {
  points: Point[];
  closed: boolean;
}

// Max distance between samples on curves, in world px.
const CURVE_STEP = 2;

const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const scale = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });
const length = (a: Point) => Math.hypot(a.x, a.y);
const lerp = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

function unit(a: Point): Point {
  const len = length(a);
  return len === 0 ? { x: 1, y: 0 } : scale(a, 1 / len);
}

// Circular arc of `radius` replacing the corner at `p` (between the edges to
// `prev` and `next`). The radius shrinks where an edge is too short to fit it
// (at most half of each adjacent edge). A degenerate corner stays a point.
function cornerArc(prev: Point, p: Point, next: Point, radius: number): Point[] {
  const toPrev = sub(prev, p);
  const toNext = sub(next, p);
  const lenPrev = length(toPrev);
  const lenNext = length(toNext);
  const u1 = unit(toPrev);
  const u2 = unit(toNext);
  const angle = Math.acos(Math.max(-1, Math.min(1, u1.x * u2.x + u1.y * u2.y)));
  if (radius <= 0 || lenPrev === 0 || lenNext === 0 || angle < 1e-6 || Math.PI - angle < 1e-6) {
    return [p];
  }
  const tanHalf = Math.tan(angle / 2);
  const distance = Math.min(radius / tanHalf, lenPrev / 2, lenNext / 2);
  const r = distance * tanHalf;
  const from = add(p, scale(u1, distance));
  const to = add(p, scale(u2, distance));
  const center = add(p, scale(unit(add(u1, u2)), r / Math.sin(angle / 2)));
  const a1 = Math.atan2(from.y - center.y, from.x - center.x);
  let sweep = Math.atan2(to.y - center.y, to.x - center.x) - a1;
  if (sweep > Math.PI) sweep -= 2 * Math.PI;
  if (sweep < -Math.PI) sweep += 2 * Math.PI;
  const steps = Math.max(2, Math.min(64, Math.ceil((Math.abs(sweep) * r) / CURVE_STEP)));
  return Array.from({ length: steps + 1 }, (_, s) => {
    const a = a1 + (sweep * s) / steps;
    return { x: center.x + r * Math.cos(a), y: center.y + r * Math.sin(a) };
  });
}

// Polygon with circular arcs of `radius` in its corners.
export function roundedPolygon(corners: readonly Point[], radius: number): Point[] {
  if (radius <= 0) {
    return [...corners];
  }
  const n = corners.length;
  return corners.flatMap((p, i) =>
    cornerArc(corners[(i + n - 1) % n] as Point, p, corners[(i + 1) % n] as Point, radius),
  );
}

// Open polyline with rounded bends (the ends stay where they are).
export function roundedPolyline(points: readonly Point[], radius: number): Point[] {
  if (radius <= 0 || points.length < 3) {
    return [...points];
  }
  return [
    points[0] as Point,
    ...points
      .slice(1, -1)
      .flatMap((p, i) => cornerArc(points[i] as Point, p, points[i + 2] as Point, radius)),
    points.at(-1) as Point,
  ];
}

export function ellipsePoints(box: Box): Point[] {
  const rx = box.width / 2;
  const ry = box.height / 2;
  const perimeter = 2 * Math.PI * Math.sqrt((rx * rx + ry * ry) / 2);
  const steps = Math.max(24, Math.min(360, Math.ceil(perimeter / CURVE_STEP)));
  const cx = box.x + rx;
  const cy = box.y + ry;
  return Array.from({ length: steps }, (_, i) => {
    const a = (2 * Math.PI * i) / steps;
    return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
  });
}

// Frames are sheets with a light, fixed rounding (their radius is not edited).
export const FRAME_RADIUS = 3;
// Security zones' corners.
export const ZONE_RADIUS = 10;
// Tables' corners (er.ts).
export const TABLE_RADIUS = 6;

export function nodeOutline(node: CanvasNode, radius: number): Outline {
  switch (node.type) {
    case "line":
      // The raw vertices: arrowheads need the end segments; drawLine rounds the bends.
      return { points: linePath(node), closed: false };
    case "ellipse":
      return { points: ellipsePoints(node), closed: true };
    case "shape":
      return { points: shapeSilhouette(node.kind ?? "process", node), closed: true };
    case "triangle":
      return { points: roundedPolygon(trianglePoints(node), radius), closed: true };
    case "sticker":
      return { points: stickerOutline(node), closed: true };
    case "steps":
    case "callout":
    case "sequence":
    case "mindmap":
    case "datamodel":
      return {
        points: [
          { x: node.x, y: node.y },
          { x: node.x + node.width, y: node.y },
          { x: node.x + node.width, y: node.y + node.height },
          { x: node.x, y: node.y + node.height },
        ],
        closed: true,
      };
    case "rect":
    case "frame":
    case "zone":
    case "container":
    case "lanes":
    case "table": {
      const right = node.x + node.width;
      const bottom = node.y + node.height;
      const corners = [
        { x: node.x, y: node.y },
        { x: right, y: node.y },
        { x: right, y: bottom },
        { x: node.x, y: bottom },
      ];
      return {
        points: roundedPolygon(
          corners,
          node.type === "frame"
            ? FRAME_RADIUS
            : node.type === "zone"
              ? ZONE_RADIUS
              : node.type === "table"
                ? TABLE_RADIUS
                : radius,
        ),
        closed: true,
      };
    }
  }
}

// On/off lengths of a dashed stroke, scaled with the width so thick lines stay
// readable. `null` for strokes that are not dashed (solid, dotted, none).
export function dashPattern(style: StrokeStyle, width: number): number[] | null {
  switch (style) {
    case "dashed":
      return [4 * width + 2, 2 * width + 4];
    case "longdash":
      return [8 * width + 8, 3 * width + 6];
    case "dashdot":
      // The "dot" is a tiny dash: with round caps it renders as a dot.
      return [6 * width + 6, 2 * width + 3, 0.01, 2 * width + 3];
    default:
      return null;
  }
}

// The path moved `distance` to its left (negative: right), corners mitred —
// one rail of a double line. A closed path stays closed.
export function offsetPolyline(
  points: readonly Point[],
  distance: number,
  closed: boolean,
): Point[] {
  const n = points.length;
  if (n < 2) return [...points];
  const normal = (a: Point, b: Point) => {
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
  };
  return points.map((p, i) => {
    const prev = points[i - 1] ?? (closed ? points[n - 1] : undefined);
    const next = points[i + 1] ?? (closed ? points[0] : undefined);
    const a = prev ? normal(prev, p) : null;
    const b = next ? normal(p, next) : null;
    if (!a || !b) {
      const m = (a ?? b) as Point;
      return { x: p.x + m.x * distance, y: p.y + m.y * distance };
    }
    // The mitre: along the bisector, longer by 1 / cos(half the turn).
    const mx = a.x + b.x;
    const my = a.y + b.y;
    const len = Math.hypot(mx, my);
    if (len < 1e-6) return { x: p.x + a.x * distance, y: p.y + a.y * distance };
    const scale = Math.min(4, 2 / (len * len)) * distance;
    return { x: p.x + mx * scale, y: p.y + my * scale };
  });
}

export function dotSpacing(width: number): number {
  return 2 * width + 4;
}

function closedPath(outline: Outline): Point[] {
  const first = outline.points[0];
  return outline.closed && first ? [...outline.points, first] : outline.points;
}

// Splits a path into dashes (each a polyline) following an on/off `pattern`,
// continuing it across corners.
export function dashSegments(outline: Outline, pattern: readonly number[]): Point[][] {
  const path = closedPath(outline);
  const segments: Point[][] = [];
  if (path.length < 2 || pattern.length < 2 || pattern.some((value) => value <= 0)) {
    return segments;
  }
  let index = 0;
  let remaining = pattern[0] as number;
  let current: Point[] = [path[0] as Point];
  for (let i = 1; i < path.length; i++) {
    let a = path[i - 1] as Point;
    const b = path[i] as Point;
    let left = length(sub(b, a));
    while (left > 1e-9) {
      const step = Math.min(remaining, left);
      const p = lerp(a, b, step / left);
      const drawing = index % 2 === 0;
      if (drawing) {
        current.push(p);
      }
      remaining -= step;
      left -= step;
      a = p;
      if (remaining <= 1e-9) {
        if (drawing) {
          segments.push(current);
        }
        index = (index + 1) % pattern.length;
        remaining = pattern[index] as number;
        current = [p];
      }
    }
  }
  if (index % 2 === 0 && current.length > 1) {
    segments.push(current);
  }
  return segments;
}

// Arc lengths along an open path, and where on it a point is.
function measure(path: readonly Point[]) {
  const along = [0];
  for (let i = 1; i < path.length; i++) {
    along.push((along[i - 1] as number) + length(sub(path[i] as Point, path[i - 1] as Point)));
  }
  const total = along.at(-1) as number;
  // Arc length of the nearest place on the path.
  const locate = (p: Point): number => {
    let best = { s: 0, d: Number.POSITIVE_INFINITY };
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1] as Point;
      const ab = sub(path[i] as Point, a);
      const l2 = ab.x * ab.x + ab.y * ab.y;
      const u =
        l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / l2));
      const d = length(sub(p, add(a, scale(ab, u))));
      if (d < best.d) {
        best = { s: (along[i - 1] as number) + Math.sqrt(l2) * u, d };
      }
    }
    return best.s;
  };
  return { along, total, locate };
}

// The stretches `half` long on both sides of each gap's place `s` on the
// path, merged, in order (arc lengths).
function gapIntervals(
  gaps: readonly { s: number; half: number }[],
  total: number,
): [number, number][] {
  const cuts = gaps
    .map(({ s, half }) => [Math.max(0, s - half), Math.min(total, s + half)] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const cut of cuts) {
    const last = merged.at(-1);
    if (last && cut[0] <= last[1]) {
      last[1] = Math.max(last[1], cut[1]);
    } else {
      merged.push([...cut]);
    }
  }
  return merged;
}

// Cuts gaps out of an open path: each `{point, half}` removes the stretch
// `half` long on both sides of the place on the path nearest to `point`.
// Returns the remaining pieces (each a polyline).
export function cutPath(
  path: readonly Point[],
  gaps: readonly { point: Point; half: number }[],
): Point[][] {
  if (gaps.length === 0 || path.length < 2) {
    return [[...path]];
  }
  const { along, total, locate } = measure(path);
  const located = gaps.map(({ point, half }) => ({ s: locate(point), half }));
  const pieces: Point[][] = [];
  let from = 0;
  for (const [start, end] of [...gapIntervals(located, total), [total, total]]) {
    if ((start as number) - from > 1e-6) {
      pieces.push(slice(path, along, from, start as number));
    }
    from = Math.max(from, end as number);
  }
  return pieces;
}

// The faded stretches round gaps (what cutPath removed), as straight pieces
// over which the opacity changes linearly (to be drawn with a gradient):
// `floor` within `clear` of a gap, rising linearly to 1 at `half`; where
// fades of gaps close together meet, the lower wins. Fully transparent pieces
// are left out.
export interface FadePiece {
  from: Point;
  to: Point;
  alphaFrom: number;
  alphaTo: number;
}

export function fadeRuns(
  path: readonly Point[],
  gaps: readonly { point: Point; clear: number; half: number }[],
  floor = 0,
): FadePiece[] {
  if (gaps.length === 0 || path.length < 2) {
    return [];
  }
  const { along, total, locate } = measure(path);
  const centres = gaps.map((gap) => ({ ...gap, s: locate(gap.point) })).sort((a, b) => a.s - b.s);
  // Where the opacity stops being linear: the fades' ends, path corners, and
  // where the rise of one gap's fade meets the fall of the next one's. Only
  // those strictly inside a gap's stretch are cuts, so the ones off the path
  // are left out straight away; the rest are sorted once.
  const breaks: number[] = [];
  const addBreak = (b: number) => {
    if (b > 0 && b < total) {
      breaks.push(b);
    }
  };
  for (const { s, clear, half } of centres) {
    addBreak(s - half);
    addBreak(s - clear);
    addBreak(s + clear);
    addBreak(s + half);
  }
  for (const s of along) {
    addBreak(s);
  }
  for (let i = 1; i < centres.length; i++) {
    const a = centres[i - 1] as (typeof centres)[number];
    const b = centres[i] as (typeof centres)[number];
    addBreak((a.s + b.s + a.clear - b.clear) / 2);
  }
  breaks.sort((a, b) => a - b);
  // The cuts come in ascending order (the stretches do, and the breaks within
  // each), so the opacity and the points are found sweeping along the path
  // once: sorting aside, linear in the gaps (it was quadratic).
  const alphaAt = fadeSweep(centres, floor);
  const pointAt = pathWalker(path, along);
  const pieces: FadePiece[] = [];
  let next = 0;
  for (const [start, end] of gapIntervals(centres, total)) {
    const low = start + 1e-6;
    const high = end - 1e-6;
    while (next < breaks.length && !((breaks[next] as number) > low)) {
      next++;
    }
    let from = { alpha: alphaAt(start), point: pointAt(start) };
    const cutAt = (s: number) => {
      const to = { alpha: alphaAt(s), point: pointAt(s) };
      if (!(from.alpha < 0.01 && to.alpha < 0.01)) {
        pieces.push({ from: from.point, to: to.point, alphaFrom: from.alpha, alphaTo: to.alpha });
      }
      from = to;
    };
    for (; next < breaks.length && (breaks[next] as number) < high; next++) {
      if (breaks[next] !== breaks[next - 1]) {
        cutAt(breaks[next] as number); // each value once
      }
    }
    cutAt(end);
  }
  return pieces;
}

// The opacity over a path's gaps at arc length `s` (as fadeRuns describes
// it), for `s` asked in ascending order: only the gaps whose fade reaches
// that far are looked at, kept in a short list as `s` moves on.
function fadeSweep(
  centres: readonly { s: number; clear: number; half: number }[],
  floor: number,
): (s: number) => number {
  // A gap's fade is below 1 only nearer to it than clear + max(half - clear,
  // 1e-6); a margin far above rounding keeps every such gap in.
  const reaches = centres
    .map((gap) => {
      const reach = gap.clear + Math.max(gap.half - gap.clear, 1e-6);
      const margin = 1 + (Math.abs(gap.s) + Math.abs(reach)) * 1e-9;
      return { gap, from: gap.s - reach - margin, to: gap.s + reach + margin };
    })
    .sort((a, b) => a.from - b.from);
  type Reach = (typeof reaches)[number];
  const active: Reach[] = [];
  let next = 0;
  return (s) => {
    while (next < reaches.length && (reaches[next] as Reach).from <= s) {
      active.push(reaches[next++] as Reach);
    }
    let lowest = 1; // the gaps out of reach
    let kept = 0;
    for (const entry of active) {
      if (entry.to < s) {
        continue; // passed for good
      }
      active[kept++] = entry;
      const { s: c, clear, half } = entry.gap;
      lowest = Math.min(
        lowest,
        Math.max(0, Math.min(1, (Math.abs(s - c) - clear) / Math.max(half - clear, 1e-6))),
      );
    }
    active.length = kept;
    return floor + (1 - floor) * lowest;
  };
}

// The point at arc length `s` on a path of at least two points (`along`:
// the arc lengths of its points): on the first segment reaching `s`, else
// the last. The segment is looked for from the one found before, so arc
// lengths asked in order cost O(1) each.
function pathWalker(path: readonly Point[], along: readonly number[]): (s: number) => Point {
  const last = path.length - 1;
  let i = 1;
  return (s) => {
    while (i < last && !(s <= (along[i] as number))) {
      i++;
    }
    while (i > 1 && s <= (along[i - 1] as number)) {
      i--;
    }
    const s0 = along[i - 1] as number;
    const s1 = along[i] as number;
    return lerp(path[i - 1] as Point, path[i] as Point, s1 === s0 ? 0 : (s - s0) / (s1 - s0));
  };
}

// The part of `path` (at least two points) between arc lengths `from` and
// `to`.
function slice(
  path: readonly Point[],
  along: readonly number[],
  from: number,
  to: number,
): Point[] {
  const at = pathWalker(path, along);
  const points = [at(from)];
  for (let i = 1; i < path.length - 1; i++) {
    const s = along[i] as number;
    if (s > from && s < to) {
      points.push(path[i] as Point);
    }
  }
  points.push(at(to));
  return points;
}

// Evenly spaced points along a path (a dot every `spacing`).
export function dotsAlong(outline: Outline, spacing: number): Point[] {
  const path = closedPath(outline);
  const dots: Point[] = [];
  if (path.length === 0 || spacing <= 0) {
    return dots;
  }
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    total += length(sub(path[i] as Point, path[i - 1] as Point));
  }
  // Closed paths: spread the dots so the seam has the same spacing.
  const count = outline.closed
    ? Math.max(1, Math.round(total / spacing))
    : Math.floor(total / spacing) + 1;
  const step = outline.closed || count <= 1 ? total / count : total / (count - 1) || 0;
  let segment = 1;
  let walked = 0;
  for (let k = 0; k < count; k++) {
    const target = k * step;
    while (segment < path.length - 1) {
      const len = length(sub(path[segment] as Point, path[segment - 1] as Point));
      if (walked + len >= target) break;
      walked += len;
      segment++;
    }
    const a = path[segment - 1] as Point;
    const b = path[segment] ?? a;
    const len = length(sub(b, a));
    dots.push(len === 0 ? a : lerp(a, b, Math.min(1, (target - walked) / len)));
  }
  return dots;
}

export type HeadShape =
  | { kind: "open"; points: Point[] }
  | { kind: "filled"; points: Point[] }
  | { kind: "circle"; center: Point; radius: number };

export function arrowSize(strokeWidth: number): number {
  return 6 + strokeWidth * 3;
}

// Arrowhead at `tip` for a line coming from `from`. `inset` is how far the
// line itself should stop short of the tip so it ends inside the head.
export function arrowHead(
  head: ArrowHead,
  tip: Point,
  from: Point,
  strokeWidth: number,
): { shape: HeadShape | null; inset: number } {
  const size = arrowSize(strokeWidth);
  const u = unit(sub(tip, from));
  const n = { x: -u.y, y: u.x };
  const back = sub(tip, scale(u, size));
  switch (head) {
    case "none":
      return { shape: null, inset: 0 };
    case "arrow":
      return {
        shape: {
          kind: "open",
          points: [add(back, scale(n, size / 2)), tip, sub(back, scale(n, size / 2))],
        },
        inset: 0,
      };
    case "triangle": {
      // Half the size of the other heads: a filled triangle reads heavier.
      const half = size / 2;
      const base = sub(tip, scale(u, half));
      return {
        shape: {
          kind: "filled",
          points: [tip, add(base, scale(n, half / 2)), sub(base, scale(n, half / 2))],
        },
        inset: half / 2,
      };
    }
    case "diamond": {
      const middle = sub(tip, scale(u, size / 2));
      return {
        shape: {
          kind: "filled",
          points: [tip, add(middle, scale(n, size / 3)), back, sub(middle, scale(n, size / 3))],
        },
        inset: size / 2,
      };
    }
    case "circle":
      return {
        shape: { kind: "circle", center: sub(tip, scale(u, size / 3)), radius: size / 3 },
        inset: size / 3,
      };
  }
}

// Shortens a path's first and last segments (for arrowheads); an end segment
// too short for its inset is kept whole.
export function insetPath(path: readonly Point[], insetStart: number, insetEnd: number): Point[] {
  if (path.length === 2) {
    return insetSegment(path[0] as Point, path[1] as Point, insetStart, insetEnd);
  }
  const result = [...path];
  const shorten = (from: number, toward: number, inset: number) => {
    const a = path[from] as Point;
    const b = path[toward] as Point;
    const len = length(sub(b, a));
    if (inset > 0 && inset < len) {
      result[from] = lerp(a, b, inset / len);
    }
  };
  shorten(0, 1, insetStart);
  shorten(path.length - 1, path.length - 2, insetEnd);
  return result;
}

// Shortens a segment at both ends; a segment too short for both insets is kept whole.
export function insetSegment(a: Point, b: Point, insetA: number, insetB: number): [Point, Point] {
  const len = length(sub(b, a));
  if (len === 0 || insetA + insetB >= len) {
    return [a, b];
  }
  return [lerp(a, b, insetA / len), lerp(a, b, 1 - insetB / len)];
}

// Pattern fills are drawn over the shape's bounds and clipped to the shape.
// Lines and dots sit on a world-aligned lattice so neighbouring shapes match.
export const PATTERN_SPACING = 8;

export function hatchLines(box: Box, cross: boolean, spacing = PATTERN_SPACING): [Point, Point][] {
  const lines: [Point, Point][] = [];
  const top = box.y;
  const bottom = box.y + box.height;
  // "/" lines: x + y = k.
  for (
    let k = Math.floor((box.x + top) / spacing) * spacing;
    k <= box.x + box.width + bottom;
    k += spacing
  ) {
    lines.push([
      { x: k - top, y: top },
      { x: k - bottom, y: bottom },
    ]);
  }
  if (cross) {
    // "\" lines: x - y = k.
    for (
      let k = Math.floor((box.x - bottom) / spacing) * spacing;
      k <= box.x + box.width - top;
      k += spacing
    ) {
      lines.push([
        { x: k + top, y: top },
        { x: k + bottom, y: bottom },
      ]);
    }
  }
  return lines;
}

export function dotGrid(box: Box, spacing = PATTERN_SPACING): Point[] {
  const dots: Point[] = [];
  const half = spacing / 2;
  for (
    let y = Math.floor(box.y / spacing) * spacing + half;
    y <= box.y + box.height;
    y += spacing
  ) {
    for (
      let x = Math.floor(box.x / spacing) * spacing + half;
      x <= box.x + box.width;
      x += spacing
    ) {
      if (x >= box.x && y >= box.y) {
        dots.push({ x, y });
      }
    }
  }
  return dots;
}
