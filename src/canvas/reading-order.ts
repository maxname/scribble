// Reading order (pure): top to bottom in rows, left to right within a row,
// as a sheet is read — the outline's children, the page panel's and the
// export's frame lists. Items whose boxes share at least half the height of
// the shorter one with a row's first item are on that row, so a 2×2 grid of
// frames reads 1 2 / 3 4 even when one is a few pixels lower.

import type { Box } from "./geometry";

export function readingOrder<T>(items: readonly T[], boxOf: (item: T) => Box): T[] {
  const boxed = items.map((item, index) => ({ item, box: boxOf(item), index }));
  // By top, then left, then the given order (stable for equal boxes).
  boxed.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x || a.index - b.index);
  const rows: (typeof boxed)[] = [];
  for (const entry of boxed) {
    const row = rows.at(-1);
    const first = row?.[0];
    if (row && first && sameRow(first.box, entry.box)) row.push(entry);
    else rows.push([entry]);
  }
  return rows
    .flatMap((row) =>
      row.sort((a, b) => a.box.x - b.box.x || a.box.y - b.box.y || a.index - b.index),
    )
    .map((entry) => entry.item);
}

// `b` (below or level with `a`) shares at least half the shorter height.
function sameRow(a: Box, b: Box): boolean {
  const overlap = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  const shorter = Math.min(a.height, b.height);
  return shorter <= 0 ? overlap >= 0 && b.y <= a.y + a.height : overlap >= shorter / 2;
}
