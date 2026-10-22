// The editor's layout at the window sizes it is laid out for (tagged @layout:
// 1440×900, 1024×768 and 768×1024): the canvas toolbar inside the canvas
// with the rest in «Ещё инструменты» and its «+ Вставить» palette inside the
// window, the properties panel leaving the canvas
// its minimum (workspace-layout.ts), the agent inside the canvas, and the
// header and the project bar within the window; under 768 px a notice.

import type { Locator, Page } from "@playwright/test";
import { CANVAS_MIN } from "../src/project/workspace-layout.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

type Box = { x: number; y: number; width: number; height: number };

// Sub-pixel layout: a box may end a fraction of a pixel past another.
const EPSILON = 0.5;

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("not on screen");
  return box;
}

function expectInside(inner: Box, outer: Box, what: string) {
  expect(inner.x, `${what}: left edge`).toBeGreaterThanOrEqual(outer.x - EPSILON);
  expect(inner.y, `${what}: top edge`).toBeGreaterThanOrEqual(outer.y - EPSILON);
  expect(inner.x + inner.width, `${what}: right edge`).toBeLessThanOrEqual(
    outer.x + outer.width + EPSILON,
  );
  expect(inner.y + inner.height, `${what}: bottom edge`).toBeLessThanOrEqual(
    outer.y + outer.height + EPSILON,
  );
}

const toolbarOf = (page: Page) => page.getByRole("toolbar", { name: "Панель холста" });

// Every control of the canvas toolbar lies within the canvas host.
async function expectToolbarInside(canvas: CanvasPage) {
  const host = await boxOf(canvas.host);
  const buttons = toolbarOf(canvas.page).getByRole("button");
  const count = await buttons.count();
  expect(count).toBeGreaterThan(3);
  for (let i = 0; i < count; i++) {
    const button = buttons.nth(i);
    const label = (await button.getAttribute("aria-label")) ?? (await button.innerText());
    expectInside(await boxOf(button), host, `«${label}»`);
  }
}

test.describe("the canvas toolbar", { tag: "@layout" }, () => {
  test("lies inside the canvas", async ({ page, createProject }) => {
    const project = await createProject();
    const canvas = await openPage(page, project.id, project.pageId);
    await expectToolbarInside(canvas);
  });

  test("keeps every action on the bar or in «Ещё инструменты»", async ({ page, createProject }) => {
    const project = await createProject();
    const canvas = await openPage(page, project.id, project.pageId);
    const toolbar = toolbarOf(page);
    const actions = [
      "Выделение",
      "Фрейм",
      "Прямоугольник",
      "Эллипс",
      "Треугольник",
      "Линия",
      "Текст",
      "Стикер",
      "Вставить",
      "Отменить",
      "Повторить",
      "Отдалить",
      "Приблизить",
      "Экспорт",
    ];
    const onBar: string[] = [];
    for (const name of actions) {
      if (await toolbar.getByRole("button", { name, exact: true }).isVisible()) onBar.push(name);
    }
    const inMenu = actions.filter((name) => !onBar.includes(name));
    // «Ещё инструменты» is there when something did not fit.
    const more = toolbar.getByRole("button", { name: "Ещё инструменты" });
    if (inMenu.length === 0) {
      await expect(more).toHaveCount(0);
    } else {
      await more.click();
      for (const name of inMenu) {
        await expect(page.getByRole("menuitem", { name }), `«${name}» in the menu`).toBeVisible();
      }
      await page.keyboard.press("Escape");
      // Keys go to the canvas once the menu has closed (it keeps the focus
      // while it fades out).
      await expect(page.getByRole("menu")).toHaveCount(0);
    }
    // Diagrams and tables are put in from the «+ Вставить» palette, which
    // stays inside the window.
    const palette = await canvas.openPalette();
    await palette.getByRole("tab", { name: "Диаграммы" }).click();
    for (const name of ["Последовательность", "Карта мыслей", "Модель данных"]) {
      await expect(palette.getByRole("button", { name, exact: true })).toBeVisible();
    }
    const viewport = page.viewportSize();
    if (viewport) {
      expectInside(
        await boxOf(palette),
        { x: 0, y: 0, width: viewport.width, height: viewport.height },
        "the palette",
      );
    }
    await page.keyboard.press("Escape");
    await expect(palette).toBeHidden();
    // A tool picked by its key shows on the bar, whatever the room.
    await canvas.pickTool("s", "Стикер");
    await canvas.pickTool("v", "Выделение");
    await expectToolbarInside(canvas);
  });
});

test.describe("the properties panel", { tag: "@layout" }, () => {
  test("leaves the canvas its minimum width", async ({ page, createProject }) => {
    const project = await createProject();
    const canvas = await openPage(page, project.id, project.pageId);
    const panel = page.getByRole("complementary", { name: "Свойства" });
    await expect(panel).toBeVisible();
    const host = await boxOf(canvas.host);
    expect(host.width).toBeGreaterThanOrEqual(CANVAS_MIN);
    // Beside the canvas, not over it.
    expect((await boxOf(panel)).x).toBeGreaterThanOrEqual(host.x + host.width - EPSILON);
  });

  test("floats over the canvas when the sidebar is opened where it does not fit", async ({
    page,
    createProject,
  }) => {
    const project = await createProject();
    const canvas = await openPage(page, project.id, project.pageId);
    const show = page.getByRole("button", { name: "Показать боковую панель" });
    // Wide windows keep the sidebar: nothing to open.
    test.skip(!(await show.isVisible()), "the sidebar fits at this width");
    await show.click();
    await expect(page.getByRole("button", { name: "Скрыть боковую панель" })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Свойства" })).toBeVisible();
    expect((await boxOf(canvas.host)).width).toBeGreaterThanOrEqual(CANVAS_MIN);
    await expectToolbarInside(canvas);
    // Hidden again, it folds back (the choice to show it is kept).
    await page.getByRole("button", { name: "Скрыть боковую панель" }).click();
    await expect(show).toBeVisible();
  });
});

test("the agent stays inside the canvas", { tag: "@layout" }, async ({
  page,
  api,
  createProject,
}) => {
  const status = await api.raw<{ enabled?: boolean }>("GET", "/agent");
  test.skip(status.body?.enabled !== true, "the agent is off on this stand");
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const host = await boxOf(canvas.host);
  const bubble = page.getByRole("button", { name: "Открыть чат агента" });
  await expect(bubble).toBeVisible();
  const bubbleBox = await boxOf(bubble);
  expectInside(bubbleBox, host, "the agent's bubble");
  // Not under the toolbar.
  const bar = await boxOf(toolbarOf(page));
  const apart =
    bubbleBox.x >= bar.x + bar.width ||
    bubbleBox.x + bubbleBox.width <= bar.x ||
    bubbleBox.y + bubbleBox.height <= bar.y ||
    bubbleBox.y >= bar.y + bar.height;
  expect(apart, "the bubble is clear of the toolbar").toBe(true);
  await bubble.click();
  const window = page.getByRole("complementary", { name: "Агент" });
  await expect(window).toBeVisible();
  expectInside(await boxOf(window), host, "the agent's window");
});

test("the header and the project bar fit the window", { tag: "@layout" }, async ({
  page,
  createProject,
}) => {
  // A few open project tabs (a visit opens one).
  const others = await Promise.all(
    [1, 2, 3, 4, 5].map((n) => createProject({ label: `вкладка ${n}` })),
  );
  for (const other of others) {
    await page.goto(`/projects/${other.id}`);
    await expect(page.getByRole("tab", { name: other.name })).toBeVisible();
  }
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const width = page.viewportSize()?.width ?? 0;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
  // The tab track and every control above the canvas (the header and the
  // project bar; tabs scroll inside their track) are in the window.
  const top = (await boxOf(canvas.host)).y;
  const outside = await page.evaluate(
    ({ top, width, epsilon }) =>
      [
        document.querySelector('[role="tablist"]'),
        ...[...document.querySelectorAll("button")].filter(
          (button) => !button.closest('[role="tablist"]'),
        ),
      ].flatMap((element) => {
        const box = element?.getBoundingClientRect();
        if (!element || !box || box.width === 0 || box.bottom > top) return [];
        return box.left < -epsilon || box.right > width + epsilon
          ? [
              `${element.getAttribute("aria-label") ?? element.textContent}: ${box.left}–${box.right}`,
            ]
          : [];
      }),
    { top, width, epsilon: EPSILON },
  );
  expect(outside).toEqual([]);
  await expect(page.getByRole("tab", { name: project.name })).toBeInViewport();
  await expect(page.getByText(/Редактор рассчитан на ширину/)).toHaveCount(0);
});

test.describe("under 768 px", () => {
  test.use({ viewport: { width: 700, height: 900 } });

  test("the editor says so and the canvas keeps working", async ({ page, createProject }) => {
    const project = await createProject();
    const canvas = await openPage(page, project.id, project.pageId);
    await expect(page.getByRole("status").filter({ hasText: "от 768 px" })).toBeVisible();
    // The properties panel folds; the sidebar too.
    await expect(page.getByRole("complementary", { name: "Свойства" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Показать боковую панель" })).toBeVisible();
    await expectToolbarInside(canvas);
    // Opened by hand, the panel floats over the canvas.
    await page.getByRole("button", { name: "Показать панель свойств" }).click();
    await expect(page.getByRole("complementary", { name: "Свойства" })).toBeVisible();
    await expectToolbarInside(canvas);
    // Drawing works (left of the floating panel).
    await canvas.drawRect({ x: 0.1, y: 0.3 }, { x: 0.25, y: 0.45 });
    await page.getByRole("button", { name: "Показать боковую панель" }).click();
    await expect(canvas.layer("Прямоугольник")).toHaveCount(1);
  });
});
