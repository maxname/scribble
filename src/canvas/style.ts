// Visual properties of canvas nodes. Stored as flat fields next to the
// geometry in each node's Y.Map; missing or malformed fields fall back to the
// defaults, so nodes drawn before styles existed keep their look. The value
// sets are shared with the API (project style presets) via @shared/schemas.
import {
  ARROW_HEADS,
  FILL_STYLES,
  GRADIENT_DIRECTIONS,
  MAX_RADIUS,
  MAX_STROKE_WIDTH,
  MIN_STROKE_WIDTH,
  STROKE_STYLES,
} from "@shared/schemas";

export {
  ARROW_HEADS,
  FILL_STYLES,
  GRADIENT_DIRECTIONS,
  MAX_RADIUS,
  MAX_STROKE_WIDTH,
  MIN_STROKE_WIDTH,
  STROKE_STYLES,
};

export type StrokeStyle = (typeof STROKE_STYLES)[number];
export type FillStyle = (typeof FILL_STYLES)[number];
export type GradientDirection = (typeof GRADIENT_DIRECTIONS)[number];
export type ArrowHead = (typeof ARROW_HEADS)[number];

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
  startArrow: ArrowHead;
  endArrow: ArrowHead;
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
  startArrow: "none",
  endArrow: "none",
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
  { value: "ink", name: "Black" },
  { value: "#a1a1aa", name: "Gray" },
  { value: "#8fb0d9", name: "Blue" },
  { value: "#94c4a0", name: "Green" },
  { value: "#e8b27d", name: "Orange" },
  { value: "#dcc274", name: "Yellow" },
  { value: "#e39d9d", name: "Red" },
  { value: "#b9a3d6", name: "Purple" },
  { value: "paper", name: "White" },
  { value: "#f4f4f5", name: "Light gray" },
  { value: "#eaf2fd", name: "Light blue" },
  { value: "#edf7ef", name: "Light green" },
  { value: "#fdf3e7", name: "Light orange" },
  { value: "#fefae8", name: "Light yellow" },
  { value: "#fdeeee", name: "Light red" },
  { value: "#f4eefb", name: "Light purple" },
];

export interface StylePreset {
  id: string;
  name: string;
  style: Partial<NodeStyle>;
}

// [name, stroke, fill, gradient end]. Pastel fills with a muted stroke of the
// same hue; gradients only drift to a slightly deeper tint of the fill.
const PRESET_COLORS: [string, string, string, string][] = [
  ["Default", "ink", "paper", "#f4f4f5"],
  ["Gray", "#a1a1aa", "#f4f4f5", "#e4e4e7"],
  ["Blue", "#8fb0d9", "#eaf2fd", "#d6e5fa"],
  ["Green", "#94c4a0", "#edf7ef", "#d9efdf"],
  ["Orange", "#e8b27d", "#fdf3e7", "#fae3cb"],
  ["Yellow", "#dcc274", "#fefae8", "#fbf1c8"],
  ["Red", "#e39d9d", "#fdeeee", "#f8dada"],
  ["Purple", "#b9a3d6", "#f4eefb", "#e7dcf6"],
];

// Like draw.io's style palette: one click sets stroke and fill together.
export const BUILT_IN_PRESETS: readonly StylePreset[] = [
  ...PRESET_COLORS.map(([name, strokeColor, fillColor]) => ({
    id: `solid-${name.toLowerCase()}`,
    name,
    style: { strokeColor, fillColor, fillStyle: "solid" as const },
  })),
  ...PRESET_COLORS.map(([name, strokeColor, fillColor, gradientColor]) => ({
    id: `gradient-${name.toLowerCase()}`,
    name: `${name} gradient`,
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

export function canvasBackground(dark: boolean): number {
  return resolveColor("paper", dark);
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

// Reads a style from untrusted data (remote document, localStorage, API).
export function parseStyle(get: (key: keyof NodeStyle) => unknown): NodeStyle {
  const field = <T>(key: keyof NodeStyle, valid: (value: unknown) => value is T): T => {
    const value = get(key);
    return valid(value) ? value : (DEFAULT_STYLE[key] as T);
  };
  const strokeWidth = get("strokeWidth");
  const radius = get("radius");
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
    shadow: field("shadow", (value): value is boolean => typeof value === "boolean"),
    startArrow: field("startArrow", isArrowHead),
    endArrow: field("endArrow", isArrowHead),
  };
}

export function parseStyleObject(value: unknown): NodeStyle {
  const record =
    typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  return parseStyle((key) => record[key]);
}
