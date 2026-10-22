// PNG export's scale: the canvas toolbar's «Экспорт» opens the export
// dialog (the design's 1.9: its frames in reading order, «Масштаб» 1× / 2× /
// 3×, «Скачать ZIP»); ⇧⌘E saves the page or the selection at once at the
// scale picked there; the project's PNG archive, the pictures checked by
// their own size; the archive
// of several pages (a picture per frame, a folder per page), saved both ways
// — straight into the file picked in «Save as» (Chromium) or built in memory
// and downloaded (no picker: Firefox, Safari) —, stopping it, and the size
// past which it is not built in memory.

import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Download, Locator, Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { openPage } from "./support/canvas.ts";
import { CollabNetwork } from "./support/collab.ts";
import { expect, test } from "./support/fixtures.ts";
import {
  BLOCK_SIZE,
  blocks,
  blocksExtent,
  type FilePage,
  framesPage,
} from "./support/project-file.ts";

// A PNG's size from its header (IHDR: width, height at bytes 16 and 20).
function pngSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

async function downloaded(page: Page, action: () => Promise<void>): Promise<Download> {
  const [download] = await Promise.all([page.waitForEvent("download"), action()]);
  return download;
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

// How the PNG archive is saved: «file» — Chromium's «Save as» answered here
// with a file in the origin's private file system, made (empty) when it is
// picked, as the picker does (one already there is picked to be replaced);
// the archive is written into it as it is made; «download» — no picker (as
// in Firefox and Safari): built in memory and downloaded. `holdSave`: the
// file is not put in place (its writable's close) until the test calls
// `window.saveFile()` — the archive waits there, being saved. Call it before
// the page opens.
type Saving = "file" | "download";

interface SaveHold {
  saveFile?: () => void;
}

async function saving(page: Page, via: Saving, { holdSave = false } = {}) {
  await page.addInitScript(
    ({ toFile, hold }) => {
      const host = window as { showSaveFilePicker?: unknown } & SaveHold;
      if (!toFile) {
        delete host.showSaveFilePicker;
        return;
      }
      host.showSaveFilePicker = async ({ suggestedName }: { suggestedName: string }) => {
        const root = await navigator.storage.getDirectory();
        const file = await root.getFileHandle(suggestedName, { create: true });
        if (!hold) return file;
        const createWritable = file.createWritable.bind(file);
        return Object.assign(file, {
          createWritable: async () => {
            const writable = await createWritable();
            const close = writable.close.bind(writable);
            return Object.assign(writable, {
              close: async () => {
                await new Promise<void>((resolve) => {
                  host.saveFile = resolve;
                });
                return close();
              },
            });
          },
        });
      };
    },
    { toFile: via === "file", hold: holdSave },
  );
}

// The files in the origin's private file system (the saved archives, a swap
// file being written), with their bytes.
async function savedFiles(page: Page): Promise<Record<string, Uint8Array>> {
  const files = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const names = (root as unknown as { keys(): AsyncIterable<string> }).keys();
    const found: [string, string][] = [];
    for await (const name of names) {
      const file = await (await root.getFileHandle(name)).getFile();
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let at = 0; at < bytes.length; at += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
      }
      found.push([name, btoa(binary)]);
    }
    return found;
  });
  return Object.fromEntries(
    files.map(([name, base64]) => [name, new Uint8Array(Buffer.from(base64, "base64"))]),
  );
}

// The PNG archive's button.
const DOWNLOAD_ZIP = { name: "Скачать ZIP", exact: true } as const;

// Exports the PNG archive and returns its name and files, in its order.
async function exportArchive(
  page: Page,
  dialog: Locator,
  via: Saving,
): Promise<{ name: string; files: [string, Uint8Array][] }> {
  const start = () => dialog.getByRole("button", DOWNLOAD_ZIP).click();
  if (via === "download") {
    const archive = await downloaded(page, start);
    const bytes = new Uint8Array(await readFile(await archive.path()));
    return { name: archive.suggestedFilename(), files: Object.entries(unzipSync(bytes)) };
  }
  await start();
  // Done: the dialog closes once the file is in place (a dozen pictures
  // take some 30 s on CI's software renderer).
  await expect(dialog).toBeHidden({ timeout: 60_000 });
  const saved = Object.entries(await savedFiles(page));
  expect(saved, "one file, no swap file left").toHaveLength(1);
  const [name, bytes] = saved[0] as [string, Uint8Array];
  return { name, files: Object.entries(unzipSync(bytes)) };
}

// The canvas toolbar's «Экспорт»: the export dialog straight away.
async function openCanvasExport(page: Page) {
  await page
    .getByRole("toolbar", { name: "Панель холста" })
    .getByRole("button", { name: "Экспорт", exact: true })
    .click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Экспорт «" });
  await expect(dialog).toBeVisible();
  return dialog;
}

// A borderless block of BLOCK_SIZE: its picture is exactly its box.
const ONE_BLOCK: FilePage = { name: "Блок", nodes: blocks(1, 0, 0) };

test("«Экспорт» opens the export dialog; its PNGs' scale is what ⇧⌘E saves at", async ({
  page,
  createProject,
}) => {
  await saving(page, "file");
  const project = await createProject({ pages: [ONE_BLOCK] });
  await openPage(page, project.id, project.pageId);

  // No menu: the dialog, on the project file (the design's pop-export).
  let dialog = await openCanvasExport(page);
  await expect(dialog.getByText("Файл проекта можно импортировать")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Экспортировать", exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: /Изображения PNG/ }).click();
  // The pictures (1.9): their own subtitle, no pages switch, «Масштаб», «Скачать ZIP».
  await expect(dialog.getByText("Каждый фрейм — отдельная картинка")).toBeVisible();
  await expect(dialog.getByText("Страницы", { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("checkbox", { name: "Вся страница" })).toBeChecked();
  await dialog.getByRole("button", { name: "3×", exact: true }).click();
  await expect(dialog.getByText("1 PNG · 3×")).toBeVisible();
  const { files } = await exportArchive(page, dialog, "file");
  expect(pngSize((files[0] as [string, Uint8Array])[1])).toEqual({
    width: 3 * BLOCK_SIZE.width,
    height: 3 * BLOCK_SIZE.height,
  });

  // Remembered: ⇧⌘E saves the page at 3× without asking…
  const quick = await downloaded(page, () => page.keyboard.press("ControlOrMeta+Shift+E"));
  expect(quick.suggestedFilename()).toMatch(/\.png$/);
  expect(pngSize(await readFile(await quick.path()))).toEqual({
    width: 3 * BLOCK_SIZE.width,
    height: 3 * BLOCK_SIZE.height,
  });
  // …and the dialog opens on it again; at 1× the picture is a third.
  dialog = await openCanvasExport(page);
  await dialog.getByRole("button", { name: /Изображения PNG/ }).click();
  await expect(dialog.getByRole("button", { name: "3×", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await dialog.getByRole("button", { name: "1×", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const small = await downloaded(page, () => page.keyboard.press("ControlOrMeta+Shift+E"));
  expect(pngSize(await readFile(await small.path()))).toEqual(BLOCK_SIZE);
});

test("the dialog lists the frames in reading order, the open page's first", async ({
  page,
  createProject,
}) => {
  // Drawn in another order than they are read: «Б» first, then «А» on its left,
  // «В» below them.
  const frame = (text: string, x: number, y: number) => ({
    id: randomUUID(),
    type: "frame",
    x,
    y,
    width: 320,
    height: 240,
    text,
  });
  const project = await createProject({
    pages: [
      { name: "Листы", nodes: [frame("Б", 400, 0), frame("В", 0, 400), frame("А", 0, 0)] },
      { name: "Другая", nodes: [frame("Г", 0, 0)] },
    ],
  });
  await openPage(page, project.id, project.pageId);
  const dialog = await openCanvasExport(page);
  await dialog.getByRole("button", { name: /Изображения PNG/ }).click();
  await expect(dialog.getByRole("checkbox")).toHaveCount(5);
  const rows = dialog.locator("label").filter({ has: page.getByRole("checkbox") });
  await expect(rows).toHaveText([/^А/, /^Б/, /^В/, /^Г/, /^Стикеры/]);
  await expect(dialog.getByText("Фреймы на «Листы»")).toBeVisible();
  // Unticked: one picture fewer.
  await dialog.getByRole("checkbox", { name: /^Б/ }).click();
  await expect(dialog.getByText("3 PNG · 2×")).toBeVisible();
});

for (const via of ["file", "download"] as const) {
  test(`the PNG archive has a picture per frame, in a folder per page (${via})`, async ({
    page,
    createProject,
  }) => {
    await saving(page, via);
    const project = await createProject({
      pages: [
        framesPage("Схема", ["Контекст", "Контейнеры"], 8),
        framesPage("Потоки", ["Заказ"], 4),
        { name: "Черновик", nodes: blocks(2, 0, 0) },
      ],
    });
    await openPage(page, project.id, project.pageId);
    const dialog = await openPngExport(page);
    await expect(dialog.getByText("4 PNG · 2×")).toBeVisible();
    const { name, files } = await exportArchive(page, dialog, via);
    expect(name).toMatch(/-png\.zip$/);
    await expect(dialog).toBeHidden();
    // Into the picked file: saved; downloaded: handed to the browser.
    await expect(
      page.getByText(via === "file" ? `Сохранено: ${name}` : `Готово: ${name}`),
    ).toBeVisible();
    // A frame's picture is its content (the blocks), cropped; a page without
    // frames is drawn whole.
    expect(files.map(([file, bytes]) => [file, pngSize(bytes)])).toEqual([
      ["Схема/Контекст.png", atTwice(8)],
      ["Схема/Контейнеры.png", atTwice(8)],
      ["Потоки/Заказ.png", atTwice(4)],
      ["Черновик/Черновик.png", atTwice(2)],
    ]);
  });

  test(`the PNG archive stops on «Остановить»: nothing is saved, the dialog is as before (${via})`, async ({
    page,
    createProject,
  }) => {
    // Twelve pictures are drawn twice over.
    test.slow();
    await saving(page, via);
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
    await expect(dialog.getByText("12 PNG · 2×")).toBeVisible();
    const downloads: Download[] = [];
    page.on("download", (download) => downloads.push(download));
    const idle = network.connections;

    await dialog.getByRole("button", DOWNLOAD_ZIP).click();
    // The first page is being drawn; the next ones wait for their documents
    // (held), so the archive cannot finish before it is stopped.
    await dialog.getByText(/^Страница 1 из 4/).waitFor();
    network.hold();
    const progress = dialog.getByRole("progressbar", { name: "Готовность архива" });
    await expect(progress).toBeVisible();
    await expect(dialog.getByText(/^Страница [1-3] из 4 · фрейм [1-3] из 3$/)).toBeVisible();
    if (via === "file") {
      // Being written: the pictures so far are in the browser's swap file.
      await expect
        .poll(async () => Object.keys(await savedFiles(page)).sort())
        .toEqual([
          expect.stringMatching(/-png\.zip$/),
          expect.stringMatching(/-png\.zip\.crswap$/),
        ]);
    }
    const stop = dialog.getByRole("button", { name: "Остановить" });
    await stop.click();

    // «Отменяется…» while the picture in flight is finished and what was
    // written dropped; then the dialog as before the export.
    await expect(stop).toBeHidden();
    await expect(progress).toBeHidden();
    await expect(dialog.getByRole("button", { name: "Отмена" })).toBeVisible();
    await expect(dialog.getByRole("button", DOWNLOAD_ZIP)).toBeEnabled();
    await expect(dialog.getByText("12 PNG · 2×")).toBeVisible();
    // Nothing saved: the swap file dropped. The empty file the picker made
    // stays — a picked file is never removed (it may have been there).
    await expect
      .poll(async () =>
        Object.entries(await savedFiles(page)).map(([name, bytes]) => [name, bytes.length]),
      )
      .toEqual(via === "file" ? [[expect.stringMatching(/-png\.zip$/), 0]] : []);

    // The page that was opening stopped with it (its document's connection
    // closed while the network still holds), the one drawn is closed: no
    // hidden editor, no document left open, nothing downloaded.
    await expect.poll(() => network.connections).toBe(idle);
    await expect(page.locator("[data-png-archive]")).toHaveCount(0);
    network.online();
    expect(downloads).toHaveLength(0);

    // It runs again, to the end.
    const { files } = await exportArchive(page, dialog, via);
    expect(files).toHaveLength(12);
    expect(downloads).toHaveLength(via === "download" ? 1 : 0);
  });
}

test("too late to stop once the archive's file is being saved: the file picked to be replaced has the archive, and it says so", async ({
  page,
  createProject,
}) => {
  await saving(page, "file", { holdSave: true });
  const project = await createProject({
    pages: [framesPage("Схема", ["Контекст", "Контейнеры"], 4)],
  });
  await openPage(page, project.id, project.pageId);
  const dialog = await openPngExport(page);
  await expect(dialog.getByText("2 PNG · 2×")).toBeVisible();
  // A file of that name is there already: picked, it is to be replaced.
  // (The footer names the file in its tooltip.)
  const name = (await dialog.getByTitle(/-png\.zip$/).getAttribute("title")) ?? "";
  await page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    const writable = await (await root.getFileHandle(name, { create: true })).createWritable();
    await writable.write("an older archive");
    await writable.close();
  }, name);

  await dialog.getByRole("button", DOWNLOAD_ZIP).click();
  // Every picture is in, the file is being put in place (held here).
  await page.waitForFunction(() => typeof (window as SaveHold).saveFile === "function");
  await expect(dialog.getByText("Сохраняю файл…")).toBeVisible();
  await expect(dialog.getByRole("progressbar", { name: "Готовность архива" })).toHaveJSProperty(
    "value",
    1,
  );
  const stop = dialog.getByRole("button", { name: "Остановить" });
  await expect(stop).toBeDisabled();
  await expect(stop).toHaveAccessibleDescription(
    "Архив собран и сохраняется в файл — остановить уже нельзя.",
  );
  // Closed meanwhile, which stops an export — too late for this one.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.evaluate(() => (window as SaveHold).saveFile?.());

  await expect(page.getByText(`Сохранено: ${name}`)).toBeVisible();
  const saved = await savedFiles(page);
  expect(Object.keys(saved), "the file, no swap file left").toEqual([name]);
  const files = unzipSync(saved[name] as Uint8Array);
  expect(Object.entries(files).map(([file, bytes]) => [file, pngSize(bytes)])).toEqual([
    ["Контекст.png", atTwice(4)],
    ["Контейнеры.png", atTwice(4)],
  ]);
});

// `count` empty frames of `size` world px in a row (their pictures' sizes
// come from the page's thumbnail).
function bigFrames(name: string, count: number, size: number): FilePage {
  return {
    name,
    nodes: Array.from({ length: count }, (_, index) => ({
      id: randomUUID(),
      type: "frame",
      x: index * (size + 64),
      y: 0,
      width: size,
      height: size,
      text: `Лист ${index + 1}`,
    })),
  };
}

test("an archive too big for memory is refused before anything is drawn, unless it goes to a file", async ({
  page,
  createProject,
}) => {
  await saving(page, "download");
  // Sixty frames of 8192 × 8192 px at 2×: about 576 MB.
  const project = await createProject({
    pages: [bigFrames("Большие", 50, 4096), bigFrames("Ещё", 10, 4096)],
  });
  await openPage(page, project.id, project.pageId);
  let dialog = await openPngExport(page);
  const start = dialog.getByRole("button", DOWNLOAD_ZIP);
  const refusal = dialog.getByRole("alert");
  await expect(dialog.getByText("60 PNG · 2× · ≈ 576 МБ")).toBeVisible();
  // Each frame's row: its format and its size on the canvas.
  await expect(dialog.getByText("Свой размер").first()).toBeVisible();
  await expect(dialog.getByText("4096 × 4096").first()).toBeVisible();
  await expect(refusal).toHaveText(
    "Архив получится около 576 МБ — больше, чем можно собрать в памяти браузера (до 512 МБ). " +
      "Выберите меньше фреймов или масштаб 1×.",
  );
  await expect(start).toBeDisabled();

  // At 1× it is a quarter of that.
  await dialog.getByRole("button", { name: "1×", exact: true }).click();
  await expect(refusal).toBeHidden();
  await expect(start).toBeEnabled();
  // At 2× again, fewer frames.
  await dialog.getByRole("button", { name: "2×", exact: true }).click();
  await expect(refusal).toBeVisible();
  await expect(start).toBeDisabled();
  const others = dialog.locator("div").filter({ hasText: /^Фреймы на «Ещё»/ });
  await others.getByRole("button", { name: "Снять все" }).click();
  await expect(dialog.getByText("50 PNG · 2×")).toBeVisible();
  await expect(refusal).toBeHidden();
  await expect(start).toBeEnabled();

  // Where the archive goes straight into a file (Chromium), only ZIP's own
  // 4 GB bound applies.
  await page.keyboard.press("Escape");
  await saving(page, "file");
  await page.reload();
  await page.getByRole("button", { name: "Действия с проектом" }).waitFor();
  dialog = await openPngExport(page);
  await expect(dialog.getByText("60 PNG · 2×")).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(dialog.getByRole("button", DOWNLOAD_ZIP)).toBeEnabled();
});

test("«Остановить» cancels a project file export on its way", async ({ page, createProject }) => {
  const project = await createProject();
  await openPage(page, project.id, project.pageId);
  // The file request is held, as a big export would be; its summary is not.
  const isExport = (url: URL) => url.pathname.endsWith(`/projects/${project.id}/export`);
  let held = false;
  await page.route(isExport, async () => {
    held = true;
    await new Promise(() => {});
  });
  const cancelled = page.waitForEvent("requestfailed", (request) =>
    isExport(new URL(request.url())),
  );
  let downloaded = false;
  page.on("download", () => {
    downloaded = true;
  });

  await page.getByRole("button", { name: "Действия с проектом" }).click();
  await page.getByRole("menuitem", { name: "Экспортировать проект…" }).click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Экспорт «" });
  await dialog.getByRole("button", { name: "Экспортировать", exact: true }).click();
  await expect.poll(() => held).toBe(true);
  await dialog.getByRole("button", { name: "Остановить" }).click();

  await cancelled;
  await expect(dialog.getByRole("button", { name: "Экспортировать", exact: true })).toBeEnabled();
  expect(downloaded).toBe(false);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

// A selected frame's mini bar: «PNG» saves its content as ⇧⌘E does, named
// after it; the right-click menu's «Сохранить в PNG» too; no frame bar over
// a block or several units.
test("a selected frame's «PNG» and the menu's «Сохранить в PNG» save its content", async ({
  page,
  createProject,
}) => {
  const project = await createProject({
    pages: [framesPage("Схема", ["Контекст", "Потоки"], 4)],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  const frameBar = page.getByRole("toolbar", { name: "Действия с фреймом" });
  await expect(frameBar).toHaveCount(0);

  // Picked by its name: the bar sits over the name, clear of it.
  const name = await canvas.world({ x: 12, y: -10 });
  await page.mouse.click(name.x, name.y);
  const png = frameBar.getByRole("button", { name: "PNG", exact: true });
  await expect(png).toBeVisible();
  const bar = await frameBar.boundingBox();
  expect((bar?.y ?? 0) + (bar?.height ?? 0)).toBeLessThan(name.y - 6);
  await png.hover();
  await expect(page.getByText("Сохранить фрейм в PNG · ⇧⌘E · 2×")).toBeVisible();
  const saved = await downloaded(page, () => png.click());
  expect(saved.suggestedFilename()).toBe("Контекст.png");
  expect(pngSize(await readFile(await saved.path()))).toEqual(atTwice(4));

  // The right-click menu on the frame (it stays the selection).
  await page.mouse.click(name.x, name.y, { button: "right" });
  const item = page.getByRole("menuitem", { name: /Сохранить в PNG/ });
  const fromMenu = await downloaded(page, () => item.click());
  expect(fromMenu.suggestedFilename()).toBe("Контекст.png");
  expect(pngSize(await readFile(await fromMenu.path()))).toEqual(atTwice(4));

  // A block: its own bar, no frame bar.
  const block = await canvas.world({ x: 104, y: 104 });
  await page.mouse.click(block.x, block.y);
  await expect(page.getByRole("toolbar", { name: "Действия с блоком" })).toBeVisible();
  await expect(frameBar).toHaveCount(0);
  // Several units: the selection's bar.
  await page.keyboard.press("ControlOrMeta+a");
  await expect(page.getByRole("toolbar", { name: "Действия с выделением" })).toBeVisible();
  await expect(frameBar).toHaveCount(0);
});
