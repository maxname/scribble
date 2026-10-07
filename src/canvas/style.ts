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
  ICON_SIZES,
  MAX_FONT_SIZE,
  MAX_RADIUS,
  MAX_STROKE_WIDTH,
  MIN_FONT_SIZE,
  MIN_STROKE_WIDTH,
  ROUTINGS,
  STROKE_STYLES,
  TEXT_ALIGNS,
  VERTICAL_ALIGNS,
} from "@shared/schemas";

export {
  ARROW_HEADS,
  FILL_STYLES,
  FONT_FAMILIES,
  GRADIENT_DIRECTIONS,
  ICON_CORNERS,
  ICON_SIZES,
  MAX_FONT_SIZE,
  MAX_RADIUS,
  MAX_STROKE_WIDTH,
  MIN_FONT_SIZE,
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
export type IconSize = (typeof ICON_SIZES)[number];
export type IconCorner = (typeof ICON_CORNERS)[number];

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
  // Line ends.
  // Lines: manual bends or an automatic right-angle route.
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
  // Icons (shapes): size and the corner their row starts from.
  iconSize: IconSize;
  iconCorner: IconCorner;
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
  iconSize: 24,
  iconCorner: "bottom-right",
};

export const STYLE_KEYS = Object.keys(DEFAULT_STYLE) as (keyof NodeStyle)[];

// "ink" and "paper" follow the theme (the canvas inverts in dark mode); every
// other color is drawn as is.
const THEME_COLORS = {
  ink: { light: 0x000000, dark: 0xfafafa },
  paper: { light: 0xffffff, dark: 0x09090b },
} as const;

export interface Swatch {
  value: string;
  name: string;
}

// Soft diagram colors: muted strokes on the first row, the matching pastel
// fills on the second (the same hues as the built-in presets).
export const PALETTE: readonly Swatch[] = [
  { value: "ink", name: "Чёрный" },
  { value: "#a1a1aa", name: "Серый" },
  { value: "#8fb0d9", name: "Синий" },
  { value: "#94c4a0", name: "Зелёный" },
  { value: "#e8b27d", name: "Оранжевый" },
  { value: "#dcc274", name: "Жёлтый" },
  { value: "#e39d9d", name: "Красный" },
  { value: "#b9a3d6", name: "Фиолетовый" },
  { value: "paper", name: "Белый" },
  { value: "#f4f4f5", name: "Светло-серый" },
  { value: "#eaf2fd", name: "Голубой" },
  { value: "#edf7ef", name: "Светло-зелёный" },
  { value: "#fdf3e7", name: "Персиковый" },
  { value: "#fefae8", name: "Кремовый" },
  { value: "#fdeeee", name: "Розовый" },
  { value: "#f4eefb", name: "Лавандовый" },
];

export interface StylePreset {
  id: string;
  name: string;
  style: Partial<NodeStyle>;
}

// [id slug, name, stroke, fill, gradient end]. Pastel fills with a muted stroke of the
// same hue; gradients only drift to a slightly deeper tint of the fill.
const PRESET_COLORS: [string, string, string, string, string][] = [
  ["default", "Обычный", "ink", "paper", "#f4f4f5"],
  ["gray", "Серый", "#a1a1aa", "#f4f4f5", "#e4e4e7"],
  ["blue", "Синий", "#8fb0d9", "#eaf2fd", "#d6e5fa"],
  ["green", "Зелёный", "#94c4a0", "#edf7ef", "#d9efdf"],
  ["orange", "Оранжевый", "#e8b27d", "#fdf3e7", "#fae3cb"],
  ["yellow", "Жёлтый", "#dcc274", "#fefae8", "#fbf1c8"],
  ["red", "Красный", "#e39d9d", "#fdeeee", "#f8dada"],
  ["purple", "Фиолетовый", "#b9a3d6", "#f4eefb", "#e7dcf6"],
];

// Like draw.io's style palette: one click sets stroke and fill together.
export const BUILT_IN_PRESETS: readonly StylePreset[] = [
  ...PRESET_COLORS.map(([slug, name, strokeColor, fillColor]) => ({
    id: `solid-${slug}`,
    name,
    style: { strokeColor, fillColor, fillStyle: "solid" as const },
  })),
  ...PRESET_COLORS.map(([slug, name, strokeColor, fillColor, gradientColor]) => ({
    id: `gradient-${slug}`,
    name: `${name}, градиент`,
    style: {
      strokeColor,
      fillColor,
      fillStyle: "gradient" as const,
      gradientColor,
      gradientDirection: "south" as const,
    },
  })),
];

const HEX = /^#[0-9a-f]{6}$/i;

export function isColor(value: unknown): value is string {
  return typeof value === "string" && (value in THEME_COLORS || HEX.test(value));
}

const isGradientColor = (value: unknown): value is string => value === "auto" || isColor(value);

// Accepts user input like "3B82F6", "#3b82f6" or "#38f"; returns "#rrggbb" or null.
export function normalizeHex(input: string): string | null {
  let hex = input.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(hex)) {
    hex = [...hex].map((c) => c + c).join("");
  }
  return /^[0-9a-f]{6}$/.test(hex) ? `#${hex}` : null;
}

export function resolveColor(value: string, dark: boolean): number {
  if (value === "ink" || value === "paper") {
    return THEME_COLORS[value][dark ? "dark" : "light"];
  }
  return HEX.test(value) ? Number.parseInt(value.slice(1), 16) : THEME_COLORS.ink.light;
}

export function colorToCss(value: string, dark: boolean): string {
  return toCss(resolveColor(value, dark));
}

export function toCss(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}

// The canvas: half a tone off "paper", so frames (white sheets by default)
// stand out from it — zinc-100 in the light theme, zinc-900 in the dark one.
export function canvasBackground(dark: boolean): number {
  return dark ? 0x18181b : 0xf4f4f5;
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

function luminance(color: number): number {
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
    return luminance(resolveColor(style.fillColor, dark)) > 0.5 ? 0x000000 : 0xfafafa;
  }
  return resolveColor("ink", dark);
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
  (ICON_SIZES as readonly unknown[]).includes(value);
const isIconCorner = oneOf(ICON_CORNERS);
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
    iconSize: field("iconSize", isIconSize),
    iconCorner: field("iconCorner", isIconCorner),
  };
}

export function parseStyleObject(value: unknown): NodeStyle {
  const record =
    typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  return parseStyle((key) => record[key]);
}
