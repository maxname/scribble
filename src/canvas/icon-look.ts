// How an icon in a block looks (pure): plain, or on a badge — a circle,
// rounded square, square or diamond of its own colour — with the glyph a
// share of the badge and, for single-colour icons, recoloured.
import { isUuid } from "@shared/schemas";
import type { Box, Point } from "./geometry";
import { isColor } from "./style";

export const ICON_BADGES = ["none", "circle", "rounded", "square", "diamond"] as const;
export type IconBadge = (typeof ICON_BADGES)[number];

export interface IconLook {
  badge: IconBadge;
  // The badge's colour (with a badge; absent: the default dark one).
  fill?: string;
  // The glyph's colour (single-colour icons; absent: as drawn).
  color?: string;
  // The glyph's size, % of the badge (with a badge).
  scale: number;
}

export const ICON_SCALE_MIN = 30;
export const ICON_SCALE_MAX = 100;
export const BADGE_FILL = "#28211d";
export const PLAIN_LOOK: IconLook = { badge: "none", scale: 60 };

export function parseIconLook(value: unknown): IconLook | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { badge, fill, color, scale } = value as Record<string, unknown>;
  if (!ICON_BADGES.includes(badge as IconBadge)) {
    return null;
  }
  return {
    badge: badge as IconBadge,
    ...(isColor(fill) && { fill }),
    ...(isColor(color) && { color }),
    scale:
      typeof scale === "number" && Number.isFinite(scale)
        ? Math.round(Math.min(ICON_SCALE_MAX, Math.max(ICON_SCALE_MIN, scale)))
        : PLAIN_LOOK.scale,
  };
}

// Looks by asset id, only for the block's icons; plain ones are left out.
export function parseIconLooks(value: unknown, icons: readonly string[]): Record<string, IconLook> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }
  const looks: Record<string, IconLook> = {};
  for (const [id, raw] of Object.entries(value)) {
    const look = isUuid(id) && icons.includes(id) ? parseIconLook(raw) : null;
    if (look && !isPlain(look)) {
      looks[id] = look;
    }
  }
  return looks;
}

export function isPlain(look: IconLook): boolean {
  return look.badge === "none" && !look.color;
}

// The badge's outline in `box` (a polygon; circles sampled), or null.
export function badgeOutline(badge: IconBadge, box: Box): Point[] | null {
  const { x, y, width: w, height: h } = box;
  const cx = x + w / 2;
  const cy = y + h / 2;
  switch (badge) {
    case "none":
      return null;
    case "square":
      return [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ];
    case "diamond":
      return [
        { x: cx, y },
        { x: x + w, y: cy },
        { x: cx, y: y + h },
        { x, y: cy },
      ];
    case "circle":
      return arcs(cx, cy, w / 2, h / 2, 0);
    case "rounded":
      return arcs(cx, cy, w / 2, h / 2, Math.min(w, h) * 0.25);
  }
}

// A rounded rectangle (radius r; r = 0 gives an ellipse of the box).
function arcs(cx: number, cy: number, rx: number, ry: number, r: number): Point[] {
  const steps = 12;
  const points: Point[] = [];
  const corners: [number, number, number][] = [
    [1, 1, 0],
    [-1, 1, Math.PI / 2],
    [-1, -1, Math.PI],
    [1, -1, (3 * Math.PI) / 2],
  ];
  for (const [sx, sy, start] of corners) {
    const ox = r > 0 ? cx + sx * (rx - r) : cx;
    const oy = r > 0 ? cy + sy * (ry - r) : cy;
    const ax = r > 0 ? r : rx;
    const ay = r > 0 ? r : ry;
    for (let i = 0; i <= steps; i++) {
      const t = start + (i / steps) * (Math.PI / 2);
      points.push({ x: ox + ax * Math.cos(t), y: oy + ay * Math.sin(t) });
    }
  }
  return points;
}

// Where the glyph goes in an icon's box.
export function glyphBox(look: IconLook, box: Box): Box {
  if (look.badge === "none") {
    return box;
  }
  // A diamond has less room inside.
  const share = (look.scale / 100) * (look.badge === "diamond" ? 0.75 : 1);
  const w = box.width * share;
  const h = box.height * share;
  return { x: box.x + (box.width - w) / 2, y: box.y + (box.height - h) / 2, width: w, height: h };
}
