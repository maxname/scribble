// What lies on the dark desk (pure; decision R1): sheets (top-level frames)
// and everything on them keep their print colours in the dark theme, while
// blocks, containers and lines lying on the page outside any sheet are drawn
// in dark-theme colours so they read on the dark desk (surface.ts). Only what
// is drawn changes: the document keeps the print colours, and exports, PNG
// archives and thumbnails draw the print ones. Whether a node is on a sheet
// follows its holder (the frame tree), not its geometry: a block lying partly
// over a sheet it is not in stays on the desk.
//
// The mapping keeps each colour's hue and swaps its lightness side, as the
// theme does for the chrome: ink ↔ light ink, paper ↔ a dark paper a step
// above the desk, light fills (pastels, white) → dark tints of their hue, and
// borders and words are lifted until they read on what is under them
// (borders 3:1, words 4.5:1). Translucent colours keep their alpha.
// Stickers, callouts, step lists and diagram objects keep their print look:
// they carry their own paper (stickers, callouts, tables) or their own
// colours (sequence diagrams and mind maps — whose lines and words lying on
// the bare desk are lifted to read on it: desk-diagrams.ts).
import { curveOf, keepCurve } from "./curve";
import type { StyledNode } from "./doc";
import { ancestors, type FrameTree } from "./frames";
import type { RichParagraph } from "./rich-text";
import { labelBelow } from "./shapes";
import {
  colorAlpha,
  luminance,
  mixColors,
  type NodeStyle,
  resolveColor,
  toCss,
  withAlpha,
} from "./style";
import { DARK_DESK } from "./surface";

// Light ink (the chrome's foreground) and the paper of blocks on the dark
// desk (a step above it, like the chrome's cards).
export const DESK_INK = 0xece6e3;
export const DESK_PAPER = 0x2b2420;
// Minimum contrast of borders (graphics) and words on what is under them.
export const DESK_STROKE_CONTRAST = 3;
export const DESK_TEXT_CONTRAST = 4.5;
// A light fill's dark tint: its hue, saturation capped, this lightness.
const TINT_LIGHTNESS = 0.2;
const TINT_SATURATION = 0.45;

// The node types drawn with dark colours on the desk.
const DESK_TYPES: ReadonlySet<StyledNode["type"]> = new Set([
  "rect",
  "ellipse",
  "triangle",
  "shape",
  "text",
  "container",
  "line",
]);

// WCAG 2 contrast of two 0xrrggbb colours.
export function contrastRatio(a: number, b: number): number {
  const relative = (color: number) => {
    const [r, g, bl] = [16, 8, 0].map((shift) => {
      const c = ((color >> shift) & 0xff) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [relative(a), relative(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

type Hsl = [h: number, s: number, l: number];

function toHsl(color: number): Hsl {
  const [r, g, b] = [16, 8, 0].map((shift) => ((color >> shift) & 0xff) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function fromHsl([h, s, l]: Hsl): number {
  const channel = (t: number) => {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const k = (t + 1) % 1;
    const v =
      k < 1 / 6
        ? p + (q - p) * 6 * k
        : k < 1 / 2
          ? q
          : k < 2 / 3
            ? p + (q - p) * (2 / 3 - k) * 6
            : p;
    return Math.round(v * 255);
  };
  return (channel(h + 1 / 3) << 16) | (channel(h) << 8) | channel(h - 1 / 3);
}

// `color` made to read on `under` at `min`: its lightness moved away from
// `under`'s (lighter on dark, darker on light) in small steps, hue kept.
export function readableOn(color: number, under: number, min: number): number {
  if (contrastRatio(color, under) >= min) return color;
  const [h, s, l] = toHsl(color);
  const up = luminance(under) < 0.5;
  for (let step = 1; step <= 20; step++) {
    const next = up ? l + ((1 - l) * step) / 20 : l - (l * step) / 20;
    const candidate = fromHsl([h, s, next]);
    if (contrastRatio(candidate, under) >= min) return candidate;
  }
  return up ? 0xffffff : 0x000000;
}

// A fill on the desk: ink and paper swapped, a light colour (a pastel,
// white) turned into a dark tint of its hue; dark colours stay.
export function deskFill(value: string): number {
  if (value === "ink") return DESK_INK;
  if (value === "paper") return DESK_PAPER;
  const color = resolveColor(value, false);
  if (luminance(color) <= 0.5) return color;
  const [h, s] = toHsl(color);
  return s < 0.08
    ? mixColors(DESK_PAPER, color, 0.1)
    : fromHsl([h, Math.min(s, TINT_SATURATION), TINT_LIGHTNESS]);
}

// A border or a word on the desk: ink and paper swapped, then lifted until
// it reads on `under` at `min`.
export function deskInk(value: string, under: number, min: number): number {
  const color =
    value === "ink" ? DESK_INK : value === "paper" ? DESK_PAPER : resolveColor(value, false);
  return readableOn(color, under, min);
}

const css = (color: number, value: string) => withAlpha(toCss(color), colorAlpha(value));

const opaqueFill = (style: NodeStyle) =>
  style.fillStyle === "solid" || style.fillStyle === "gradient";

// What a node's words sit on, drawn on the desk: its (mapped) fill when they
// are inside an opaque one, else the desk (lines' labels sit on a patch of
// the desk's tone; a library picture's label lies under it).
function wordsOn(node: StyledNode, fill: number | null): number {
  if (node.type === "line" || fill === null) return DARK_DESK;
  if (node.type === "shape" && node.kind && labelBelow(node.kind)) return DARK_DESK;
  return fill;
}

// A style as drawn on the dark desk (see the module comment); its colours
// come out as hex values.
export function deskStyle(node: StyledNode): NodeStyle {
  const { style } = node;
  const fill = opaqueFill(style) ? deskFill(style.fillColor) : null;
  const under = wordsOn(node, fill);
  // Patterns are lines in the fill colour: they read like borders.
  const fillColor =
    fill !== null
      ? css(fill, style.fillColor)
      : style.fillStyle === "none"
        ? style.fillColor
        : css(deskInk(style.fillColor, DARK_DESK, DESK_STROKE_CONTRAST), style.fillColor);
  return {
    ...style,
    strokeColor: css(
      deskInk(style.strokeColor, DARK_DESK, DESK_STROKE_CONTRAST),
      style.strokeColor,
    ),
    fillColor,
    gradientColor:
      style.gradientColor === "auto"
        ? "auto"
        : css(deskFill(style.gradientColor), style.gradientColor),
    textColor: css(deskInk(style.textColor, under, DESK_TEXT_CONTRAST), style.textColor),
  };
}

// Formatted words on the desk: highlights become dark tints, coloured words
// are lifted to read on their highlight or on what the label sits on.
export function deskRich(rich: readonly RichParagraph[], under: number): RichParagraph[] {
  return rich.map((paragraph) => ({
    ...paragraph,
    runs: paragraph.runs.map((run) => {
      if (!run.color && !run.bg) return run;
      const bg = run.bg ? deskFill(run.bg) : null;
      return {
        ...run,
        ...(run.bg && bg !== null && { bg: css(bg, run.bg) }),
        ...(run.color && {
          color: css(deskInk(run.color, bg ?? under, DESK_TEXT_CONTRAST), run.color),
        }),
      };
    }),
  }));
}

// Nodes are never changed in place (doc.ts), so each one's desk version is
// made once.
const deskNodes = new WeakMap<StyledNode, StyledNode>();

// A node as drawn on the dark desk.
export function deskNode(node: StyledNode): StyledNode {
  const known = deskNodes.get(node);
  if (known) return known;
  const style = deskStyle(node);
  const under = wordsOn(node, opaqueFill(style) ? resolveColor(style.fillColor, false) : null);
  const made = {
    ...node,
    style,
    ...(node.rich && { rich: deskRich(node.rich, under) }),
  } as StyledNode;
  // A curved line's samples are kept beside the line object (curve.ts).
  const curve = curveOf(node);
  if (curve) keepCurve(made, curve);
  deskNodes.set(node, made);
  return made;
}

// What the dark desk changes on a page: `desk` — the nodes lying on it
// outside any sheet and drawn with dark colours there (blocks, containers and
// lines with no frame among their holders; a container is no sheet: what is
// in one on the desk is on the desk too) —, `sheets` — the frames with no
// frame among their holders (the sheets lying on the desk).
// `diagrams` — the sequence diagrams and mind maps lying on the desk outside
// any sheet: they keep their own colours, but their lines and words that lie
// on the bare desk are lifted to read on it (desk-diagrams.ts).
export interface DeskLayout {
  desk: ReadonlySet<string>;
  sheets: ReadonlySet<string>;
  diagrams: ReadonlySet<string>;
}

// The light desk changes nothing.
export const NO_DESK: DeskLayout = { desk: new Set(), sheets: new Set(), diagrams: new Set() };

const DESK_DIAGRAMS: ReadonlySet<StyledNode["type"]> = new Set(["sequence", "mindmap"]);

export function deskLayout(nodes: readonly StyledNode[], tree: FrameTree): DeskLayout {
  const frames = new Set(nodes.filter((node) => node.type === "frame").map((node) => node.id));
  const desk = new Set<string>();
  const sheets = new Set<string>();
  const diagrams = new Set<string>();
  for (const node of nodes) {
    if (ancestors(tree, node.id).some((id) => frames.has(id))) continue;
    if (node.type === "frame") sheets.add(node.id);
    else if (DESK_TYPES.has(node.type)) desk.add(node.id);
    else if (DESK_DIAGRAMS.has(node.type)) diagrams.add(node.id);
  }
  return { desk, sheets, diagrams };
}

// A sheet on the dark desk: a frame outside any other frame without a fill
// of its own gets the light paper (surface.ts `sheet`), so it and what is on
// it look as in the light theme.
export function deskSheet(node: StyledNode, paper: number): StyledNode {
  if (node.style.fillStyle !== "none") return node;
  const known = deskNodes.get(node);
  if (known) return known;
  const made = {
    ...node,
    style: { ...node.style, fillStyle: "solid", fillColor: toCss(paper) },
  } as StyledNode;
  deskNodes.set(node, made);
  return made;
}
