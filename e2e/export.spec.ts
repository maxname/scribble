// PNG export's scale: the canvas' «PNG» popover (1× / 2× / 3×, the size it
// comes out at, «Сохранить»; ⇧⌘E saves at the remembered scale) and the
// project's PNG archive, the pictures checked by their own size; the archive
// of several pages (a picture per frame, a folder per page) and stopping it.

import { readFile } from "node:fs/promises";
import type { Download, Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { openPage } from "./support/canvas.ts";
import { CollabNetwork } from "./support/collab.ts";
import { expect, test } from "./support/fixtures.ts";
import { blocks, blocksExtent, framesPage } from "./support/project-file.ts";

// A PNG's size from its header (IHDR: width, height at bytes 16 and 20).
function pngSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

async function downloaded(page: Page, action: () => Promise<void>): Promise<Download> {
  const [download] = await Promise.all([page.waitForEvent("download"), action()]);
  return download;
}

// The files in a downloaded ZIP, in its order.
async function zipFiles(archive: Download): Promise<[string, Uint8Array][]> {
  return Object.entries(unzipSync(new Uint8Array(await readFile(await archive.path()))));
}

// The picture of `count` blocks laid out by support/project-file.ts, at 2×.
function atTwice(count: number) {
  const { width, height } = blocksExtent(count);
  return { width: 2 * width, height: 2 * height };
}

// The project's «Экспорт» dialog with «Изображения PNG» picked.
async function openPngExport(page: Page) {
  await page.getByRole("button", { name: "Действия с проектом" }).click();
  await page.getByRole("menuitem", { name: "Экспортировать проект…" }).click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Экспорт «" });
  await dialog.getByRole("button", { name: /Изображения PNG/ }).click();
  return dialog;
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

test("the PNG archive has a picture per frame, in a folder per page", async ({
  page,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      framesPage("Схема", ["Контекст", "Контейнеры"], 8),
      framesPage("Потоки", ["Заказ"], 4),
      { name: "Черновик", nodes: blocks(2, 0, 0) },
    ],
  });
  await openPage(page, project.id, project.pageId);
  const dialog = await openPngExport(page);
  await expect(dialog.getByText("· 4 PNG · 2×")).toBeVisible();
  const archive = await downloaded(page, () =>
    dialog.getByRole("button", { name: "Экспортировать" }).click(),
  );
  expect(archive.suggestedFilename()).toMatch(/-png\.zip$/);
  await expect(dialog).toBeHidden();
  // A frame's picture is its content (the blocks), cropped; a page without
  // frames is drawn whole.
  const files = await zipFiles(archive);
  expect(files.map(([name, bytes]) => [name, pngSize(bytes)])).toEqual([
    ["Схема/Контекст.png", atTwice(8)],
    ["Схема/Контейнеры.png", atTwice(8)],
    ["Потоки/Заказ.png", atTwice(4)],
    ["Черновик/Черновик.png", atTwice(2)],
  ]);
});

test("the PNG archive stops on «Остановить»: nothing is downloaded, the dialog is as before", async ({
  page,
  createProject,
}) => {
  const project = await createProject({
    pages: [1, 2, 3, 4].map((n) =>
      framesPage(
        `Страница ${n}`,
        [1, 2, 3].map((f) => `Фрейм ${n}.${f}`),
        12,
      ),
    ),
  });
  const network = await CollabNetwork.install(page);
  await openPage(page, project.id, project.pageId);
  const dialog = await openPngExport(page);
  await expect(dialog.getByText("· 12 PNG · 2×")).toBeVisible();
  const downloads: Download[] = [];
  page.on("download", (download) => downloads.push(download));
  const idle = network.connections;

  await dialog.getByRole("button", { name: "Экспортировать" }).click();
  // The first page is being drawn; the next ones wait for their documents
  // (held), so the archive cannot finish before it is stopped.
  await dialog.getByText(/^Страница 1 из 4/).waitFor();
  network.hold();
  const progress = dialog.getByRole("progressbar", { name: "Готовность архива" });
  await expect(progress).toBeVisible();
  await expect(dialog.getByText(/^Страница [1-3] из 4 · фрейм [1-3] из 3$/)).toBeVisible();
  const stop = dialog.getByRole("button", { name: "Остановить" });
  await stop.click();

  // At once: the dialog as before the export.
  await expect(stop).toBeHidden();
  await expect(progress).toBeHidden();
  await expect(dialog.getByRole("button", { name: "Отмена" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Экспортировать" })).toBeEnabled();
  await expect(dialog.getByText("· 12 PNG · 2×")).toBeVisible();

  // The page that was opening is closed once it opens: no hidden editor, no
  // document left open, nothing downloaded.
  network.online();
  await expect.poll(() => network.connections, { timeout: 20_000 }).toBe(idle);
  await expect(page.locator("[data-png-archive]")).toHaveCount(0);
  expect(downloads).toHaveLength(0);

  // It runs again, to the end.
  const archive = await downloaded(page, () =>
    dialog.getByRole("button", { name: "Экспортировать" }).click(),
  );
  expect(await zipFiles(archive)).toHaveLength(12);
  expect(downloads).toHaveLength(1);
});
