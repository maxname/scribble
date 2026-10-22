// How the canvas answers a pointer that only hovers (pure; editor.ts draws
// it): the «+» round a block — shown at once round the selected block, after
// a rest of `PLUS_DELAY_MS` round a merely hovered one —, where each «+» may
// go without landing on what is drawn there, how big the rings are at a
// zoom, and the chip a hovered diagram gets. All in screen px.

import { type Box, distanceToSegment, type Point, SIDES, type Side } from "./geometry";

// How long (ms) the pointer rests on a block that is not selected before
// its «+» show.
export const PLUS_DELAY_MS = 600;
// No «+» round a block shorter than this on screen (its short side).
export const PLUS_MIN_SIDE = 40;
// The rings' radius at 100 % and the range it is kept in as the view zooms
// (14–20 px across), and the gap between a ring and its block's side.
const PLUS_RADIUS = 10;
const PLUS_RADIUS_MIN = 7;
const PLUS_GAP = 5;
const PLUS_GAP_MIN = 3;

export interface PlusSize {
  radius: number;
  // From the block's side to the ring's centre.
  offset: number;
}

// The rings at a zoom: as big as at 100 % from there up, smaller when zoomed
// out down to 14 px across.
export function plusSize(zoom: number): PlusSize {
  const radius = Math.max(PLUS_RADIUS_MIN, Math.min(PLUS_RADIUS, PLUS_RADIUS * zoom));
  const gap = Math.max(PLUS_GAP_MIN, Math.min(PLUS_GAP, PLUS_GAP * zoom));
  return { radius, offset: radius + gap };
}

// What a «+» must not land on, near the block (screen px): lines as drawn
// (arrowheads at their ends), boxes drawn over the canvas (line labels,
// containers' and frames' names and tags), other blocks — kept a ring's
// width clear of, so two neighbours' «+» never crowd the gap between them —
// and the borders of containers and frames.
export interface PlusObstacles {
  paths: readonly (readonly Point[])[];
  boxes: readonly Box[];
  blocks: readonly Box[];
  borders: readonly Box[];
}

const CLEAR = 3;
// Arrowheads reach further from the line near its ends.
const HEAD_CLEAR = 7;
const HEAD_REACH = 14;
// Where along a side a «+» is tried, middle first.
const ALONG = [0.5, 0.3, 0.7, 0.18, 0.82];

const circleMeetsBox = (c: Point, r: number, box: Box): boolean => {
  const dx = Math.max(box.x - c.x, 0, c.x - (box.x + box.width));
  const dy = Math.max(box.y - c.y, 0, c.y - (box.y + box.height));
  return dx * dx + dy * dy <= r * r;
};

const grow = (box: Box, by: number): Box => ({
  x: box.x - by,
  y: box.y - by,
  width: box.width + 2 * by,
  height: box.height + 2 * by,
});

// How far a point is from a box's outline (inside or out).
function distanceToBorder(p: Point, box: Box): number {
  const corners: Point[] = [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x + box.width, y: box.y + box.height },
    { x: box.x, y: box.y + box.height },
  ];
  return Math.min(...corners.map((a, i) => distanceToSegment(p, a, corners[(i + 1) % 4] as Point)));
}

// Whether `inner` lies wholly in `outer` (a block on a backdrop block: that
// one is kept clear of by its border, like a container's).
export function boxHolds(outer: Box, inner: Box): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

// Whether a ring of radius `r` at `c` would cover something drawn.
export function plusBlocked(c: Point, r: number, obstacles: PlusObstacles): boolean {
  for (const path of obstacles.paths) {
    const first = path[0];
    const last = path[path.length - 1];
    if (!first || !last) continue;
    const nearEnd =
      Math.hypot(c.x - first.x, c.y - first.y) <= HEAD_REACH + r ||
      Math.hypot(c.x - last.x, c.y - last.y) <= HEAD_REACH + r;
    const clear = r + (nearEnd ? HEAD_CLEAR : CLEAR);
    for (let i = 1; i < path.length; i++) {
      if (distanceToSegment(c, path[i - 1] as Point, path[i] as Point) <= clear) return true;
    }
  }
  if (obstacles.boxes.some((box) => circleMeetsBox(c, r, grow(box, 2)))) return true;
  if (obstacles.blocks.some((box) => circleMeetsBox(c, r, grow(box, 2 * r)))) return true;
  return obstacles.borders.some((box) => distanceToBorder(c, box) <= r + 2);
}

// Where a block's «+» go (screen): just outside each side, at its middle or,
// when something drawn is there, the nearest free spot along that side; a
// side with no free spot (or in `skip`) gets none. None at all round a block
// too small on screen.
export function plusPlaces(
  block: Box,
  size: PlusSize,
  obstacles: PlusObstacles,
  skip: readonly Side[] = [],
): Partial<Record<Side, Point>> {
  const places: Partial<Record<Side, Point>> = {};
  if (Math.min(block.width, block.height) < PLUS_MIN_SIDE) return places;
  const { radius: r, offset } = size;
  for (const side of SIDES) {
    if (skip.includes(side)) continue;
    const across = side === "top" || side === "bottom";
    const length = across ? block.width : block.height;
    const start = across ? block.x : block.y;
    const out =
      side === "top"
        ? block.y - offset
        : side === "bottom"
          ? block.y + block.height + offset
          : side === "left"
            ? block.x - offset
            : block.x + block.width + offset;
    const tried = new Set<number>();
    for (const t of ALONG) {
      // Kept off the corners by a ring's width.
      const along = Math.max(start + 2 * r, Math.min(start + length - 2 * r, start + length * t));
      const key = Math.round(along);
      if (tried.has(key)) continue;
      tried.add(key);
      const at = across ? { x: along, y: out } : { x: out, y: along };
      if (!plusBlocked(at, r, obstacles)) {
        places[side] = at;
        break;
      }
    }
  }
  return places;
}

// The «+» under a screen point, if any (a little more than the ring).
export function plusUnder(
  places: Partial<Record<Side, Point>>,
  size: PlusSize,
  p: Point,
): Side | null {
  for (const side of SIDES) {
    const at = places[side];
    if (at && Math.hypot(at.x - p.x, at.y - p.y) <= size.radius + 2) return side;
  }
  return null;
}

// Whose «+» show while the pointer hovers: `shown` (a block id or null) and
// a block waiting for its rest to end (`pending`, since when).
export interface PlusState {
  shown: string | null;
  pending: { id: string; since: number } | null;
}

export const NO_PLUS: PlusState = { shown: null, pending: null };

// The next state for the block the pointer is on (`hovered`, or held by its
// «+» — editor.ts decides), at `now`: the selected block's «+» at once, a
// block already shown keeps them, another block waits `PLUS_DELAY_MS` (the
// wait restarts when the pointer goes to another block, and ends when it
// leaves).
export function nextPlus(
  state: PlusState,
  hovered: string | null,
  selected: string | null,
  now: number,
): PlusState {
  if (!hovered) return NO_PLUS;
  if (hovered === selected || hovered === state.shown) return { shown: hovered, pending: null };
  const since = state.pending?.id === hovered ? state.pending.since : now;
  if (now - since >= PLUS_DELAY_MS) return { shown: hovered, pending: null };
  return { shown: null, pending: { id: hovered, since } };
}

// How long (ms) until a waiting block's «+» are due, or null.
export function plusWake(state: PlusState, now: number): number | null {
  return state.pending ? Math.max(0, state.pending.since + PLUS_DELAY_MS - now) : null;
}

// The chip by a hovered diagram (not selected): its kind and how to go in.
export function diagramHoverChip(name: string): string {
  return `${name} · двойной клик — редактировать`;
}
