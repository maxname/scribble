// The «+» round a hovered block (sheet 17.7): a click puts the same block
// beside it, joined by a line, and starts typing its label.

import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

// Server copies are written a moment after the edit.
const STORED = { timeout: 15_000 };

// A block of 160 × 96 at the origin (world px, on the grid); its right «+»
// sits 15 screen px out from the middle of its right side (editor.ts).
const A = { x: 0, y: 0, width: 160, height: 96 };
const PLUS_OUT = 15;
const CENTRE = { x: A.x + A.width / 2, y: A.y + A.height / 2 };

const count = (nodes: StoredNode[]) => ({
  blocks: nodes.filter((node) => node.type === "rect").length,
  lines: nodes.filter((node) => node.type === "line").length,
});

async function drawBlock(canvas: CanvasPage, at: { x: number; y: number }) {
  await canvas.pickTool("r", "Прямоугольник");
  await canvas.dragWorld(at, { x: at.x + A.width, y: at.y + A.height });
}

// Hovers the block (A unless given), then goes over to its right «+» the way
// a hand does (through the gap between the block and the «+»), and clicks it.
async function clickRightPlus(canvas: CanvasPage, block = A) {
  await canvas.pickTool("v", "Выделение");
  const centre = await canvas.world({ x: block.x + A.width / 2, y: block.y + A.height / 2 });
  const plus = await canvas.world({ x: block.x + A.width + PLUS_OUT, y: block.y + A.height / 2 });
  await canvas.page.mouse.move(centre.x, centre.y);
  await canvas.page.mouse.move(plus.x, plus.y, { steps: 12 });
  await canvas.page.mouse.click(plus.x, plus.y);
}

test("a «+» over a line leaving that side can still be clicked", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  await drawBlock(canvas, A);
  await drawBlock(canvas, { x: 416, y: 0 });
  // A line from the first block's right side (at its middle, under the «+»)
  // to the second block.
  await canvas.tool("Линия").click();
  await canvas.dragWorld(CENTRE, { x: 416 + A.width / 2, y: CENTRE.y });
  await expect
    .poll(async () => count(await api.storedNodes(project.id, project.pageId)), STORED)
    .toEqual({ blocks: 2, lines: 1 });

  await clickRightPlus(canvas);
  await expect(page.getByRole("textbox", { name: "Текст блока" })).toBeVisible();
  await page.keyboard.type("Новый");
  await page.keyboard.press("Escape");
  await expect
    .poll(async () => count(await api.storedNodes(project.id, project.pageId)), STORED)
    .toEqual({ blocks: 3, lines: 2 });
});

test("Escape after a «+» keeps the new block together with its line", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  await drawBlock(canvas, A);

  await clickRightPlus(canvas);
  await expect(page.getByRole("textbox", { name: "Текст блока" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Текст блока" })).toBeHidden();
  await expect
    .poll(async () => count(await api.storedNodes(project.id, project.pageId)), STORED)
    .toEqual({ blocks: 2, lines: 1 });
  // The line's ends are on blocks that are there.
  const nodes = await api.storedNodes(project.id, project.pageId);
  const ids = new Set(nodes.map((node) => node.id));
  const line = nodes.find((node) => node.type === "line") as StoredNode & {
    startBinding?: { nodeId: string };
    endBinding?: { nodeId: string };
  };
  expect(ids.has(line.startBinding?.nodeId ?? "")).toBe(true);
  expect(ids.has(line.endBinding?.nodeId ?? "")).toBe(true);
});

type Placed = StoredNode & { parent?: string };

// A frame of 320 × 224 at the origin with a block in it: where the new block
// lands decides whether it can stay in the frame (frames clip their content).
async function blockInFrame(
  canvas: CanvasPage,
  frameWidth: number,
  block: { x: number; y: number },
) {
  await canvas.pickTool("f", "Фрейм");
  await canvas.dragWorld({ x: 0, y: 0 }, { x: frameWidth, y: 224 });
  await drawBlock(canvas, block);
  await clickRightPlus(canvas, { ...A, ...block });
  await expect(canvas.page.getByRole("textbox", { name: "Текст блока" })).toBeVisible();
  await canvas.page.keyboard.press("Escape");
}

test("a «+» at a frame's edge puts the new block outside the frame, where it shows", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  // The block ends 32 px from the frame's right edge; the new one goes 64 px
  // further, past the edge.
  await blockInFrame(canvas, 320, { x: 128, y: 64 });
  await expect
    .poll(async () => count(await api.storedNodes(project.id, project.pageId)), STORED)
    .toEqual({ blocks: 2, lines: 1 });
  const nodes = (await api.storedNodes(project.id, project.pageId)) as Placed[];
  const frame = nodes.find((node) => node.type === "frame");
  const [first, added] = nodes.filter((node) => node.type === "rect");
  expect(first?.parent).toBe(frame?.id);
  expect(added?.x).toBe(352);
  expect(added?.parent).toBeUndefined();
});

test("a «+» with room in the frame keeps the new block in it", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  await blockInFrame(canvas, 640, { x: 64, y: 64 });
  await expect
    .poll(async () => count(await api.storedNodes(project.id, project.pageId)), STORED)
    .toEqual({ blocks: 2, lines: 1 });
  const nodes = (await api.storedNodes(project.id, project.pageId)) as Placed[];
  const frame = nodes.find((node) => node.type === "frame");
  expect(nodes.filter((node) => node.type === "rect").map((node) => node.parent)).toEqual([
    frame?.id,
    frame?.id,
  ]);
});
