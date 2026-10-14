// A drag writes back only geometry (audit C1): while one client drags an
// element, another changes something else about it, and the drag must not
// put back what the element was like when the drag began.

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
