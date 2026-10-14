// Text contrast as the page renders it: the element's computed text colour
// over its background — its own, laid over its ancestors' down to the first
// opaque one — as the WCAG ratio (4.5 is AA for body-size text).

import type { Locator } from "@playwright/test";

export function contrastOf(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    // A 1×1 canvas parses any CSS colour (rgb, oklab, color-mix…) and
    // composites translucent ones as the page does.
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("No 2D canvas");
    const alphaOf = (color: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return (context.getImageData(0, 0, 1, 1).data[3] ?? 0) / 255;
    };
    const layers: string[] = [];
    for (let node: Element | null = element; node; node = node.parentElement) {
      const color = getComputedStyle(node).backgroundColor;
      const alpha = alphaOf(color);
      if (alpha > 0) layers.push(color);
      if (alpha === 1) break;
    }
    // The canvas behind everything when nothing is opaque: white.
    context.clearRect(0, 0, 1, 1);
    for (const color of ["#ffffff", ...layers.reverse()]) {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    }
    const background = context.getImageData(0, 0, 1, 1).data;
    context.fillStyle = getComputedStyle(element).color;
    context.fillRect(0, 0, 1, 1);
    const text = context.getImageData(0, 0, 1, 1).data;
    const luminance = (rgba: Uint8ClampedArray) => {
      const [r, g, b] = [rgba[0], rgba[1], rgba[2]].map((channel) => {
        const c = (channel ?? 0) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      }) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [light, dark] = [luminance(text), luminance(background)].sort((a, b) => b - a) as [
      number,
      number,
    ];
    return (light + 0.05) / (dark + 0.05);
  });
}
