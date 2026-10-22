// Visual properties of canvas nodes. Stored as flat fields next to the
// geometry in each node's Y.Map; missing or malformed fields fall back to the
// defaults, so nodes drawn before styles existed keep their look. The value
// sets are shared with the API (project style presets) via @shared/schemas.
import {
  ARROW_HEADS,
  FILL_STYLES,
  FONT_FAMILIES,
  GRADIENT_DIRECTIONS,
  ICON_CORNERS,
  ICON_FLOWS,
  ICON_SIZE_MAX,
  ICON_SIZE_MIN,
  ICON_SIZES,
  MAX_FONT_SIZE,
  MAX_LINE_HEIGHT,
  MAX_PARAGRAPH_SPACING,
  MAX_RADIUS,
  MAX_STROKE_WIDTH,
  MIN_FONT_SIZE,
  MIN_LINE_HEIGHT,
  MIN_STROKE_WIDTH,
  ROUTINGS,
  STROKE_STYLES,
  TEXT_ALIGNS,
  VERTICAL_ALIGNS,
} from "@shared/schemas";
import { documentSurface } from "./surface";

export {
  ARROW_HEADS,
  FILL_STYLES,
  FONT_FAMILIES,
  GRADIENT_DIRECTIONS,
  ICON_CORNERS,
  ICON_FLOWS,
  ICON_SIZE_MAX,
  ICON_SIZE_MIN,
  ICON_SIZES,
  MAX_FONT_SIZE,
  MAX_LINE_HEIGHT,
  MAX_PARAGRAPH_SPACING,
  MAX_RADIUS,
  MAX_STROKE_WIDTH,
  MIN_FONT_SIZE,
  MIN_LINE_HEIGHT,
  MIN_STROKE_WIDTH,
  ROUTINGS,
  STROKE_STYLES,
  TEXT_ALIGNS,
  VERTICAL_ALIGNS,
};

export type StrokeStyle = (typeof STROKE_STYLES)[number];
export type FillStyle = (typeof FILL_STYLES)[number];
export type GradientDirection = (typeof GRADIENT_DIRECTIONS)[number];
export type ArrowHead = (typeof ARROW_HEADS)[number];
export type Routing = (typeof ROUTINGS)[number];
export type FontFamily = (typeof FONT_FAMILIES)[number];
export type TextAlign = (typeof TEXT_ALIGNS)[number];
export type VerticalAlign = (typeof VERTICAL_ALIGNS)[number];
// Usually one of ICON_SIZES; any whole number in ICON_SIZE_MIN..MAX.
export type IconSize = number;
export type IconCorner = (typeof ICON_CORNERS)[number];
export type IconFlow = (typeof ICON_FLOWS)[number];

// CSS font stacks (the faces are loaded with the canvas chunk, see render.ts).
export const FONT_STACKS: Record<FontFamily, string> = {
  sans: '"IBM Plex Sans Variable", sans-serif',
  mono: '"IBM Plex Mono", monospace',
  serif: '"IBM Plex Serif", serif',
};

export interface NodeStyle {
  // A palette token ("ink", "paper") or "#rrggbb".
  strokeColor: string;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  fillColor: string;
  fillStyle: FillStyle;
  // Second gradient color ("auto": derived from the fill) and where it ends up.
  gradientColor: string;
  gradientDirection: GradientDirection;
  // Corner radius in world px (rectangles and triangles), clamped to the shape.
  radius: number;
  shadow: boolean;
  // Lines: manual bends, an automatic right-angle route or a smooth curve
  // through the bends (curve.ts).
  routing: Routing;
  startArrow: ArrowHead;
  endArrow: ArrowHead;
  // Label (shapes): applies to the whole text.
  fontFamily: FontFamily;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  textColor: string;
  textAlign: TextAlign;
  verticalAlign: VerticalAlign;
  // Line height (× font size) and the space after each paragraph (world px;
  // a formatted paragraph may set its own).
  lineHeight: number;
  paragraphSpacing: number;
  // Icons (shapes): size, where they sit and whether they run in a row or
  // stack in a column.
  iconSize: IconSize;
  iconCorner: IconCorner;
  iconFlow: IconFlow;
}

export const DEFAULT_STYLE: NodeStyle = {
  strokeColor: "ink",
  strokeWidth: 2,
  strokeStyle: "solid",
  fillColor: "paper",
  fillStyle: "none",
  gradientColor: "auto",
  gradientDirection: "south",
  radius: 0,
  shadow: false,
  routing: "straight",
  startArrow: "none",
  endArrow: "none",
  fontFamily: "sans",
  fontSize: 14,
  bold: false,
  italic: false,
  underline: false,
  textColor: "ink",
  textAlign: "center",
  verticalAlign: "middle",
  lineHeight: 1.25,
  paragraphSpacing: 0,
  iconSize: 24,
  iconCorner: "bottom-right",
  iconFlow: "row",
};

// The sizes the panel and the text toolbar step through.
// New frames: a white sheet with a light border (like Figma), whatever the
// default style of new shapes is.
export const FRAME_STYLE: NodeStyle = {
  ...DEFAULT_STYLE,
  strokeColor: "#ddd8d5",
  strokeWidth: 1,
  strokeStyle: "solid",
  fillStyle: "solid",
  fillColor: "paper",
  shadow: true, // drawn as a sheet's shadow-xs (render.ts)
};

export const FONT_SIZES: readonly number[] = [
  10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 96,
];

export const STYLE_KEYS = Object.keys(DEFAULT_STYLE) as (keyof NodeStyle)[];

// "ink" (a warm near-black) and "paper" (white). Diagrams are drawn in their
// print colours in both themes, on a canvas that stays light paper
// (surface.ts), so the canvas passes `dark = false`; the dark values serve UI
// that sits on dark chrome.
const THEME_COLORS = {
  ink: { light: 0x28211d, dark: 0xece6e3 },
  paper: { light: 0xffffff, dark: 0x140f0c },
} as const;

export interface Swatch {
  value: string;
  name: string;
}

// Soft diagram colours, eight hues: borders on the first row, the matching
// pastel fills on the second, deep text colours on the third (the same hues
// as the built-in presets; chosen to print well).
export const PALETTE: readonly Swatch[] = [
  { value: "ink", name: "Чёрный" },
  { value: "#a8a09b", name: "Серый" },
  { value: "#7fa0da", name: "Синий" },
  { value: "#6fb08c", name: "Зелёный" },
  { value: "#e39a62", name: "Оранжевый" },
  { value: "#d2ae3c", name: "Жёлтый" },
  { value: "#de8a84", name: "Красный" },
  { value: "#a28ae0", name: "Фиолетовый" },
  { value: "paper", name: "Белый" },
  { value: "#f2efed", name: "Светло-серый" },
  { value: "#e6eefb", name: "Голубой" },
  { value: "#e3f2ea", name: "Светло-зелёный" },
  { value: "#fdebdd", name: "Персиковый" },
  { value: "#fcf3d2", name: "Кремовый" },
  { value: "#fbe4e2", name: "Розовый" },
  { value: "#eee7fb", name: "Лавандовый" },
  { value: "#57504b", name: "Графит" },
  { value: "#3b3430", name: "Тёмно-серый" },
  { value: "#1e3a6e", name: "Тёмно-синий" },
  { value: "#14532d", name: "Тёмно-зелёный" },
  { value: "#7c3a0e", name: "Коричневый" },
  { value: "#5c4500", name: "Оливковый" },
  { value: "#7f1d1d", name: "Бордовый" },
  { value: "#4c1d95", name: "Тёмно-фиолетовый" },
];

// The colour popover's «Палитра схем» (8 columns, one hue each): the pastel
// fills first, then the borders' mid tones, then the deep tones — graphite
// above ink in the first column, as the design orders them.
export const PALETTE_GRID: readonly string[] = [
  ...PALETTE.slice(8, 16),
  ...PALETTE.slice(16, 17),
  ...PALETTE.slice(1, 8),
  ...PALETTE.slice(0, 1),
  ...PALETTE.slice(17, 24),
].map((swatch) => swatch.value);

export interface StylePreset {
  id: string;
  name: string;
  style: Partial<NodeStyle>;
}

// [id slug, name, stroke, fill, gradient end, text]. Pastel fills with a
// muted stroke and a deep text colour of the same hue; gradients only drift
// to a slightly deeper tint of the fill.
const PRESET_COLORS: [string, string, string, string, string, string][] = [
  ["default", "Обычный", "#57504b", "paper", "#f2efed", "ink"],
  ["gray", "Серый", "#a8a09b", "#f2efed", "#e4dfdb", "#3b3430"],
  ["blue", "Голубой", "#7fa0da", "#e6eefb", "#d3e0f7", "#1e3a6e"],
  ["green", "Зелёный", "#6fb08c", "#e3f2ea", "#cfe8da", "#14532d"],
  ["orange", "Оранжевый", "#e39a62", "#fdebdd", "#f9d9c0", "#7c3a0e"],
  ["yellow", "Жёлтый", "#d2ae3c", "#fcf3d2", "#f7e7ae", "#5c4500"],
  ["red", "Красный", "#de8a84", "#fbe4e2", "#f6cfcb", "#7f1d1d"],
  ["purple", "Фиолетовый", "#a28ae0", "#eee7fb", "#ded2f7", "#4c1d95"],
];

// Like draw.io's style palette: one click sets stroke, fill and text together.
export const BUILT_IN_PRESETS: readonly StylePreset[] = [
  ...PRESET_COLORS.map(([slug, name, strokeColor, fillColor, , textColor]) => ({
    id: `solid-${slug}`,
    name,
    style: { strokeColor, fillColor, fillStyle: "solid" as const, textColor },
  })),
  ...PRESET_COLORS.map(([slug, name, strokeColor, fillColor, gradientColor, textColor]) => ({
    id: `gradient-${slug}`,
    name: `${name}, градиент`,
    style: {
      strokeColor,
      fillColor,
      fillStyle: "gradient" as const,
      gradientColor,
      gradientDirection: "south" as const,
      textColor,
    },
  })),
];

// The built-in style a block wears by its border when it matches no preset
// whole (a white block with the blue presets' border is «Голубой» — the
// design's 3.1): the solid preset with that border colour, else null.
export function presetFamily(style: Pick<NodeStyle, "strokeColor">): StylePreset | null {
  const border = style.strokeColor.toLowerCase();
  return (
    BUILT_IN_PRESETS.find(
      (preset) =>
        preset.id.startsWith("solid-") && preset.style.strokeColor?.toLowerCase() === border,
    ) ?? null
  );
}

// The built-in solid preset whose fill is closest to a #rrggbb colour (the
// diagram import's «Цвета: палитра», a mind map's branches made blocks).
export function nearestPreset(color: string): Partial<NodeStyle> {
  const rgb = (hex: string) => {
    const n = Number.parseInt(hex.slice(1, 7), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
  };
  const target = rgb(color);
  let best = BUILT_IN_PRESETS[0]?.style ?? {};
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const preset of BUILT_IN_PRESETS) {
    if (preset.style.fillStyle !== "solid" || !preset.style.fillColor?.startsWith("#")) continue;
    const c = rgb(preset.style.fillColor);
    const d = (c[0] - target[0]) ** 2 + (c[1] - target[1]) ** 2 + (c[2] - target[2]) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = preset.style;
    }
  }
  return best;
}

// #rrggbb, or #rrggbbaa with transparency.
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;

export function isColor(value: unknown): value is string {
  return typeof value === "string" && (value in THEME_COLORS || HEX.test(value));
}

const isGradientColor = (value: unknown): value is string => value === "auto" || isColor(value);

// Accepts user input like "3B82F6", "#3b82f6", "#38f" or "#3b82f680";
// returns "#rrggbb" / "#rrggbbaa" or null.
export function normalizeHex(input: string): string | null {
  let hex = input.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(hex)) {
    hex = [...hex].map((c) => c + c).join("");
  }
  return /^[0-9a-f]{6}([0-9a-f]{2})?$/.test(hex) ? `#${hex}` : null;
}

// Opacity of a colour: 1 unless it is #rrggbbaa.
export function colorAlpha(value: string): number {
  return HEX.test(value) && value.length === 9 ? Number.parseInt(value.slice(7, 9), 16) / 255 : 1;
}

// "#rrggbb" with `alpha` (0..1) appended as "aa" when not opaque.
export function withAlpha(hex: string, alpha: number): string {
  const base = hex.slice(0, 7).toLowerCase();
  const byte = Math.round(Math.min(1, Math.max(0, alpha)) * 255);
  return byte >= 255 ? base : `${base}${byte.toString(16).padStart(2, "0")}`;
}

export function resolveColor(value: string, dark: boolean): number {
  if (value === "ink" || value === "paper") {
    return THEME_COLORS[value][dark ? "dark" : "light"];
  }
  return HEX.test(value) ? Number.parseInt(value.slice(1, 7), 16) : THEME_COLORS.ink.light;
}

export function colorToCss(value: string, dark: boolean): string {
  const alpha = colorAlpha(value);
  const css = toCss(resolveColor(value, dark));
  return alpha < 1
    ? `${css}${Math.round(alpha * 255)
        .toString(16)
        .padStart(2, "0")}`
    : css;
}

export function toCss(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}

// The canvas: the desk sheets lie on (surface.ts) — light paper half a tone
// off white in the light theme, dark in the dark one; views draw in print
// colours (`dark = false`), so they get the light one.
export function canvasBackground(dark: boolean): number {
  return documentSurface(dark).canvas;
}

function channels(color: number): [number, number, number] {
  return [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];
}

export function mixColors(a: number, b: number, amount: number): number {
  const ca = channels(a);
  const cb = channels(b);
  const [r, g, bl] = ca.map((value, i) => Math.round(value + ((cb[i] as number) - value) * amount));
  return ((r as number) << 16) | ((g as number) << 8) | (bl as number);
}

export function luminance(color: number): number {
  const [r, g, b] = channels(color);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

// The far end of a gradient. "auto" stays close to the fill so gradients read
// as a soft sheen: a light fill deepens slightly, a dark one lightens a bit.
export function resolveGradientEnd(style: NodeStyle, dark: boolean): number {
  const fill = resolveColor(style.fillColor, dark);
  if (style.gradientColor !== "auto") {
    return resolveColor(style.gradientColor, dark);
  }
  return luminance(fill) > 0.6 ? mixColors(fill, 0x000000, 0.06) : mixColors(fill, 0xffffff, 0.25);
}

// Label color. The default "ink" means "readable": on an opaque fill it picks
// dark or light text by the fill's luminance (so pastel fills keep dark text in
// the dark theme); without a fill it follows the theme like any "ink".
export function resolveTextColor(style: NodeStyle, dark: boolean): number {
  if (style.textColor !== "ink") {
    return resolveColor(style.textColor, dark);
  }
  if (style.fillStyle === "solid" || style.fillStyle === "gradient") {
    return luminance(resolveColor(style.fillColor, dark)) > 0.5
      ? THEME_COLORS.ink.light
      : THEME_COLORS.ink.dark;
  }
  return resolveColor("ink", dark);
}

// A block label's text colour for the field editing it and the text toolbar:
// as the canvas draws it (print colours), #rrggbbaa when it is translucent —
// the canvas fades the words without a colour of their own by its alpha.
export function textColorCss(style: NodeStyle): string {
  return withAlpha(toCss(resolveTextColor(style, false)), colorAlpha(style.textColor));
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const oneOf =
  <T extends string>(options: readonly T[]) =>
  (value: unknown): value is T =>
    typeof value === "string" && (options as readonly string[]).includes(value);

const isStrokeStyle = oneOf(STROKE_STYLES);
const isFillStyle = oneOf(FILL_STYLES);
const isDirection = oneOf(GRADIENT_DIRECTIONS);
const isArrowHead = oneOf(ARROW_HEADS);
const isRouting = oneOf(ROUTINGS);
const isFontFamily = oneOf(FONT_FAMILIES);
const isTextAlign = oneOf(TEXT_ALIGNS);
const isVerticalAlign = oneOf(VERTICAL_ALIGNS);
const isIconSize = (value: unknown): value is IconSize =>
  Number.isInteger(value) &&
  (value as number) >= ICON_SIZE_MIN &&
  (value as number) <= ICON_SIZE_MAX;
const isIconCorner = oneOf(ICON_CORNERS);
const isIconFlow = oneOf(ICON_FLOWS);
const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";

// Reads a style from untrusted data (remote document, localStorage, API).
export function parseStyle(get: (key: keyof NodeStyle) => unknown): NodeStyle {
  const field = <T>(key: keyof NodeStyle, valid: (value: unknown) => value is T): T => {
    const value = get(key);
    return valid(value) ? value : (DEFAULT_STYLE[key] as T);
  };
  const strokeWidth = get("strokeWidth");
  const radius = get("radius");
  const fontSize = get("fontSize");
  const lineHeight = get("lineHeight");
  const paragraphSpacing = get("paragraphSpacing");
  return {
    strokeColor: field("strokeColor", isColor),
    strokeWidth: finite(strokeWidth)
      ? clamp(strokeWidth, MIN_STROKE_WIDTH, MAX_STROKE_WIDTH)
      : DEFAULT_STYLE.strokeWidth,
    strokeStyle: field("strokeStyle", isStrokeStyle),
    fillColor: field("fillColor", isColor),
    fillStyle: field("fillStyle", isFillStyle),
    gradientColor: field("gradientColor", isGradientColor),
    gradientDirection: field("gradientDirection", isDirection),
    radius: finite(radius) ? clamp(radius, 0, MAX_RADIUS) : DEFAULT_STYLE.radius,
    shadow: field("shadow", isBoolean),
    routing: field("routing", isRouting),
    startArrow: field("startArrow", isArrowHead),
    endArrow: field("endArrow", isArrowHead),
    fontFamily: field("fontFamily", isFontFamily),
    fontSize: finite(fontSize)
      ? clamp(fontSize, MIN_FONT_SIZE, MAX_FONT_SIZE)
      : DEFAULT_STYLE.fontSize,
    bold: field("bold", isBoolean),
    italic: field("italic", isBoolean),
    underline: field("underline", isBoolean),
    textColor: field("textColor", isColor),
    textAlign: field("textAlign", isTextAlign),
    verticalAlign: field("verticalAlign", isVerticalAlign),
    lineHeight: finite(lineHeight)
      ? Math.round(clamp(lineHeight, MIN_LINE_HEIGHT, MAX_LINE_HEIGHT) * 100) / 100
      : DEFAULT_STYLE.lineHeight,
    paragraphSpacing: finite(paragraphSpacing)
      ? Math.round(clamp(paragraphSpacing, 0, MAX_PARAGRAPH_SPACING))
      : DEFAULT_STYLE.paragraphSpacing,
    iconSize: field("iconSize", isIconSize),
    iconCorner: field("iconCorner", isIconCorner),
    iconFlow: field("iconFlow", isIconFlow),
  };
}

export function parseStyleObject(value: unknown): NodeStyle {
  const record =
    typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  return parseStyle((key) => record[key]);
}
