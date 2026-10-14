import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { canvasBackground, DEFAULT_STYLE, FRAME_STYLE, resolveColor } from "./style";
import { documentSurface } from "./surface";

// WCAG 2 contrast of two 0xrrggbb colours.
function contrast(a: number, b: number): number {
  const luminance = (color: number) => {
    const [r, g, bl] = [16, 8, 0].map((shift) => {
      const c = ((color >> shift) & 0xff) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

// The theme's tokens (src/index.css), light (:root) and dark (.dark).
const css = readFileSync(path.join(import.meta.dirname, "..", "index.css"), "utf8");
function token(selector: ":root" | ".dark", name: string): number {
  const start = css.indexOf(`\n${selector} {`);
  const block = css.slice(start, css.indexOf("\n}", start));
  const value = new RegExp(`--${name}:\\s*#([0-9a-f]{6})\\s*;`, "i").exec(block)?.[1];
  if (!value) throw new Error(`--${name} is missing in ${selector}`);
  return Number.parseInt(value, 16);
}

// Diagrams are drawn in print colours (`dark = false`) whatever the theme.
const ink = resolveColor(DEFAULT_STYLE.strokeColor, false);
const text = resolveColor(DEFAULT_STYLE.textColor, false);

describe.each([
  ["light", false, ":root"],
  ["dark", true, ".dark"],
] as const)("the canvas in the %s theme", (_name, dark, selector) => {
  const surface = documentSurface(dark);

  it("is paper: default borders and words read on it as on the light one", () => {
    expect(contrast(ink, surface.canvas)).toBeGreaterThanOrEqual(7);
    expect(contrast(text, surface.canvas)).toBeGreaterThanOrEqual(7);
  });

  it("is never the dark chrome", () => {
    // Lighter than the frames' border (#ddd8d5), darker than their white.
    const border = resolveColor(FRAME_STYLE.strokeColor, false);
    expect(contrast(surface.canvas, 0x000000)).toBeGreaterThan(contrast(border, 0x000000));
    expect(contrast(0xffffff, surface.canvas)).toBeGreaterThan(1.1);
    expect(contrast(0xffffff, surface.canvas)).toBeLessThan(1.5);
  });

  it("has frame names at 4.5:1 (12px) and a selection that reads", () => {
    expect(contrast(surface.frameLabel, surface.canvas)).toBeGreaterThanOrEqual(4.5);
    // Outlines and handles (3:1 for graphics); white words on its chips.
    expect(contrast(surface.ring, surface.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(0xffffff, surface.ring)).toBeGreaterThanOrEqual(4.5);
  });

  it("is what the --document tokens say", () => {
    expect(token(selector, "document")).toBe(surface.canvas);
    expect(token(selector, "document-foreground")).toBe(text);
    expect(token(selector, "document-muted-foreground")).toBe(surface.frameLabel);
    expect(token(selector, "document-ring")).toBe(surface.ring);
  });

  it("is the canvas tone line labels sit on", () => {
    expect(canvasBackground(dark)).toBe(surface.canvas);
  });
});

it("dims the paper only a little in the dark theme", () => {
  const light = documentSurface(false);
  const dark = documentSurface(true);
  expect(contrast(ink, dark.canvas)).toBeGreaterThanOrEqual(0.85 * contrast(ink, light.canvas));
  expect(dark.ring).toBe(light.ring);
});
