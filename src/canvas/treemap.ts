// Container layouts (pure): a squarified treemap (Bruls, Huizing and van
// Wijk, 2000) — tiles with areas by weight, as square as the weights allow
// — and rows, full-width bands stacked top to bottom (a flowchart's lanes).
// Rectangles are whole pixels and fill their box exactly: tiles share edges
// up to the gap between them, and the outer ones touch the box.
import type { Box } from "./geometry";

export interface TreemapItem {
  id: string;
  // Any number; negative, NaN or infinite count as 0.
  weight: number;
}

export interface TreemapOptions {
  // Between neighbouring tiles (whole px; none at the box's edges).
  gap: number;
  // Each tile's room for its name: its area is at least this box's (the
  // squarified tiles are near-square, so its sides are not guaranteed).
  minSize: { width: number; height: number };
}

export interface LayoutRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Edges {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const clean = (value: number) => (Number.isFinite(value) && value > 0 ? value : 0);

// The box in whole pixels (its edges rounded, never inside out).
function pixelBox(box: Box): Edges {
  const x0 = Math.round(box.x);
  const y0 = Math.round(box.y);
  return {
    x0,
    y0,
    x1: Math.max(x0, Math.round(box.x + box.width)),
    y1: Math.max(y0, Math.round(box.y + box.height)),
  };
}

// The areas the tiles get out of `total`: proportional to the weights, but
// at least `min` each — the items under it get `min` and the rest share
// what is left by weight (repeated until no other one falls under it). All
// weights 0 → equal; no room for every item's `min` → equal.
export function treemapAreas(weights: readonly number[], total: number, min: number): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const w = weights.map(clean);
  const sum = w.reduce((a, b) => a + b, 0);
  if (total <= 0) return w.map(() => 0);
  if (sum === 0 || min * n >= total) return w.map(() => total / n);
  const fixed = new Array<boolean>(n).fill(false);
  for (;;) {
    let free = total;
    let weight = 0;
    let count = 0;
    for (let i = 0; i < n; i++) {
      if (fixed[i]) free -= min;
      else {
        weight += w[i] as number;
        count++;
      }
    }
    const share = (i: number) =>
      weight > 0 ? ((w[i] as number) / weight) * free : free / Math.max(1, count);
    let changed = false;
    for (let i = 0; i < n; i++) {
      if (!fixed[i] && share(i) < min) {
        fixed[i] = true;
        changed = true;
      }
    }
    if (!changed) return w.map((_, i) => (fixed[i] ? min : share(i)));
  }
}

// The worst aspect ratio of a row of `areas` laid along a side of `side`.
function worst(areas: readonly number[], side: number): number {
  const sum = areas.reduce((a, b) => a + b, 0);
  if (sum <= 0 || side <= 0) return Number.POSITIVE_INFINITY;
  const max = Math.max(...areas);
  const min = Math.min(...areas);
  if (min <= 0) return Number.POSITIVE_INFINITY;
  const s2 = sum * sum;
  const w2 = side * side;
  return Math.max((w2 * max) / s2, s2 / (w2 * min));
}

// Squarify `areas` (summing to the rect's area, largest first) into `rect`;
// each tile's edges, by the areas' order. Edges shared by neighbours are
// the same numbers, and the last row ends on the rect's far edge.
function squarify(areas: readonly number[], rect: Edges): Edges[] {
  const out: Edges[] = [];
  const r = { ...rect };
  let i = 0;
  while (i < areas.length) {
    const width = r.x1 - r.x0;
    const height = r.y1 - r.y0;
    // The row runs along the shorter side.
    const side = Math.min(width, height);
    const row = [areas[i] as number];
    let j = i + 1;
    while (j < areas.length && worst([...row, areas[j] as number], side) <= worst(row, side)) {
      row.push(areas[j] as number);
      j++;
    }
    const last = j >= areas.length;
    const sum = row.reduce((a, b) => a + b, 0);
    if (width >= height) {
      // A column on the left, tiles top to bottom.
      const x1 = last ? r.x1 : r.x0 + (height > 0 ? sum / height : 0);
      let y = r.y0;
      row.forEach((area, k) => {
        const y1 = k === row.length - 1 ? r.y1 : y + (sum > 0 ? (area / sum) * height : 0);
        out.push({ x0: r.x0, y0: y, x1, y1 });
        y = y1;
      });
      r.x0 = Math.min(x1, r.x1);
    } else {
      // A row on top, tiles left to right.
      const y1 = last ? r.y1 : r.y0 + (width > 0 ? sum / width : 0);
      let x = r.x0;
      row.forEach((area, k) => {
        const x1 = k === row.length - 1 ? r.x1 : x + (sum > 0 ? (area / sum) * width : 0);
        out.push({ x0: x, y0: r.y0, x1, y1 });
        x = x1;
      });
      r.y0 = Math.min(y1, r.y1);
    }
    i = j;
  }
  return out;
}

// A squarified treemap of `items` in `box`, one rectangle per item in the
// items' order. Larger weights come first (top left), equal ones in the
// items' order, so the same items always give the same tiles. Tiles' areas
// follow the weights after each has room for `minSize` (see
// `treemapAreas`), measured with half the gap round them; they are `gap`
// apart, whole pixels, and fill the box exactly. Degrades gracefully: one
// item fills the box; all weights 0 share it equally; a box too small for
// every item's `minSize` shares it equally; a box too small for the gaps
// gives tiles of width or height 0 (never negative) at their places.
export function treemapLayout(
  box: Box,
  items: readonly TreemapItem[],
  options: TreemapOptions,
): LayoutRect[] {
  if (items.length === 0) return [];
  const gap = Math.max(0, Math.round(clean(options.gap)));
  const edges = pixelBox(box);
  // Laid out in the box grown by the gap on the right and at the bottom,
  // each tile then giving the gap back on those sides: neighbours end up
  // exactly `gap` apart and the outer tiles on the box's edges.
  const grown = { ...edges, x1: edges.x1 + gap, y1: edges.y1 + gap };
  const area = (grown.x1 - grown.x0) * (grown.y1 - grown.y0);
  const minArea = (clean(options.minSize.width) + gap) * (clean(options.minSize.height) + gap);
  const areas = treemapAreas(
    items.map((item) => item.weight),
    area,
    minArea,
  );
  // Largest first; equal ones keep the items' order.
  const order = items
    .map((_, i) => i)
    .sort((a, b) => (areas[b] as number) - (areas[a] as number) || a - b);
  const tiles = squarify(
    order.map((i) => areas[i] as number),
    grown,
  );
  const result = new Array<LayoutRect>(items.length);
  order.forEach((index, k) => {
    const tile = tiles[k] as Edges;
    const x0 = Math.round(tile.x0);
    const y0 = Math.round(tile.y0);
    const x1 = Math.max(x0, Math.round(tile.x1) - gap);
    const y1 = Math.max(y0, Math.round(tile.y1) - gap);
    result[index] = {
      id: (items[index] as TreemapItem).id,
      x: Math.min(x0, edges.x1),
      y: Math.min(y0, edges.y1),
      width: Math.min(x1, edges.x1) - Math.min(x0, edges.x1),
      height: Math.min(y1, edges.y1) - Math.min(y0, edges.y1),
    };
  });
  return result;
}

export interface RowItem {
  id: string;
  // Requested height (whole px; negative counts as 0).
  height: number;
}

// The height `rows` need with `gap` between them.
export function rowsHeight(rows: readonly RowItem[], gap: number): number {
  const g = Math.max(0, Math.round(clean(gap)));
  return (
    rows.reduce((sum, row) => sum + Math.round(clean(row.height)), 0) +
    g * Math.max(0, rows.length - 1)
  );
}

// Full-width bands stacked from the box's top, `gap` apart, in the rows'
// order, each as tall as it asks; the last one also takes what is left when
// the box is taller. A box shorter than the rows need is not squeezed: the
// bands keep their heights and run past its bottom (`rowsHeight` says how
// tall it should be).
export function rowsLayout(box: Box, rows: readonly RowItem[], gap: number): LayoutRect[] {
  const edges = pixelBox(box);
  const g = Math.max(0, Math.round(clean(gap)));
  let y = edges.y0;
  return rows.map((row, i) => {
    let height = Math.round(clean(row.height));
    if (i === rows.length - 1) height = Math.max(height, edges.y1 - y);
    const rect = { id: row.id, x: edges.x0, y, width: edges.x1 - edges.x0, height };
    y += height + g;
    return rect;
  });
}
