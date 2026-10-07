// Visual properties of canvas nodes. Stored as flat fields next to the
// geometry in each node's Y.Map; missing or malformed fields fall back to the
// defaults, so nodes drawn before styles existed keep their look.

export type StrokeStyle = "solid" | "dashed" | "dotted";
export type FillStyle = "none" | "solid" | "hatch" | "crosshatch" | "dots";
export type ArrowHead = "none" | "arrow" | "triangle" | "circle" | "diamond";

export const STROKE_STYLES: readonly StrokeStyle[] = ["solid", "dashed", "dotted"];
export const FILL_STYLES: readonly FillStyle[] = ["none", "solid", "hatch", "crosshatch", "dots"];
export const ARROW_HEADS: readonly ArrowHead[] = ["none", "arrow", "triangle", "circle", "diamond"];

export const MIN_STROKE_WIDTH = 1;
export const MAX_STROKE_WIDTH = 16;
export const MAX_RADIUS = 64;

export interface NodeStyle {
  // A palette token ("ink", "paper") or "#rrggbb".
  strokeColor: string;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  fillColor: string;
  fillStyle: FillStyle;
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

// Two rows of eight: strong colors for strokes, light tints for fills.
export const PALETTE: readonly Swatch[] = [
  { value: "ink", name: "Black" },
  { value: "#71717a", name: "Gray" },
  { value: "#ef4444", name: "Red" },
  { value: "#f97316", name: "Orange" },
  { value: "#eab308", name: "Yellow" },
  { value: "#22c55e", name: "Green" },
  { value: "#3b82f6", name: "Blue" },
  { value: "#8b5cf6", name: "Violet" },
  { value: "paper", name: "White" },
  { value: "#f4f4f5", name: "Light gray" },
  { value: "#fee2e2", name: "Light red" },
  { value: "#ffedd5", name: "Light orange" },
  { value: "#fef9c3", name: "Light yellow" },
  { value: "#dcfce7", name: "Light green" },
  { value: "#dbeafe", name: "Light blue" },
  { value: "#ede9fe", name: "Light violet" },
];

const HEX = /^#[0-9a-f]{6}$/i;

export function isColor(value: unknown): value is string {
  return typeof value === "string" && (value in THEME_COLORS || HEX.test(value));
}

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
  return `#${resolveColor(value, dark).toString(16).padStart(6, "0")}`;
}

export function canvasBackground(dark: boolean): number {
  return resolveColor("paper", dark);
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
const isArrowHead = oneOf(ARROW_HEADS);

// Reads a style from untrusted data (remote document, localStorage).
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
