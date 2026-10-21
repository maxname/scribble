// Security zones' boundaries (pure, the design's 4.3): where a path crosses
// a container's edge — a zone's, or any container with «Шифрование на
// входе» — the line gets a protocol pill (and a lock), and the zone's chip
// counts the lines that do (container.ts).
import type { Box, Point } from "./geometry";

// Where a path crosses a box's edge (each segment's entries and exits).
export function boundaryCrossings(path: readonly Point[], box: Box): Point[] {
  const left = box.x;
  const right = box.x + box.width;
  const top = box.y;
  const bottom = box.y + box.height;
  const points: Point[] = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    const hits: { t: number; p: Point }[] = [];
    const check = (t: number) => {
      if (t < 0 || t > 1 || (i === 1 && t === 0) || (i === path.length - 1 && t === 1)) return;
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const inX = p.x >= left - 0.5 && p.x <= right + 0.5;
      const inY = p.y >= top - 0.5 && p.y <= bottom + 0.5;
      if (!inX || !inY) return;
      const inside = (point: Point) =>
        point.x > left && point.x < right && point.y > top && point.y < bottom;
      const along = (from: Point, to: Point, fraction: number): Point => ({
        x: from.x + (to.x - from.x) * fraction,
        y: from.y + (to.y - from.y) * fraction,
      });
      const before =
        t === 0 && i > 1
          ? along(a, path[i - 2] as Point, 0.0001)
          : along(a, b, Math.max(0, t - 0.0001));
      const after =
        t === 1 && i + 1 < path.length
          ? along(b, path[i + 1] as Point, 0.0001)
          : along(a, b, Math.min(1, t + 0.0001));
      if (inside(before) !== inside(after)) hits.push({ t, p });
    };
    if (b.x !== a.x) {
      check((left - a.x) / (b.x - a.x));
      check((right - a.x) / (b.x - a.x));
    }
    if (b.y !== a.y) {
      check((top - a.y) / (b.y - a.y));
      check((bottom - a.y) / (b.y - a.y));
    }
    hits.sort((m, n) => m.t - n.t);
    for (const hit of hits) {
      if (!points.some((p) => Math.hypot(p.x - hit.p.x, p.y - hit.p.y) < 1)) points.push(hit.p);
    }
  }
  return points;
}
