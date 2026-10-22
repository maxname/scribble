// The dark theme (decision R1, mockups 5.6–5.10): the desk round the sheets
// goes dark, a sheet (a top-level frame) stays light paper with its blocks
// in their print colours, and a block lying on the desk outside any sheet is
// drawn in dark-theme colours so it still reads — as the screen shows it
// (sampled pixels, the canvas is not in the DOM). Switching the theme
// changes neither the stored page nor its PNG (always print colours).

import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { layoutSequence, parseSequence } from "../src/canvas/sequence.ts";
import { HEAD_NAME } from "../src/canvas/sequence-edit.ts";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

// Server copies are written a moment after the edit.
const STORED = { timeout: 15_000 };

// World px (100%, so screen px too): a sheet at the origin, a block on it,
// and a block below it on the desk.
const SHEET = { x: 0, y: 0, width: 320, height: 224 };
const ON_SHEET = { x: 48, y: 48, width: 224, height: 112 };
const LOOSE = { x: 0, y: 288, width: 224, height: 112 };
const SHEET_WORDS = "Шлюз оплаты";
const LOOSE_WORDS = "Склад";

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

test("the desk goes dark, a sheet stays light, a block on the desk reads; the page and its PNG stay as they were", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.locator("html")).toHaveClass(/\blight\b/);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();

  // A sheet, a plain rectangle on it and one on the desk, in the default
  // style, with words.
  await canvas.pickTool("f", "Фрейм");
  await canvas.dragWorld(
    { x: SHEET.x, y: SHEET.y },
    { x: SHEET.x + SHEET.width, y: SHEET.y + SHEET.height },
  );
  for (const [block, words] of [
    [ON_SHEET, SHEET_WORDS],
    [LOOSE, LOOSE_WORDS],
  ] as const) {
    await canvas.pickTool("r", "Прямоугольник");
    await canvas.dragWorld(
      { x: block.x, y: block.y },
      { x: block.x + block.width, y: block.y + block.height },
    );
    await canvas.writeLabel(words);
  }
  await canvas.pickTool("v", "Выделение");
  await page.keyboard.press("Escape"); // nothing selected: no ring over the borders
  await expect
    .poll(async () => (await api.storedNodes(project.id, project.pageId)).length, STORED)
    .toBe(3);
  const stored = await api.storedNodes(project.id, project.pageId);
  const sheet = stored.find((node) => node.type === "frame");
  expect(stored.find((node) => node.text === SHEET_WORDS)?.parent).toBe(sheet?.id);
  expect(stored.find((node) => node.text === LOOSE_WORDS)?.parent ?? null).toBeNull();
  const png = await pagePng(page);

  // Where to look (page px): bare desk left of the sheet, the sheet's paper
  // clear of its block, and for each block a strip across its left border
  // at mid-height, its words (centred) and inside it, clear of the words (no
  // fill: what is under it shows through).
  const desk = await canvas.world({ x: SHEET.x - 48, y: SHEET.y + SHEET.height / 2 });
  const paper = await canvas.world({ x: SHEET.x + 16, y: SHEET.y + SHEET.height - 16 });
  const places = async (block: typeof ON_SHEET) => ({
    border: await canvas.world({ x: block.x, y: block.y + block.height / 2 }),
    middle: await canvas.world({ x: block.x + block.width / 2, y: block.y + block.height / 2 }),
    inside: await canvas.world({ x: block.x + 16, y: block.y + 16 }),
  });
  const onSheet = await places(ON_SHEET);
  const loose = await places(LOOSE);
  // The pointer off the blocks (no hover outline, no «+»).
  const away = await canvas.at({ x: 0.92, y: 0.85 });
  await page.mouse.move(away.x, away.y);

  // How a block reads: its border against what is round it, its words
  // against what is inside it.
  const reads = async (at: Awaited<ReturnType<typeof places>>, round: { x: number; y: number }) => {
    const background = await canvas.pixel(round);
    const within = await canvas.pixel(at.inside);
    const strip = { x: at.border.x - 6, y: at.border.y - 4, width: 12, height: 8 };
    const label = { x: at.middle.x - 30, y: at.middle.y - 8, width: 60, height: 16 };
    return {
      border: await contrastIn(page, strip, background),
      words: await contrastIn(page, label, within),
    };
  };
  const looseRound = await canvas.world({ x: LOOSE.x - 48, y: LOOSE.y + LOOSE.height / 2 });
  const sheetRound = await canvas.world({
    x: ON_SHEET.x - 24,
    y: ON_SHEET.y + ON_SHEET.height / 2,
  });
  for (const result of [await reads(onSheet, sheetRound), await reads(loose, looseRound)]) {
    expect(result.border).toBeGreaterThanOrEqual(4.5);
    expect(result.words).toBeGreaterThanOrEqual(4.5);
  }
  const lightPaper = luminance(await canvas.pixel(paper));

  // The dark theme, from the header's theme menu.
  await page.getByRole("button", { name: "Сменить тему" }).click();
  await page.getByRole("menuitemradio", { name: "Тёмная" }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.mouse.move(away.x, away.y);

  // The desk goes dark (#1c1713), the sheet stays light paper as it was.
  await expect.poll(async () => luminance(await canvas.pixel(desk))).toBeLessThan(0.05);
  expect(luminance(await canvas.pixel(paper))).toBeCloseTo(lightPaper, 2);
  // The block on the sheet keeps its print ink and reads on the paper.
  const sheetDark = await reads(onSheet, sheetRound);
  expect(sheetDark.border).toBeGreaterThanOrEqual(4.5);
  expect(sheetDark.words).toBeGreaterThanOrEqual(4.5);
  expect(luminance(await canvas.pixel(onSheet.inside))).toBeGreaterThan(0.5);
  // The block on the desk is drawn in light ink and reads on the dark desk
  // (in print ink it would be #28211d on #1c1713, 1.1:1).
  await expect.poll(async () => (await reads(loose, looseRound)).border).toBeGreaterThanOrEqual(3);
  expect((await reads(loose, looseRound)).words).toBeGreaterThanOrEqual(4.5);
  expect(luminance(await canvas.pixel(loose.inside))).toBeLessThan(0.05);

  // The chrome over the canvas (the toolbar) went dark.
  const toolbar = await canvas.tools.evaluate(
    (group) => getComputedStyle(group.parentElement as HTMLElement).backgroundColor,
  );
  const [r = 0, g = 0, b = 0] = (toolbar.match(/\d+/g) ?? []).map(Number);
  expect(luminance([r, g, b])).toBeLessThan(0.1);

  // Nothing about the document changed: the stored page, and its PNG pixel
  // for pixel (print colours, the block on the desk too).
  expect(await api.storedNodes(project.id, project.pageId)).toEqual(stored);
  expect((await pagePng(page)).equals(png)).toBe(true);

  // Back to the light theme: the desk is light paper again.
  await page.getByRole("button", { name: "Сменить тему" }).click();
  await page.getByRole("menuitemradio", { name: "Светлая" }).click();
  await expect.poll(async () => luminance(await canvas.pixel(desk))).toBeGreaterThan(0.5);
});

// A sequence diagram lying on the page outside any sheet (stage 12): its
// participants' names and its arrows lie on the bare desk, so in the dark
// theme they are lifted to read there (src/canvas/desk-diagrams.ts).
const DIAGRAM_AT = { x: 32, y: 48 };
const DIAGRAM = {
  participants: [
    { id: "client", name: "Клиент", kind: "actor", tone: "orange" },
    { id: "api", name: "Order API", kind: "service", tone: "blue" },
  ],
  items: [{ type: "message", id: "pay", from: "client", to: "api", text: "pay()", kind: "sync" }],
};

test("a sequence diagram on the dark desk outside a sheet reads", async ({
  page,
  createProject,
}) => {
  const laid = layoutSequence(parseSequence(DIAGRAM), DIAGRAM_AT);
  const project = await createProject({
    pages: [
      {
        name: "Сценарий",
        nodes: [
          {
            id: "diagram",
            type: "sequence",
            ...DIAGRAM_AT,
            width: laid.width,
            height: laid.height,
            sequence: DIAGRAM,
            text: "Последовательность",
          },
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Сменить тему" }).click();
  await page.getByRole("menuitemradio", { name: "Тёмная" }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  const away = await canvas.at({ x: 0.92, y: 0.85 });
  await page.mouse.move(away.x, away.y);

  // Bare desk left of the diagram; the client's name under its figure; the
  // call's arrow just right of the client's lifeline (clear of its words).
  const desk = await canvas.world({ x: DIAGRAM_AT.x - 24, y: DIAGRAM_AT.y + 40 });
  await expect.poll(async () => luminance(await canvas.pixel(desk))).toBeLessThan(0.05);
  const background = await canvas.pixel(desk);
  const [client] = laid.participants;
  const [call] = laid.messages;
  if (!client || !call) throw new Error("layout");
  const name = await canvas.world({ x: client.x - 24, y: client.head.y + HEAD_NAME.top });
  const arrow = await canvas.world({ x: call.x1 + 20, y: call.y - 4 });
  // In print ink both would be about 1.1:1 on the dark desk.
  await expect
    .poll(async () => contrastIn(page, { ...name, width: 48, height: 16 }, background))
    .toBeGreaterThanOrEqual(4.5);
  expect(
    await contrastIn(page, { ...arrow, width: 16, height: 8 }, background),
  ).toBeGreaterThanOrEqual(3);
});
