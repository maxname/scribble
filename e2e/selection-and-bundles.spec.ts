// The «+» after the view moves, the ⌥/Alt marquee (whatever it touches), and
// bundling a block's links from its selected lines (the panel) or from the
// mini bar over them — never from the block itself.

import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

// Server copies are written a moment after the edit.
const STORED = { timeout: 15_000 };

// Blocks of 160 × 96 (world px, on the grid): A at the origin, B to its
// right, C below it.
const SIZE = { width: 160, height: 96 };
const A = { x: 0, y: 0 };
const B = { x: 416, y: 0 };
const C = { x: 0, y: 256 };
const centre = (at: { x: number; y: number }) => ({
  x: at.x + SIZE.width / 2,
  y: at.y + SIZE.height / 2,
});

async function drawBlock(canvas: CanvasPage, at: { x: number; y: number }, name: string) {
  await canvas.pickTool("r", "Прямоугольник");
  await canvas.dragWorld(at, { x: at.x + SIZE.width, y: at.y + SIZE.height });
  await canvas.writeLabel(name);
}

// The «+» are white discs with a violet cross: their middle is violet.
const violet = ([r, g, b]: [number, number, number]) => b - g > 40 && r - g > 20;

test("the «+» go once the view scrolls the block from under the pointer", async ({
  page,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  // Low enough on the canvas that it is still on it, above the pointer,
  // after the view scrolls 160 px.
  const low = { x: 320, y: 256 };
  await drawBlock(canvas, low, "A");
  await canvas.pickTool("v", "Выделение");
  await page.keyboard.press("Escape"); // nothing selected
  const over = await canvas.world(centre(low));
  await page.mouse.move(over.x, over.y);
  const plus = await canvas.world({ x: low.x + SIZE.width + 15, y: centre(low).y });
  await expect.poll(async () => violet(await canvas.pixel(plus))).toBe(true);

  // The wheel moves the view 160 px up: the block (and where its «+» would
  // be) goes with it, the pointer stays below it, over empty canvas.
  await page.mouse.wheel(0, 160);
  const moved = { x: plus.x, y: plus.y - 160 };
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  await expect.poll(async () => violet(await canvas.pixel(moved))).toBe(false);
});

test("a marquee takes what lies in it; with ⌥/Alt, whatever it touches", async ({
  page,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  await canvas.showSidebar();
  await drawBlock(canvas, A, "A");
  await drawBlock(canvas, B, "B");
  await canvas.pickTool("v", "Выделение");
  await page.keyboard.press("Escape");

  // From above A's middle down to below it, ending in the gap before B: it
  // covers half of A and nothing of B.
  const from = { x: centre(A).x, y: -48 };
  const to = { x: 288, y: SIZE.height + 48 };
  await canvas.dragWorld(from, to);
  await expect(canvas.layer("A")).toHaveAttribute("aria-pressed", "false");

  await page.keyboard.down("Alt");
  await canvas.dragWorld(from, to);
  await page.keyboard.up("Alt");
  await expect(canvas.layer("A")).toHaveAttribute("aria-pressed", "true");
  await expect(canvas.layer("B")).toHaveAttribute("aria-pressed", "false");
});

// The view of the bundle gathering at the block named so, and how many lines
// are in it (each line names its bundle's block).
type Bundled = StoredNode & { bundle?: { mode: string } };
const bundleOf = (nodes: StoredNode[], name: string) =>
  (nodes as Bundled[]).find((node) => node.text === name)?.bundle?.mode ?? null;
const linksOf = (nodes: StoredNode[], name: string) => {
  const block = nodes.find((node) => node.text === name);
  return nodes.filter((node) => block && node.bundle === block.id).length;
};

// A with a line to B and one to C.
async function blockWithLinks(canvas: CanvasPage) {
  await drawBlock(canvas, A, "A");
  await drawBlock(canvas, B, "B");
  await drawBlock(canvas, C, "C");
  await canvas.tool("Линия").click();
  await canvas.dragWorld(centre(A), centre(B));
  await canvas.tool("Линия").click();
  await canvas.dragWorld(centre(A), centre(C));
  await canvas.pickTool("v", "Выделение");
  await canvas.page.keyboard.press("Escape");
}

test("selected lines sharing a block bundle that block's links", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  await blockWithLinks(canvas);

  // The two lines: A → B (its middle at 288, 48), A → C (at 80, 176).
  const first = await canvas.world({ x: 288, y: centre(A).y });
  const second = await canvas.world({ x: centre(A).x, y: 176 });
  await page.mouse.click(first.x, first.y);
  await page.keyboard.down("Shift");
  await page.mouse.click(second.x, second.y);
  await page.keyboard.up("Shift");

  await expect(canvas.panel.getByText("2 · из A")).toBeVisible();
  await canvas.panel.getByRole("button", { name: /Собрать в пучок/ }).click();
  await expect
    .poll(async () => bundleOf(await api.storedNodes(project.id, project.pageId), "A"), STORED)
    .toBe("bus");
  expect(linksOf(await api.storedNodes(project.id, project.pageId), "A")).toBe(2);
});

test("the mini bar over several lines gathers them as a metro, collecting new ones", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  await blockWithLinks(canvas);
  await canvas.showSidebar();
  // Unlabelled lines are named by their ends, in their level's folder.
  await canvas.unfoldLines();
  const lines = canvas.layers.locator('li[data-kind="line"]').getByRole("button");
  await lines.first().click();
  await lines.nth(1).click({ modifiers: ["Shift"] });
  const bar = page.getByRole("toolbar", { name: "Действия со связями" });
  await expect(bar.getByText("2 связи")).toBeVisible();
  await bar.getByRole("button", { name: /Собрать в пучок/ }).click();
  await page.getByRole("switch", { name: /Собирать автоматически/ }).click();
  await page.getByRole("button", { name: /^Метро/ }).click();
  const stored = () => api.storedNodes(project.id, project.pageId);
  await expect.poll(async () => bundleOf(await stored(), "A"), STORED).toBe("metro");
  const settings = (await stored()).find((node) => node.text === "A")?.bundle;
  expect(settings).toMatchObject({ autoCollect: true });
});

// Bundles are made only from links the user selects (the user's decision):
// a block's menu and B on a block gather nothing.
test("a block's menu and B do not bundle its links", async ({ page, api, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  await blockWithLinks(canvas);

  const block = await canvas.world({ x: centre(A).x, y: centre(A).y - 24 });
  await page.mouse.click(block.x, block.y);
  await page.keyboard.press("b");
  await page.mouse.click(block.x, block.y, { button: "right" });
  await expect(page.getByRole("menuitem", { name: /^Дублировать/ }).first()).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /в пучок/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await canvas.waitReady();
  expect(bundleOf(await api.storedNodes(project.id, project.pageId), "A")).toBeNull();
  expect(linksOf(await api.storedNodes(project.id, project.pageId), "A")).toBe(0);
});
