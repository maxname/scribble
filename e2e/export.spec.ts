// PNG export's scale: the canvas' «PNG» popover (1× / 2× / 3×, the size it
// comes out at, «Сохранить»; ⇧⌘E saves at the remembered scale) and the
// project's PNG archive, the pictures checked by their own size.

import { readFile } from "node:fs/promises";
import type { Download, Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

// A PNG's size from its header (IHDR: width, height at bytes 16 and 20).
function pngSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

async function downloaded(page: Page, action: () => Promise<void>): Promise<Download> {
  const [download] = await Promise.all([page.waitForEvent("download"), action()]);
  return download;
}

// «3200 × 1800 px» as numbers.
function shownSize(text: string): { width: number; height: number } {
  const match = /(\d+) × (\d+) px/.exec(text);
  if (!match) throw new Error(`no size in «${text}»`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

// Opens «PNG», picks the scale and returns the size it says.
async function pickScale(page: Page, scale: string) {
  const popover = page.getByRole("dialog").filter({ hasText: "Сохранить в PNG" });
  if (!(await popover.isVisible())) {
    await page.getByRole("button", { name: "Сохранить в PNG" }).click();
  }
  await popover.getByRole("button", { name: scale, exact: true }).click();
  await expect(popover.getByRole("button", { name: scale, exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(popover.getByTestId("png-size")).toHaveText(/\d+ × \d+ px/);
  return { popover, size: shownSize(await popover.getByTestId("png-size").innerText()) };
}

test("the canvas PNG comes out at the picked scale, the size it says", async ({
  page,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.drawRect();
  await page.keyboard.press("Escape");

  const three = await pickScale(page, "3×");
  const one = await pickScale(page, "1×");
  // Thirds, give or take the pixel each edge is rounded out to.
  expect(Math.abs(three.size.width - 3 * one.size.width)).toBeLessThanOrEqual(3);

  const picked = await pickScale(page, "3×");
  const saved = await downloaded(page, () =>
    picked.popover.getByRole("button", { name: /^Сохранить/ }).click(),
  );
  expect(saved.suggestedFilename()).toMatch(/\.png$/);
  expect(pngSize(await readFile(await saved.path()))).toEqual(picked.size);

  // Remembered: ⇧⌘E saves at 3× without asking; the popover opens on 3×.
  await expect(picked.popover).toBeHidden();
  const quick = await downloaded(page, () => page.keyboard.press("ControlOrMeta+Shift+E"));
  expect(pngSize(await readFile(await quick.path()))).toEqual(picked.size);
  await page.getByRole("button", { name: "Сохранить в PNG" }).click();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "3×", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("the project's PNG archive is drawn at the picked scale", async ({ page, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.drawRect();
  await page.keyboard.press("Escape");
  const { popover, size } = await pickScale(page, "3×");
  await page.keyboard.press("Escape");
  await expect(popover).toBeHidden();

  await page.getByRole("button", { name: "Действия с проектом" }).click();
  await page.getByRole("menuitem", { name: "Экспортировать проект…" }).click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Экспорт «" });
  await dialog.getByRole("button", { name: /Изображения PNG/ }).click();
  // The scale is the one picked on the canvas (one setting in this browser).
  await expect(dialog.getByRole("button", { name: "3×", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(dialog.getByText("· 1 PNG · 3×")).toBeVisible();
  const archive = await downloaded(page, () =>
    dialog.getByRole("button", { name: "Экспортировать" }).click(),
  );
  const files = unzipSync(new Uint8Array(await readFile(await archive.path())));
  const pictures = Object.entries(files).filter(([name]) => name.endsWith(".png"));
  expect(pictures).toHaveLength(1);
  expect(pngSize((pictures[0] as [string, Uint8Array])[1])).toEqual(size);
});
