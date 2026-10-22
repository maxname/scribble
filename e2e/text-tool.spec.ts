// The «Текст» tool (T): a click puts words on the canvas and types them at
// once (the width follows them), a drag gives them a width to wrap in, words
// left empty go without an undo step behind them, and the text toolbar
// formats them as it does a block's (src/canvas/text-element.ts).

import type { Page } from "@playwright/test";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

const STORED = { timeout: 15_000 };

// How many dark pixels the canvas drew in a box of the page (words are ink).
async function inkIn(page: Page, box: { x: number; y: number; width: number; height: number }) {
  const shot = await page.screenshot({ clip: box });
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
    let dark = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if ((pixels[i] ?? 255) + (pixels[i + 1] ?? 255) + (pixels[i + 2] ?? 255) < 300) dark++;
    }
    return dark;
  }, shot.toString("base64"));
}

// The text field the canvas opened for typing.
const field = (page: Page) => page.getByRole("textbox", { name: "Текст", exact: true });

async function textAt(canvas: CanvasPage, world: { x: number; y: number }) {
  await canvas.pickTool("t", "Текст");
  const at = await canvas.world(world);
  await canvas.page.mouse.click(at.x, at.y);
  await expect(field(canvas.page)).toBeFocused();
}

test("T and a click put a text there and type it at once; Esc keeps it, drawn", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await textAt(canvas, { x: 96, y: 96 });
  await page.keyboard.type("Заголовок");
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveCount(0);
  // Selected as «Текст», named by its words in the outline.
  await expect(canvas.host).toHaveAttribute("aria-description", /Текст · \d+ × \d+/);
  await expect(canvas.layers.locator("[data-kind=text]")).toHaveText("Заголовок");
  await expect(canvas.panel.getByRole("heading", { name: "Текст", level: 2 })).toBeVisible();
  await expect(canvas.panel.getByText("Заливка и граница")).toHaveCount(0);
  await expect
    .poll(async () => {
      const [node] = await api.storedNodes(project.id, project.pageId);
      return node && [node.type, node.text, node.autoWidth, node.x, node.y, node.textAlign];
    }, STORED)
    .toEqual(["text", "Заголовок", true, 96, 96, "left"]);
  const [node] = await api.storedNodes(project.id, project.pageId);
  // As wide as its words, one 14 px line tall.
  expect(Number(node?.width)).toBeGreaterThan(50);
  expect(Number(node?.width)).toBeLessThan(110);
  expect(node?.height).toBe(18);
  // The words are on the canvas (ink where they are), the panel's
  // properties aside: nothing round them.
  await page.keyboard.press("Escape");
  const corner = await canvas.world({ x: 96, y: 96 });
  expect(await inkIn(page, { ...corner, width: 80, height: 18 })).toBeGreaterThan(40);
  expect(await inkIn(page, { x: corner.x, y: corner.y + 22, width: 80, height: 12 })).toBe(0);
});

test("a dragged box makes a fixed width: the words wrap in it, the height grows", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.pickTool("t", "Текст");
  await canvas.dragWorld({ x: 64, y: 64 }, { x: 224, y: 96 });
  await expect(field(page)).toBeFocused();
  await page.keyboard.type("Сервис отвечает за приём платежей и их сверку с банком");
  await page.keyboard.press("Escape");
  await expect
    .poll(async () => {
      const [node] = await api.storedNodes(project.id, project.pageId);
      return node && [node.type, node.width, node.autoWidth ?? null];
    }, STORED)
    .toEqual(["text", 160, null]);
  await expect
    .poll(async () => Number((await api.storedNodes(project.id, project.pageId))[0]?.height))
    .toBeGreaterThanOrEqual(3 * 17);
  if (process.env.TEXT_TOOL_SHOT) {
    await textAt(canvas, { x: 64, y: 16 });
    await page.keyboard.press("ControlOrMeta+b");
    await page.keyboard.type("Платёжный шлюз");
    await page.keyboard.press("Escape");
    await canvas.host.screenshot({ path: process.env.TEXT_TOOL_SHOT });
  }
});

test("pulling a text's side fixes its width: the words wrap, the height follows", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await textAt(canvas, { x: 96, y: 96 });
  await page.keyboard.type("Сервис отвечает за приём платежей");
  await page.keyboard.press("Escape");
  await expect
    .poll(async () => (await api.storedNodes(project.id, project.pageId))[0]?.autoWidth, STORED)
    .toBe(true);
  const [auto] = await api.storedNodes(project.id, project.pageId);
  // Its right side (selected: its handles show) pulled in to 96 px wide.
  const side = await canvas.world({ x: 96 + Number(auto?.width), y: 96 + 9 });
  const to = await canvas.world({ x: 96 + 96, y: 96 + 9 });
  await page.mouse.move(side.x, side.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => {
      const [node] = await api.storedNodes(project.id, project.pageId);
      return node && [node.width, node.autoWidth ?? null, Number(node.height) > 18 * 2];
    }, STORED)
    .toEqual([96, null, true]);
});

test("a text put in a frame goes into it", async ({ page, api, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.pickTool("f", "Фрейм");
  await canvas.dragWorld({ x: 0, y: 0 }, { x: 320, y: 224 });
  await textAt(canvas, { x: 32, y: 32 });
  await page.keyboard.type("Подпись листа");
  await page.keyboard.press("Escape");
  await expect
    .poll(async () => {
      const nodes = await api.storedNodes(project.id, project.pageId);
      const frame = nodes.find((node) => node.type === "frame");
      const text = nodes.find((node) => node.type === "text");
      return !!frame && text?.parent === frame.id;
    }, STORED)
    .toBe(true);
});

test("a text left empty goes, leaving no step to undo", async ({ page, api, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await textAt(canvas, { x: 96, y: 96 });
  await page.keyboard.type("x");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveCount(0);
  await expect(canvas.layers.locator("[data-kind=text]")).toHaveCount(0);
  await expect(canvas.toolbar.getByRole("button", { name: "Отменить" })).toBeDisabled();
  await expect.poll(() => api.storedNodes(project.id, project.pageId), STORED).toEqual([]);
});

test("the text toolbar makes a text's words bold", async ({ page, api, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await textAt(canvas, { x: 96, y: 96 });
  await page.keyboard.type("Важно");
  await page.keyboard.press("ControlOrMeta+a");
  const bar = page.getByRole("toolbar", { name: "Форматирование текста" });
  await bar.getByRole("button", { name: "Жирный" }).click();
  await page.keyboard.press("Escape");
  await expect
    .poll(async () => {
      const [node] = await api.storedNodes(project.id, project.pageId);
      return node && [node.type, node.text, node.rich];
    }, STORED)
    .toEqual(["text", "Важно", [{ runs: [{ text: "Важно", b: true }] }]]);
});
