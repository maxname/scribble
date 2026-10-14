import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The theme's colour tokens (src/index.css), light (:root) and dark (.dark).
const css = readFileSync(path.join(import.meta.dirname, "index.css"), "utf8");

function tokens(selector: ":root" | ".dark"): Map<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  const block = css.slice(start, css.indexOf("\n}", start));
  return new Map(
    [...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [
      m[1] as string,
      (m[2] as string).toLowerCase(),
    ]),
  );
}

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;
// `top` at `alpha` over an opaque `bottom` (Tailwind's bg-x/10).
const over = (top: Rgb, bottom: Rgb, alpha: number): Rgb =>
  top.map((c, i) => c * alpha + (bottom[i] as number) * (1 - alpha)) as Rgb;
const luminance = (color: Rgb) => {
  const [r, g, b] = color.map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
// WCAG 2 contrast ratio.
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe.each([":root", ".dark"] as const)("theme %s", (selector) => {
  const theme = tokens(selector);
  const color = (name: string) => {
    const value = theme.get(name);
    if (!value) throw new Error(`--${name} is missing in ${selector}`);
    return rgb(value);
  };
  // Badges sit on cards, the page and popovers.
  const surfaces = ["card", "background", "popover"];

  it("soft primary badges (owner, my avatar) read at 4.5:1", () => {
    expect(
      contrast(color("primary-soft-foreground"), color("primary-soft")),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("info-tinted badges (editor) read at 4.5:1", () => {
    for (const surface of surfaces) {
      const badge = over(color("info"), color(surface), 0.1);
      expect(contrast(color("info"), badge)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
