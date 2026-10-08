// A page's thumbnail for the project list: its shapes as boxes in [0, 1]
// coordinates of their union, with the colours they print in. Built on the
// server whenever a page document is stored (lines are left out: at
// thumbnail size the boxes carry the picture).

export interface PreviewShape {
  // rect, ellipse, triangle, frame
  k: "r" | "e" | "t" | "f";
  x: number;
  y: number;
  w: number;
  h: number;
  // #rrggbb / #rrggbbaa, or null for none
  fill: string | null;
  stroke: string | null;
}

export interface PagePreview {
  // Aspect ratio of the content (width / height).
  aspect: number;
  shapes: PreviewShape[];
}

// One node as stored in the page document (doc.ts), loosely typed.
export type RawNode = Record<string, unknown>;

export const MAX_PREVIEW_SHAPES = 80;

const KINDS: Record<string, PreviewShape["k"]> = {
  rect: "r",
  ellipse: "e",
  triangle: "t",
  frame: "f",
};
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
// The canvas' "ink" and "paper" (style.ts), light theme.
const THEME: Record<string, string> = { ink: "#28211d", paper: "#ffffff" };

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

function color(value: unknown, fallback: string): string {
  if (typeof value === "string") {
    if (value in THEME) return THEME[value] as string;
    if (HEX.test(value)) return value.toLowerCase();
  }
  return fallback;
}

const round = (value: number) => Math.round(value * 1000) / 1000;

// Nodes in z-order (bottom first). Null when there is nothing to show.
export function buildPreview(nodes: readonly RawNode[]): PagePreview | null {
  const boxes = nodes.flatMap((node) => {
    const k = KINDS[node.type as string];
    const { x, y, width, height } = node;
    if (!k || !finite(x) || !finite(y) || !finite(width) || !finite(height)) {
      return [];
    }
    if (width <= 0 || height <= 0) {
      return [];
    }
    const fillStyle = node.fillStyle;
    const filled = k === "f" || fillStyle === "solid" || fillStyle === "gradient";
    return [
      {
        k,
        x,
        y,
        width,
        height,
        fill: filled ? color(node.fillColor, "#ffffff") : null,
        stroke: node.strokeStyle === "none" ? null : color(node.strokeColor, THEME.ink as string),
      },
    ];
  });
  if (boxes.length === 0) {
    return null;
  }
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  const width = right - left;
  const height = bottom - top;
  // The largest shapes when there are too many (they hold the smaller ones).
  const kept =
    boxes.length > MAX_PREVIEW_SHAPES
      ? new Set(
          [...boxes]
            .sort((a, b) => b.width * b.height - a.width * a.height)
            .slice(0, MAX_PREVIEW_SHAPES),
        )
      : null;
  return {
    aspect: round(width / height),
    shapes: boxes
      .filter((box) => !kept || kept.has(box))
      .map((box) => ({
        k: box.k,
        x: round((box.x - left) / width),
        y: round((box.y - top) / height),
        w: round(box.width / width),
        h: round(box.height / height),
        fill: box.fill,
        stroke: box.stroke,
      })),
  };
}
