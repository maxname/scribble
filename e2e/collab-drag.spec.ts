// A drag writes back only what it moves (audits C1, R2-C1): while one client
// drags an element, another changes something else about it — a setting, its
// size —, and the drag must not put back what the element was like when the
// drag began.

import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

// The move in screen px at 100%: whole grid steps (16), so the frame lands
// exactly that far.
const PART = { x: 48, y: 32 };
const MOVE = { x: 128, y: 80 };

const frameOf = (nodes: StoredNode[]) => nodes.find((node) => node.type === "frame");

const clipSwitch = (canvas: CanvasPage) =>
  canvas.panel.getByRole("switch", { name: /^Обрезать содержимое/ });

test("a drag in progress keeps another client's change to the frame it moves", async ({
  page,
  asUser,
  api,
  createProject,
}) => {
  const project = await createProject({ members: { editor: "editor" } });
  const mine = await openPage(page, project.id, project.pageId);
  const theirs = await openPage(await asUser("editor"), project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();

  await mine.drawFrame({ x: 0.3, y: 0.3 }, { x: 0.5, y: 0.55 });
  await expect(theirs.layer("Фрейм 1")).toHaveCount(1);
  let before: StoredNode | undefined;
  await expect
    .poll(async () => (before = frameOf(await api.storedNodes(project.id, project.pageId))), {
      timeout: 20_000,
    })
    .toBeTruthy();

  // They turn clipping off first, so the frame has an explicit value when my
  // drag starts (a new frame has none: clipping is on by default).
  await theirs.layer("Фрейм 1").click();
  await expect(clipSwitch(theirs)).toBeChecked();
  await clipSwitch(theirs).click();
  await expect(clipSwitch(mine)).not.toBeChecked();

  // I press inside the (empty) frame and move part of the way…
  const start = await mine.at({ x: 0.4, y: 0.42 });
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + PART.x, start.y + PART.y, { steps: 4 });

  // …they turn clipping back on meanwhile, and my canvas hears of it mid-drag…
  await clipSwitch(theirs).click();
  await expect(clipSwitch(theirs)).toBeChecked();
  await expect(clipSwitch(mine)).toBeChecked();

  // …then I move on and drop. Before the fix every move wrote back the frame
  // as it was when the drag began, clipping off.
  await page.mouse.move(start.x + MOVE.x, start.y + MOVE.y, { steps: 8 });
  await page.mouse.up();

  // Their change stays, on both clients and on the server, and so does my move.
  await expect(clipSwitch(mine)).toBeChecked();
  await expect(clipSwitch(theirs)).toBeChecked();
  await expect
    .poll(
      async () => {
        const frame = frameOf(await api.storedNodes(project.id, project.pageId));
        return {
          clip: frame?.clip,
          dx: (frame?.x ?? 0) - (before?.x ?? 0),
          dy: (frame?.y ?? 0) - (before?.y ?? 0),
        };
      },
      { timeout: 20_000 },
    )
    .toEqual({ clip: true, dx: MOVE.x, dy: MOVE.y });

  // Their canvas has the frame where I dropped it: a click past its old
  // bottom-right corner, inside the moved frame, picks it.
  const corner = await theirs.at({ x: 0.5, y: 0.55 });
  await theirs.click({ x: 0.05, y: 0.05 });
  await expect(theirs.layer("Фрейм 1")).toHaveAttribute("aria-pressed", "false");
  await theirs.page.mouse.click(corner.x + MOVE.x / 2, corner.y + MOVE.y / 2);
  await expect(theirs.layer("Фрейм 1")).toHaveAttribute("aria-pressed", "true");
  await expect(clipSwitch(theirs)).toBeChecked();
});

// A block of 160 × 96 at (160, 160) (world px, on the grid; the view is the
// editor's default), the first part of my move, their resize by its
// bottom-right handle, and my whole move.
const BLOCK = { x: 160, y: 160, width: 160, height: 96 };
const GROW = { x: 96, y: 64 };

// The canvas tone (canvasBackground, light): nothing drawn there.
const blank = ([r, g, b]: [number, number, number]) =>
  Math.abs(r - 0xf3) + Math.abs(g - 0xee) + Math.abs(b - 0xeb) < 24;

const xy = (point: { x: number; y: number }): [number, number] => [point.x, point.y];

test("a drag in progress keeps the size another client gives the block it moves", async ({
  page,
  asUser,
  api,
  createProject,
}) => {
  const project = await createProject({ members: { editor: "editor" } });
  const mine = await openPage(page, project.id, project.pageId);
  const theirs = await openPage(await asUser("editor"), project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();

  await mine.pickTool("r", "Прямоугольник");
  await mine.dragWorld(
    { x: BLOCK.x, y: BLOCK.y },
    { x: BLOCK.x + BLOCK.width, y: BLOCK.y + BLOCK.height },
  );
  await mine.writeLabel("Сервис");
  await expect(theirs.layer("Сервис")).toHaveCount(1);
  const block = (nodes: StoredNode[]) => nodes.find((node) => node.text === "Сервис");
  await expect
    .poll(async () => block(await api.storedNodes(project.id, project.pageId)), {
      timeout: 20_000,
    })
    .toMatchObject(BLOCK);

  // I press inside the block and move it part of the way…
  const start = await mine.world({ x: BLOCK.x + 40, y: BLOCK.y + 24 });
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + PART.x, start.y + PART.y, { steps: 4 });
  const part = { x: BLOCK.x + PART.x, y: BLOCK.y + PART.y };
  await expect
    .poll(async () => block(await api.storedNodes(project.id, project.pageId)), {
      timeout: 20_000,
    })
    .toMatchObject(part);

  // …they pick it where it is now and pull its bottom-right handle…
  await theirs.page.mouse.click(...xy(await theirs.world({ x: part.x + 40, y: part.y + 24 })));
  await expect(theirs.layer("Сервис")).toHaveAttribute("aria-pressed", "true");
  const corner = { x: part.x + BLOCK.width, y: part.y + BLOCK.height };
  const grown = { x: corner.x + GROW.x, y: corner.y + GROW.y };
  await theirs.dragWorld(corner, grown);
  const size = { width: BLOCK.width + GROW.x, height: BLOCK.height + GROW.y };
  await expect
    .poll(async () => block(await api.storedNodes(project.id, project.pageId)), {
      timeout: 20_000,
    })
    .toMatchObject({ ...part, ...size });
  // …and my canvas hears of it mid-drag: the block's new right edge is drawn.
  const edge = await mine.world({ x: grown.x, y: grown.y - 40 });
  await expect.poll(async () => blank(await mine.pixel(edge))).toBe(false);

  // Then I move on and drop. Before the fix every move wrote back the size
  // the block had when the drag began.
  await page.mouse.move(start.x + MOVE.x, start.y + MOVE.y, { steps: 8 });
  await page.mouse.up();

  // Their size and my move, on the server and on both canvases.
  const end = { x: BLOCK.x + MOVE.x, y: BLOCK.y + MOVE.y };
  await expect
    .poll(async () => block(await api.storedNodes(project.id, project.pageId)), {
      timeout: 20_000,
    })
    .toMatchObject({ ...end, ...size });
  for (const canvas of [mine, theirs]) {
    // The right edge where their size puts it, none where the old one did
    // (above the label, between the background's dots).
    const right = await canvas.world({ x: end.x + size.width, y: end.y + 24 });
    const old = await canvas.world({ x: end.x + BLOCK.width, y: end.y + 24 });
    await expect.poll(async () => blank(await canvas.pixel(right))).toBe(false);
    await expect.poll(async () => blank(await canvas.pixel(old))).toBe(true);
  }
});
