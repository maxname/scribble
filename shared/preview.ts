// A page's thumbnail for the project list: its shapes as boxes in [0, 1]
// coordinates of their union, with the colours they print in. Built on the
// server whenever a page document is stored (lines are left out: at
// thumbnail size the boxes carry the picture).
import { containerColor } from "./containers.ts";
import { PAGE_SCHEMA } from "./page-schema.ts";

// Raised when what a thumbnail holds changes (its format, what it shows):
// 1 — frames carry their sheet's format and orientation;
// 2 — containers (and what is in them) and data models show;
// 3 — frames carry their place (reading order in the export dialog).
// (Texts, page schema 10, show as faint bars: raised with the schema.)
const PREVIEW_FORMAT = 3;
// What a stored thumbnail was computed at: raised by a new format and by
// every page schema step (stored pages are read converted, so what they show
// may change). Thumbnails stored at an older one (or none: before versions)
// are computed again when the server starts (server/db/previews.ts).
export const PREVIEW_VERSION = PAGE_SCHEMA + PREVIEW_FORMAT;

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

export interface ShapesPreview {
  // Aspect ratio of the content (width / height).
  aspect: number;
  shapes: PreviewShape[];
}

// A top-level frame: its content in [0, 1] of the frame (cut at its edge).
export interface FramePreview extends ShapesPreview {
  id: string;
  name: string;
  // Its place and size (world px).
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  // The sheet's format and orientation (src/canvas/frames.ts; absent:
  // «Свой размер»).
  format?: string;
  orientation?: "landscape" | "portrait";
}

// The whole page (null when empty) and each top-level frame, in z-order.
export interface PagePreview extends ShapesPreview {
  frames?: FramePreview[];
  // PREVIEW_VERSION when it was computed (absent: before versions).
  version?: number;
}

export const MAX_FRAME_SHAPES = 48;

// One node as stored in the page document (doc.ts), loosely typed.
export type RawNode = Record<string, unknown>;

export const MAX_PREVIEW_SHAPES = 80;

const KINDS: Record<string, PreviewShape["k"]> = {
  rect: "r",
  ellipse: "e",
  triangle: "t",
  // Library shapes show as boxes at thumbnail size.
  shape: "r",
  frame: "f",
};
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
// How strong a text's bar is over white.
const TEXT_BAR_ALPHA = 0.18;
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

interface Box {
  k: PreviewShape["k"];
  x: number;
  y: number;
  width: number;
  height: number;
  fill: string | null;
  stroke: string | null;
}

// A colour (#rrggbb) laid at `alpha` over white paper, as #rrggbb.
function overWhite(hex: string, alpha: number): string {
  const channel = (at: number) =>
    Math.round(255 + (Number.parseInt(hex.slice(at, at + 2), 16) - 255) * alpha)
      .toString(16)
      .padStart(2, "0");
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

// A box in these print colours, or null without a sensible geometry.
function boxIn(
  node: RawNode,
  k: PreviewShape["k"],
  fill: string | null,
  stroke: string | null,
): Box | null {
  const { x, y, width, height } = node;
  if (!finite(x) || !finite(y) || !finite(width) || !finite(height)) return null;
  return width > 0 && height > 0 ? { k, x, y, width, height, fill, stroke } : null;
}

// A drawable shape's box and print colours, or null. A container is its
// colour's border over a light tint of it, as the canvas draws it; a data
// model is a white box (its tables are not drawn).
function toBox(node: RawNode): Box | null {
  if (node.type === "container") {
    const settings = (
      typeof node.container === "object" && node.container !== null ? node.container : {}
    ) as Record<string, unknown>;
    const hue = containerColor(settings);
    return boxIn(
      node,
      "r",
      settings.fill === false ? null : overWhite(hue, 0.08),
      settings.border === "none" ? null : hue,
    );
  }
  if (node.type === "datamodel") return boxIn(node, "r", "#ffffff", "#ddd8d5");
  // A text's words, too small to read there: a faint bar of their colour.
  if (node.type === "text") {
    const ink = color(node.textColor, THEME.ink as string).slice(0, 7);
    return boxIn(node, "r", overWhite(ink, TEXT_BAR_ALPHA), null);
  }
  const k = KINDS[node.type as string];
  const { x, y, width, height } = node;
  if (!k || !finite(x) || !finite(y) || !finite(width) || !finite(height)) return null;
  if (width <= 0 || height <= 0) return null;
  const fillStyle = node.fillStyle;
  const filled = k === "f" || fillStyle === "solid" || fillStyle === "gradient";
  return {
    k,
    x,
    y,
    width,
    height,
    fill: filled ? color(node.fillColor, "#ffffff") : null,
    stroke: node.strokeStyle === "none" ? null : color(node.strokeColor, THEME.ink as string),
  };
}

// The largest boxes when there are too many (they hold the smaller ones), in
// their original order.
function largest(boxes: Box[], max: number): Box[] {
  if (boxes.length <= max) return boxes;
  const kept = new Set(
    [...boxes].sort((a, b) => b.width * b.height - a.width * a.height).slice(0, max),
  );
  return boxes.filter((box) => kept.has(box));
}

// Nodes in z-order (bottom first). Null when there is nothing to show.
export function buildPreview(nodes: readonly RawNode[]): ShapesPreview | null {
  const boxes = nodes.flatMap((node) => toBox(node) ?? []);
  if (boxes.length === 0) {
    return null;
  }
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  const width = right - left;
  const height = bottom - top;
  return {
    aspect: round(width / height),
    shapes: largest(boxes, MAX_PREVIEW_SHAPES).map((box) => ({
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

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

// The sheet formats a frame may follow (src/canvas/frames.ts SHEET_FORMATS).
const SHEET_FORMATS = new Set(["a5", "a4", "a3", "a2", "a1", "letter", "slide169", "slide43"]);

// A frame's sheet format and orientation, when it follows one.
function sheetOf(node: RawNode): Pick<FramePreview, "format" | "orientation"> {
  const format = typeof node.format === "string" && SHEET_FORMATS.has(node.format);
  const orientation =
    node.orientation === "landscape" || node.orientation === "portrait"
      ? node.orientation
      : undefined;
  return format ? { format: node.format as string, ...(orientation && { orientation }) } : {};
}

function frameName(node: RawNode): string {
  const text = typeof node.text === "string" ? node.text.trim().split("\n")[0]?.trim() : "";
  return text || "Фрейм";
}

// Top-level frames (no frame parent) with their content: nodes whose parent
// chain — through frames and containers — reaches the frame, as boxes in
// [0, 1] of the frame, cut at its edge.
export function buildFramePreviews(nodes: readonly RawNode[]): FramePreview[] {
  const byId = new Map<string, RawNode>();
  for (const node of nodes) {
    if (typeof node.id === "string") byId.set(node.id, node);
  }
  const isFrame = (id: unknown) => typeof id === "string" && byId.get(id)?.type === "frame";
  const isHolder = (id: unknown) =>
    isFrame(id) || (typeof id === "string" && byId.get(id)?.type === "container");
  // The top-level frame a node is in (following parents through frames and
  // containers up to a frame without a frame parent, cycle-safe; null on
  // the page, or in a container standing on it).
  const topFrame = (node: RawNode): string | null => {
    let current = node;
    const seen = new Set<unknown>();
    while (isHolder(current.parent) && !seen.has(current.parent)) {
      seen.add(current.parent);
      current = byId.get(current.parent as string) as RawNode;
      if (current.type === "frame" && !isFrame(current.parent)) return current.id as string;
    }
    return null;
  };
  return nodes.flatMap((node) => {
    const frame = node.type === "frame" && !isFrame(node.parent) ? toBox(node) : null;
    if (!frame) return [];
    const content = nodes.flatMap((other) =>
      topFrame(other) === node.id ? (toBox(other) ?? []) : [],
    );
    const shapes = largest(content, MAX_FRAME_SHAPES).flatMap((box) => {
      const x0 = clamp01((box.x - frame.x) / frame.width);
      const y0 = clamp01((box.y - frame.y) / frame.height);
      const x1 = clamp01((box.x + box.width - frame.x) / frame.width);
      const y1 = clamp01((box.y + box.height - frame.y) / frame.height);
      return x1 > x0 && y1 > y0
        ? [
            {
              k: box.k,
              x: round(x0),
              y: round(y0),
              w: round(x1 - x0),
              h: round(y1 - y0),
              fill: box.fill,
              stroke: box.stroke,
            },
          ]
        : [];
    });
    return [
      {
        id: String(node.id),
        name: frameName(node),
        x: Math.round(frame.x),
        y: Math.round(frame.y),
        width: Math.round(frame.width),
        height: Math.round(frame.height),
        ...sheetOf(node),
        aspect: round(frame.width / frame.height),
        shapes,
      },
    ];
  });
}

// What a page document's thumbnail stores: the whole page plus its frames,
// and the version it was computed at. Empty pages give an empty preview (not
// null), so they are not recomputed. A node listed twice (an id twice in the
// z-order) counts where it comes first.
export function buildPagePreview(nodes: readonly RawNode[]): PagePreview {
  const seen = new Set<unknown>();
  const once = nodes.filter((node) => {
    if (node.id === undefined) return true;
    if (seen.has(node.id)) return false;
    seen.add(node.id);
    return true;
  });
  const page = buildPreview(once) ?? { aspect: 1, shapes: [] };
  return { ...page, frames: buildFramePreviews(once), version: PREVIEW_VERSION };
}
