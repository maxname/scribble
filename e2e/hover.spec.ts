// What a hover shows on the canvas (src/canvas/hover.ts): a block's «+»
// after a rest (at once round the selected block), kept off lines; a
// diagram's outline with a chip saying how to go in, and the `move` cursor;
// the folded agent's «Спросить агента ⌘J» fading after 5 s.

import type { Page } from "@playwright/test";
import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";
import { cameraOn, mockupNodes, mockupProjectFile } from "./support/mockup-project.ts";

// A block of 160 × 96 at the origin (world px); its right «+» sits 15 screen
// px out from the middle of its right side at 100 %.
const A = { x: 0, y: 0, width: 160, height: 96 };
const PLUS_OUT = 15;

// The «+» are white discs with a violet cross: their middle is violet.
const violet = ([r, g, b]: [number, number, number]) => b - g > 40 && r - g > 20;

async function drawBlock(canvas: CanvasPage) {
  await canvas.pickTool("r", "Прямоугольник");
  await canvas.dragWorld(A, { x: A.x + A.width, y: A.y + A.height });
  await canvas.pickTool("v", "Выделение");
  await canvas.page.keyboard.press("Escape");
}

test("a hovered block's «+» show after a rest, the selected block's at once", async ({
  page,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  await drawBlock(canvas);
  const away = await canvas.world({ x: 480, y: 320 });
  await page.mouse.move(away.x, away.y);
  const right = await canvas.world({ x: A.width + PLUS_OUT, y: A.height / 2 });
  await expect.poll(async () => violet(await canvas.pixel(right))).toBe(false);

  // Hovered: nothing at first, the «+» once the pointer has rested.
  const centre = await canvas.world({ x: A.width / 2, y: A.height / 2 });
  await page.mouse.move(centre.x, centre.y);
  expect(violet(await canvas.pixel(right))).toBe(false);
  await expect.poll(async () => violet(await canvas.pixel(right))).toBe(true);

  // Leaving takes them away; selecting the block brings them back at once,
  // wherever the pointer is.
  await page.mouse.move(away.x, away.y);
  await expect.poll(async () => violet(await canvas.pixel(right))).toBe(false);
  await page.mouse.click(centre.x, centre.y);
  await page.mouse.move(away.x, away.y);
  await expect.poll(async () => violet(await canvas.pixel(right)), { timeout: 400 }).toBe(true);
  // A press on a «+» is a click: the pointer cursor.
  await page.mouse.move(right.x, right.y);
  await expect.poll(() => canvas.surface.evaluate((el) => el.style.cursor)).toBe("pointer");
});

type Camera = { x: number; y: number; zoom: number };

// The mockups' project opened with the view on «Оплата заказа».
async function openMockup(
  page: Page,
  createProject: (o: { file: (name: string) => Uint8Array }) => Promise<{
    id: string;
    pageId: string;
  }>,
  camera: Camera,
) {
  const project = await createProject({ file: (name) => mockupProjectFile(name) });
  await page.addInitScript(
    (outline) => localStorage.setItem("scribble-outline", JSON.stringify(outline)),
    {
      state: {
        open: {},
        sections: {},
        views: { [project.pageId]: camera },
        sidebar: { width: 240, hidden: false },
        agent: { open: false, width: 340, right: 16, top: 12 },
        agentHintSeen: true,
      },
      version: 1,
    },
  );
  const canvas = await openPage(page, project.id, project.pageId);
  const box = await canvas.host.boundingBox();
  if (!box) throw new Error("no canvas");
  const at = (x: number, y: number) => ({
    x: box.x + camera.x + x * camera.zoom,
    y: box.y + camera.y + y * camera.zoom,
  });
  return { canvas, at };
}

test("a hovered diagram is outlined with a chip, the cursor `move`", async ({
  page,
  createProject,
}) => {
  const camera = cameraOn({ x: 944, y: 0 }, 0.8);
  const { canvas, at } = await openMockup(page, createProject, camera);
  const sequence = mockupNodes().find((node) => node.id === "seq-payment") as StoredNode;
  const { x = 0, y = 0, width = 0 } = sequence;
  // The chip (dark, 22 px high) over its top-left corner: 4 px out, 6 above.
  const chip = at(x, y);
  const onChip = { x: chip.x + 6, y: chip.y - 4 - 6 - 11 };
  const corner = at(x + width / 4, y + 40);
  await page.mouse.move(corner.x - 300, corner.y);
  await expect.poll(async () => Math.max(...(await canvas.pixel(onChip)))).toBeGreaterThan(200);
  await page.mouse.move(corner.x, corner.y, { steps: 4 });
  await expect.poll(async () => Math.max(...(await canvas.pixel(onChip)))).toBeLessThan(90);
  await expect.poll(() => canvas.surface.evaluate((el) => el.style.cursor)).toBe("move");
});

test("«Спросить агента ⌘J» fades after 5 s, the bubble stays", async ({
  page,
  createProject,
  mockAgent,
}) => {
  await mockAgent();
  const project = await createProject();
  await openPage(page, project.id, project.pageId);
  const hint = page.getByTestId("canvas").getByText("Спросить агента");
  await expect(hint).toBeVisible();
  await expect(hint).toBeHidden({ timeout: 7_000 });
  await expect(page.getByRole("button", { name: "Открыть чат агента" })).toBeVisible();
});
