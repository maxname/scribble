// A frame as a sheet (the design's 1.1, 5.1–5.4): its format resizes it from
// its corner and its stamp keeps to its corner; the print margins' band is
// tinted while its bounds are shown; with nothing selected the panel is the
// page's (its frames select theirs; «Стиль для новых фигур» only with a shape
// tool on); «Привязка к сетке» off lets a block leave the grid; a stamp node
// of an old page becomes its frame's stamp.

import type { Page } from "@playwright/test";
import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

// A sheet 640 × 400 at the origin (frames as new ones are drawn), with a
// block on it — so a press inside it, off its stamp, picks nothing.
const SHEET = {
  id: "sheet",
  type: "frame",
  text: "Схема",
  x: 0,
  y: 0,
  width: 640,
  height: 400,
  strokeColor: "#ddd8d5",
  strokeWidth: 1,
  fillStyle: "solid",
  fillColor: "paper",
  shadow: false,
};
const BLOCK = {
  id: "block",
  type: "rect",
  text: "Блок",
  parent: "sheet",
  x: 32,
  y: 32,
  width: 96,
  height: 64,
};

const stored = async (
  api: { storedNodes(projectId: string, pageId: string): Promise<StoredNode[]> },
  project: { id: string; pageId: string },
  id: string,
) => (await api.storedNodes(project.id, project.pageId)).find((node) => node.id === id);

// A press at a world point (the page's view is the editor's default).
async function press(canvas: CanvasPage, at: { x: number; y: number }) {
  const point = await canvas.world(at);
  await canvas.page.mouse.click(point.x, point.y);
}

const heading = (canvas: CanvasPage, name: string) =>
  canvas.panel.getByRole("heading", { name, exact: true, level: 2 });

async function pickFormat(page: Page, canvas: CanvasPage, name: RegExp) {
  await canvas.panel.getByRole("combobox", { name: "Формат" }).click();
  await page.getByRole("option", { name }).click();
}

test("a format resizes the sheet from its corner, and its stamp keeps to its corner", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [{ name: "Лист", nodes: [{ ...SHEET, stamp: { corner: "right" } }, BLOCK] }],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.layer("Схема").click();
  await expect(heading(canvas, "Фрейм")).toBeVisible();
  const format = canvas.panel.getByRole("combobox", { name: "Формат" });
  await expect(format).toHaveText(/Свой размер/);

  // A5 the way the sheet stands (landscape), from its top-left corner.
  await pickFormat(page, canvas, /^A5/);
  await expect(format).toHaveText(/A5 · 210 × 148/);
  await expect
    .poll(async () => await stored(api, project, "sheet"))
    .toMatchObject({ x: 0, y: 0, width: 794, height: 559, format: "a5", orientation: "landscape" });

  // The stamp went with the bottom-right corner (48 px in from the side,
  // 40 px from the bottom): a press on it there picks it — its sheet
  // selected, the panel the stamp's —, and where it stood before is the
  // sheet's inside now — a press there picks nothing.
  await press(canvas, { x: -40, y: -40 });
  await expect(canvas.layer("Схема")).toHaveAttribute("aria-pressed", "false");
  await press(canvas, { x: 250, y: 250 });
  await expect(canvas.layer("Схема")).toHaveAttribute("aria-pressed", "false");
  await press(canvas, { x: 770, y: 540 });
  await expect(canvas.layer("Схема")).toHaveAttribute("aria-pressed", "false");
  await press(canvas, { x: 700, y: 500 });
  // The outline's «Штамп» row (under its sheet) is what is selected.
  await expect(canvas.layer("Штамп")).toHaveAttribute("aria-pressed", "true");
  await expect(canvas.layer("Схема")).toHaveAttribute("aria-pressed", "false");
  await expect(heading(canvas, "Штамп")).toBeVisible();
  // Esc: back to the sheet.
  await page.keyboard.press("Escape");
  await expect(heading(canvas, "Фрейм")).toBeVisible();

  // Turned, the sheet is A5 portrait; dragged by its edge, «Свой размер».
  await canvas.panel.getByRole("button", { name: "Книжная" }).click();
  await expect
    .poll(async () => await stored(api, project, "sheet"))
    .toMatchObject({ width: 559, height: 794, orientation: "portrait" });
  await canvas.panel.getByRole("button", { name: "Альбомная" }).click();
  await expect
    .poll(async () => await stored(api, project, "sheet"))
    .toMatchObject({ width: 794, height: 559, orientation: "landscape" });
  // The right edge's handle, at the middle of its side.
  await canvas.dragWorld({ x: 794, y: 280 }, { x: 832, y: 280 });
  await expect(format).toHaveText(/Свой размер/);
  await expect
    .poll(async () => await stored(api, project, "sheet"))
    .toMatchObject({ format: "custom", orientation: "landscape", height: 559 });
});

test("the print margins' band is tinted #FDF8F5 while the sheet's bounds are shown", async ({
  page,
  createProject,
}) => {
  const project = await createProject({
    pages: [{ name: "Лист", nodes: [{ ...SHEET, sheetBounds: true, printMargins: 10 }] }],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  // 10 mm ≈ 38 px: a point 12 px in from the left edge is in the band, one
  // 100 px in is on the sheet itself.
  const near = (actual: number[], expected: number[]) =>
    actual.every((value, i) => Math.abs(value - (expected[i] ?? 0)) <= 1);
  await expect
    .poll(async () =>
      near(await canvas.pixel(await canvas.world({ x: 12, y: 200 })), [253, 248, 245]),
    )
    .toBe(true);
  expect(near(await canvas.pixel(await canvas.world({ x: 200, y: 200 })), [255, 255, 255])).toBe(
    true,
  );

  // Switched off in the panel, the band is the sheet's white again.
  await canvas.showSidebar();
  await canvas.layer("Схема").click();
  await canvas.panel.getByRole("switch", { name: /^Показывать границы листа/ }).click();
  await expect
    .poll(async () =>
      near(await canvas.pixel(await canvas.world({ x: 12, y: 200 })), [255, 255, 255]),
    )
    .toBe(true);
});

test("«Показывать границы листа» with «Поля печати» off shows the default 10 mm band", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({ pages: [{ name: "Лист", nodes: [SHEET] }] });
  const canvas = await openPage(page, project.id, project.pageId);
  const near = (actual: number[], expected: number[]) =>
    actual.every((value, i) => Math.abs(value - (expected[i] ?? 0)) <= 1);
  const band = async () =>
    near(await canvas.pixel(await canvas.world({ x: 12, y: 200 })), [253, 248, 245]);
  expect(await band()).toBe(false);
  await canvas.showSidebar();
  await canvas.layer("Схема").click();
  await canvas.panel.getByRole("switch", { name: /^Показывать границы листа/ }).click();
  // Stored, and drawn although the sheet has no print margins of its own.
  await expect
    .poll(
      async () =>
        (await api.storedNodes(project.id, project.pageId)).find((n) => n.id === SHEET.id)
          ?.sheetBounds,
    )
    .toBe(true);
  await expect.poll(band).toBe(true);
});

test("with nothing selected the panel is the page's; its frames select theirs", async ({
  page,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      {
        name: "Схемы",
        nodes: [
          { ...SHEET, format: "a3", orientation: "landscape", width: 1587, height: 1123 },
          { ...SHEET, id: "second", text: "Второй лист", x: 1700 },
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await expect(heading(canvas, "Схемы")).toBeVisible();
  await expect(canvas.panel.getByText("Страница · 2 фрейма")).toBeVisible();
  const frames = canvas.panel.getByRole("list", { name: "Фреймы страницы" });
  await expect(frames.getByRole("button")).toHaveText([/Схема\s*A3/, /Второй лист\s*Свой/]);

  await frames.getByRole("button", { name: /Второй лист/ }).click();
  await expect(heading(canvas, "Фрейм")).toBeVisible();
  await expect(canvas.layer("Второй лист")).toHaveAttribute("aria-pressed", "true");
  await expect(canvas.panel.getByRole("combobox", { name: "Формат" })).toHaveText(/Свой размер/);

  // Nothing selected again (Esc; the view moved to the frame): the page.
  await page.keyboard.press("Escape");
  await expect(heading(canvas, "Схемы")).toBeVisible();
  await expect(canvas.panel.getByRole("button", { name: "PNG или файл проекта" })).toBeVisible();
});

test("«Стиль для новых фигур» shows only while a shape tool is on", async ({
  page,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const newShapes = canvas.panel.getByText("Стиль для новых фигур");
  await expect(canvas.panel.getByText(/^Страница · /)).toBeVisible();
  await expect(newShapes).toHaveCount(0);

  await canvas.pickTool("r", "Прямоугольник");
  await expect(newShapes).toBeVisible();
  await expect(heading(canvas, "Прямоугольник")).toBeVisible();

  await canvas.pickTool("v", "Выделение");
  await expect(newShapes).toHaveCount(0);
  await expect(canvas.panel.getByText(/^Страница · /)).toBeVisible();
});

test("with «Привязка к сетке» off a block moves off the grid", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [{ name: "Лист", nodes: [{ ...BLOCK, parent: undefined }] }],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  const snap = canvas.panel.getByRole("switch", { name: /^Привязка к сетке/ });
  await expect(snap).toBeChecked();
  await snap.click();
  await expect(snap).not.toBeChecked();

  // Dragged by 7 × 5 px (at 100%): it lands there, not on a 16 px step.
  await canvas.dragWorld({ x: 80, y: 64 }, { x: 87, y: 69 });
  await expect
    .poll(async () => {
      const block = await stored(api, project, "block");
      return [block?.x, block?.y];
    })
    .toEqual([39, 37]);

  // On again, a move snaps back to the grid.
  await press(canvas, { x: -40, y: -40 });
  await snap.click();
  await expect(snap).toBeChecked();
  await canvas.dragWorld({ x: 87, y: 69 }, { x: 91, y: 71 });
  await expect
    .poll(async () => {
      const block = await stored(api, project, "block");
      return [(block?.x ?? 1) % 16, (block?.y ?? 1) % 16];
    })
    .toEqual([0, 0]);
});

test("a stamp node of an imported old page becomes its frame's stamp", async ({
  page,
  api,
  createProject,
}) => {
  // `createProject({ pages })` writes a .scribble v1 file: its pages are
  // converted on import (shared/page-schema.ts, schema 2).
  const project = await createProject({
    pages: [
      {
        name: "Лист",
        nodes: [
          SHEET,
          {
            id: "stamp",
            type: "stamp",
            parent: "sheet",
            x: 240,
            y: 224,
            width: 400,
            height: 176,
            stamp: { title: "Платежи", version: "1.4", status: "approved" },
          },
        ],
      },
    ],
  });
  const nodes = await api.storedNodes(project.id, project.pageId);
  expect(nodes.map((node) => node.id)).toEqual(["sheet"]);
  expect(nodes[0]?.stamp).toEqual({
    corner: "right",
    title: "Платежи",
    version: "1.4",
    status: "approved",
  });

  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.layer("Схема").click();
  await expect(canvas.panel.getByRole("switch", { name: /^Штамп/ })).toBeChecked();
  await expect(canvas.panel.getByRole("button", { name: "В правом нижнем углу" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Its fields are in its own panel: a press on it.
  await press(canvas, { x: 400, y: 300 });
  await expect(heading(canvas, "Штамп")).toBeVisible();
  await expect(canvas.panel.getByRole("textbox", { name: "Схема" })).toHaveValue("Платежи");
});

test("the stamp and the legend are picked on their own, with their panels", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      {
        name: "Лист",
        nodes: [
          {
            ...SHEET,
            width: 720,
            height: 480,
            stamp: { corner: "right", date: "2026-10-13" },
            legend: { corner: "left" },
          },
          BLOCK,
          { ...BLOCK, id: "block2", text: "Второй", x: 256 },
          {
            id: "link",
            type: "line",
            x1: 128,
            y1: 64,
            x2: 256,
            y2: 64,
            strokeStyle: "dashed",
            strokeWidth: 1.5,
            startArrow: "none",
            endArrow: "arrow",
            startBinding: { nodeId: "block", side: "right" },
            endBinding: { nodeId: "block2", side: "left" },
          },
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();

  // The legend (bottom-left, 48 px in, its foot 40 px up): its panel lists
  // its rows and «Печать».
  await press(canvas, { x: 60, y: 420 });
  await expect(heading(canvas, "Легенда")).toBeVisible();
  await expect(canvas.panel.getByText("Собрана автоматически · 1 строка")).toBeVisible();
  await expect(canvas.panel.getByRole("checkbox", { name: /^Событие/ })).toBeChecked();
  await canvas.panel.getByRole("switch", { name: /^На каждом листе/ }).click();
  await expect
    .poll(async () => (await stored(api, project, "sheet"))?.legend)
    .toEqual({ corner: "left", repeat: true });

  // The outline lists both under their sheet; its «Легенда» row is the
  // selected one, and a click on «Штамп» picks the stamp as a press does.
  await expect(canvas.layer("Легенда")).toHaveAttribute("aria-pressed", "true");
  await canvas.layer("Штамп").click();
  await expect(heading(canvas, "Штамп")).toBeVisible();
  await expect(canvas.layer("Легенда")).toHaveAttribute("aria-pressed", "false");
  await press(canvas, { x: 250, y: 250 });

  // The stamp: its fields, the date typed the Russian way.
  await press(canvas, { x: 600, y: 420 });
  await expect(heading(canvas, "Штамп")).toBeVisible();
  const date = canvas.panel.getByRole("textbox", { name: "Дата" });
  await expect(date).toHaveValue("13.10.2026");
  await date.fill("1.11.2026");
  await date.press("Enter");
  await expect
    .poll(async () => (await stored(api, project, "sheet"))?.stamp)
    .toMatchObject({ date: "2026-11-01" });

  // Delete switches the picked part off; the sheet stays selected, its own
  // panel without lanes or a zone (they are in the right-click menu) and
  // without the stamp's fields.
  await press(canvas, { x: 600, y: 420 });
  await canvas.page.keyboard.press("Delete");
  await expect(heading(canvas, "Фрейм")).toBeVisible();
  await expect.poll(async () => (await stored(api, project, "sheet"))?.stamp ?? null).toBeNull();
  await expect(canvas.panel.getByRole("switch", { name: /^Штамп/ })).not.toBeChecked();
  await expect(canvas.panel.getByRole("switch", { name: /^Легенда/ })).toBeChecked();
  await expect(canvas.panel.getByRole("button", { name: "Добавить дорожки" })).toHaveCount(0);
  await expect(canvas.panel.getByRole("button", { name: /зону безопасности/ })).toHaveCount(0);
  await expect(canvas.panel.getByRole("textbox", { name: "Схема" })).toHaveCount(0);
  await expect(canvas.panel.getByText("Свой размер · 10 мм")).toBeVisible();
});
