import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio as contrast, DESK_INK } from "./desk";
import { canvasBackground, DEFAULT_STYLE, FRAME_STYLE, resolveColor } from "./style";
import { documentSurface } from "./surface";

// The theme's tokens (src/index.css), light (:root) and dark (.dark).
const css = readFileSync(path.join(import.meta.dirname, "..", "index.css"), "utf8");
function token(selector: ":root" | ".dark", name: string): number {
  const start = css.indexOf(`\n${selector} {`);
  const block = css.slice(start, css.indexOf("\n}", start));
  const value = new RegExp(`--${name}:\\s*#([0-9a-f]{6})\\s*;`, "i").exec(block)?.[1];
  if (!value) throw new Error(`--${name} is missing in ${selector}`);
  return Number.parseInt(value, 16);
}

// Sheets are drawn in print colours (`dark = false`) whatever the theme.
const ink = resolveColor(DEFAULT_STYLE.strokeColor, false);
const text = resolveColor(DEFAULT_STYLE.textColor, false);
const white = 0xffffff;

describe.each([
  ["light", false, ":root"],
  ["dark", true, ".dark"],
] as const)("the desk in the %s theme", (_name, dark, selector) => {
  const surface = documentSurface(dark);
  // The words drawn on the desk: print ink on the light one, light ink on
  // the dark one (desk.ts).
  const words = dark ? DESK_INK : text;

  it("has words and borders that read on it", () => {
    expect(contrast(words, surface.canvas)).toBeGreaterThanOrEqual(7);
  });

  it("keeps sheets light: print ink reads on an unfilled sheet's paper", () => {
    expect(contrast(ink, surface.sheet)).toBeGreaterThanOrEqual(7);
    expect(contrast(text, surface.sheet)).toBeGreaterThanOrEqual(7);
    expect(surface.sheet).toBe(documentSurface(false).canvas);
  });

  it("has frame names at 4.5:1 (12px) and a selection that reads on it and on sheets", () => {
    expect(contrast(surface.frameLabel, surface.canvas)).toBeGreaterThanOrEqual(4.5);
    // Outlines and handles (3:1 for graphics) on the desk and on white
    // sheets; white words on its chips.
    expect(contrast(surface.ring, surface.canvas)).toBeGreaterThanOrEqual(3);
    expect(contrast(surface.ring, white)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(white, surface.ring)).toBeGreaterThanOrEqual(4.5);
  });

  it("has hint pills that show on it, light words on them", () => {
    expect(contrast(0xfdfaf8, surface.hint)).toBeGreaterThanOrEqual(7);
    expect(contrast(surface.hint, surface.canvas)).toBeGreaterThan(1.15);
  });

  it("is what the --desk tokens say", () => {
    expect(token(selector, "desk")).toBe(surface.canvas);
    expect(token(selector, "desk-foreground")).toBe(words);
    expect(token(selector, "desk-muted-foreground")).toBe(surface.frameLabel);
    expect(token(selector, "desk-ring")).toBe(surface.ring);
  });

  it("keeps --document the light paper print-coloured pictures sit on", () => {
    expect(contrast(token(selector, "document-foreground"), token(selector, "document"))).toBe(
      contrast(text, token(selector, "document")),
    );
    expect(contrast(text, token(selector, "document"))).toBeGreaterThanOrEqual(7);
    expect(
      contrast(token(selector, "document-muted-foreground"), token(selector, "document")),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

it("draws sheets in print colours on the light desk", () => {
  const light = documentSurface(false);
  expect(light.dark).toBe(false);
  expect(canvasBackground(false)).toBe(light.canvas);
  expect(contrast(ink, light.canvas)).toBeGreaterThanOrEqual(7);
  // White frames stand out from it, a little.
  const border = resolveColor(FRAME_STYLE.strokeColor, false);
  expect(contrast(light.canvas, 0x000000)).toBeGreaterThan(contrast(border, 0x000000));
  expect(contrast(white, light.canvas)).toBeGreaterThan(1.05);
});

it("makes the desk dark in the dark theme, a step off the chrome", () => {
  const surface = documentSurface(true);
  expect(surface.dark).toBe(true);
  expect(contrast(white, surface.canvas)).toBeGreaterThanOrEqual(15);
  // The chrome's background (#140f0c): close, not the same.
  expect(surface.canvas).not.toBe(token(".dark", "background"));
  expect(contrast(surface.canvas, token(".dark", "background"))).toBeLessThan(1.15);
});
