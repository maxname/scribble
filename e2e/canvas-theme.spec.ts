// The canvas is the diagram's paper in both themes (audit R2-U1): diagrams
// keep their print colours, so after switching to the dark theme a default
// block — no fill, an ink border and ink words — still reads on the canvas,
// as the screen shows it (sampled pixels, the canvas is not in the DOM); and
// switching the theme changes neither the stored page nor its PNG.

import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

// Server copies are written a moment after the edit.
const STORED = { timeout: 15_000 };

// A block of 320 × 160 at the origin (world px; 100%, so screen px too).
const BLOCK = { x: 0, y: 0, width: 320, height: 160 };
const WORDS = "Шлюз оплаты";

type Rgb = [number, number, number];

const luminance = (color: Rgb) => {
  const [r, g, b] = color.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
// WCAG 2 contrast ratio.
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

// What the screen shows in a box (page px), pixel by pixel.
async function pixelsIn(
  page: Page,
  box: { x: number; y: number; width: number; height: number },
): Promise<Rgb[]> {
  const shot = await page.screenshot({
    clip: {
      x: Math.round(box.x),
      y: Math.round(box.y),
      width: Math.round(box.width),
      height: Math.round(box.height),
    },
  });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d") as CanvasRenderingContext2D;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    const all: [number, number, number][] = [];
    for (let i = 0; i < pixels.length; i += 4) {
      all.push([pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0]);
    }
    return all;
  }, shot.toString("base64"));
}

// The contrast of what is drawn in a box against `background`: its pixel
// farthest from it (the core of a stroke or a letter, past the anti-aliased
// edge), whichever way.
async function contrastIn(
  page: Page,
  box: { x: number; y: number; width: number; height: number },
  background: Rgb,
): Promise<number> {
  return Math.max(...(await pixelsIn(page, box)).map((pixel) => contrast(pixel, background)));
}

// ⇧⌘E saves the whole page (nothing selected) as a PNG: its bytes.
async function pagePng(page: Page): Promise<Buffer> {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.keyboard.press("ControlOrMeta+Shift+E"),
  ]);
  return readFile(await download.path());
}

test("a default block reads on the canvas in the dark theme; the page and its PNG stay as they were", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.locator("html")).toHaveClass(/\blight\b/);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();

  // A plain rectangle in the default style, with words.
  await canvas.pickTool("r", "Прямоугольник");
  await canvas.dragWorld(
    { x: BLOCK.x, y: BLOCK.y },
    { x: BLOCK.x + BLOCK.width, y: BLOCK.y + BLOCK.height },
  );
  await canvas.writeLabel(WORDS);
  await canvas.pickTool("v", "Выделение");
  await page.keyboard.press("Escape"); // nothing selected: no ring over the border
  await expect
    .poll(
      async () => (await api.storedNodes(project.id, project.pageId)).map((n) => n.text),
      STORED,
    )
    .toEqual([WORDS]);
  const stored = await api.storedNodes(project.id, project.pageId);
  const png = await pagePng(page);

  // Where to look (page px): bare canvas left of the block, a strip across
  // its left border at mid-height, its words (centred), and inside it, clear
  // of the words (no fill: the canvas shows through).
  const outside = await canvas.world({ x: BLOCK.x - 48, y: BLOCK.y + BLOCK.height / 2 });
  const borderAt = await canvas.world({ x: BLOCK.x, y: BLOCK.y + BLOCK.height / 2 });
  const middle = await canvas.world({
    x: BLOCK.x + BLOCK.width / 2,
    y: BLOCK.y + BLOCK.height / 2,
  });
  const inside = await canvas.world({ x: BLOCK.x + 24, y: BLOCK.y + 24 });
  // The pointer off the block (no hover outline, no «+»).
  const away = await canvas.at({ x: 0.92, y: 0.85 });
  await page.mouse.move(away.x, away.y);

  // How the block reads: its border and its words against the canvas round
  // and inside it.
  const readability = async () => {
    const background = await canvas.pixel(outside);
    const within = await canvas.pixel(inside);
    const strip = { x: borderAt.x - 6, y: borderAt.y - 4, width: 12, height: 8 };
    const label = { x: middle.x - 40, y: middle.y - 8, width: 80, height: 16 };
    return {
      canvas: luminance(background),
      border: await contrastIn(page, strip, background),
      words: await contrastIn(page, label, within),
    };
  };
  const light = await readability();
  expect(light.border).toBeGreaterThanOrEqual(4.5);
  expect(light.words).toBeGreaterThanOrEqual(4.5);

  // The dark theme, from the header's theme menu.
  await page.getByRole("button", { name: "Сменить тему" }).click();
  await page.getByRole("menuitemradio", { name: "Тёмная" }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.mouse.move(away.x, away.y);

  // The canvas stays paper and the block reads on it (it was #28211d on
  // #1e1916, 1.1:1); the chrome over it (the toolbar) went dark.
  await expect.poll(async () => (await readability()).border).toBeGreaterThanOrEqual(4.5);
  const dark = await readability();
  expect(dark.canvas).toBeGreaterThan(0.5);
  expect(dark.words).toBeGreaterThanOrEqual(4.5);
  const toolbar = await canvas.tools.evaluate(
    (group) => getComputedStyle(group.parentElement as HTMLElement).backgroundColor,
  );
  const [r = 0, g = 0, b = 0] = (toolbar.match(/\d+/g) ?? []).map(Number);
  expect(luminance([r, g, b])).toBeLessThan(0.1);

  // Nothing about the document changed: the stored page, and its PNG pixel
  // for pixel.
  expect(await api.storedNodes(project.id, project.pageId)).toEqual(stored);
  expect((await pagePng(page)).equals(png)).toBe(true);
});
