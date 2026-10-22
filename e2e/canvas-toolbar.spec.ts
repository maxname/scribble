// The canvas' bottom toolbar as the design draws it («Панель холста»): the
// pointer, «Фрейм», the shapes, «Стикер» and «+ Вставить» in one run, then
// undo/redo, zoom and «Экспорт»; every control 32 px square, the menu
// marker 7 px; inside a diagram «Фрейм» stays right after the pointer and
// leaves the diagram for the frame tool.

import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

const NORMAL = [
  "Выделение",
  "Фрейм",
  "Прямоугольник",
  "Эллипс",
  "Треугольник",
  "Линия",
  "Текст",
  "Стикер",
  "Вставить",
  "|",
  "Отменить",
  "Повторить",
  "|",
  "Отдалить",
  "100%",
  "Приблизить",
  "|",
  "Экспорт",
];

test("the page's toolbar holds the design's controls in its order and sizes", async ({
  page,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  // Its controls and separators in order (buttons by their names).
  const items = await canvas.toolbar.evaluate((bar) =>
    [...bar.querySelectorAll("button, [data-slot=separator], [role=separator]")].map((el) =>
      el.tagName === "BUTTON"
        ? (el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "")
        : "|",
    ),
  );
  expect(items).toEqual(NORMAL);
  // Every control 32 × 32, «100%» 60 wide.
  const sizes = await canvas.toolbar.evaluate((bar) =>
    [...bar.querySelectorAll<HTMLElement>("[data-toolbar-slot]")].map((el) => {
      const box = el.getBoundingClientRect();
      return [el.dataset.toolbarSlot, Math.round(box.width), Math.round(box.height)];
    }),
  );
  for (const [slot, width, height] of sizes) {
    expect(height, `${slot}: height`).toBe(32);
    expect(width, `${slot}: width`).toBe(slot === "zoom" ? 60 : 32);
  }
  // Icons 16 px («+ Вставить» 18), the menu markers 7 px.
  const icons = await canvas.toolbar.evaluate((bar) =>
    [...bar.querySelectorAll<SVGElement>("button svg.tabler-icon")].map(
      (svg) => svg.getBoundingClientRect().width,
    ),
  );
  expect(icons.filter((width) => width === 18)).toHaveLength(1);
  expect(icons.filter((width) => width !== 16 && width !== 18)).toEqual([]);
  const markers = canvas.toolbar.locator("[data-menu-marker]");
  await expect(markers).toHaveCount(2);
  for (const marker of await markers.all()) {
    const box = await marker.boundingBox();
    expect([box?.width, box?.height]).toEqual([7, 7]);
  }
  // The bar: radius 12, padding 4, gap 2.
  const bar = await canvas.toolbar.evaluate((el) => {
    const style = getComputedStyle(el);
    return [style.borderRadius, style.paddingLeft, style.columnGap];
  });
  expect(bar).toEqual(["12px", "4px", "2px"]);
});

test("a tool's tooltip names it with its key", async ({ page, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.tool("Прямоугольник").hover();
  const tip = page.locator("[data-slot=tooltip-content][data-open]");
  await expect(tip).toContainText("Прямоугольник");
  await expect(tip.locator("kbd")).toHaveText("R");
  // T is the text's (as in Figma); the triangle keeps its place, no key.
  await canvas.tool("Текст").hover();
  await expect(tip).toContainText("Текст");
  await expect(tip.locator("kbd")).toHaveText("T");
  await canvas.tool("Треугольник").hover();
  await expect(tip).toContainText("Треугольник");
  await expect(tip.locator("kbd")).toHaveCount(0);
});

// A sequence, a data model and a mind map side by side on the page.
const DIAGRAMS = {
  name: "Диаграммы",
  nodes: [
    {
      id: "seq",
      type: "sequence",
      x: 0,
      y: 0,
      width: 600,
      height: 300,
      text: "Последовательность",
      sequence: { participants: [], items: [] },
    },
    {
      id: "model",
      type: "datamodel",
      x: 0,
      y: 400,
      width: 272,
      height: 160,
      text: "Модель данных",
      er: { tables: [], relations: [] },
    },
    {
      id: "map",
      type: "mindmap",
      x: 0,
      y: 640,
      width: 200,
      height: 80,
      text: "Карта мыслей",
      mindmap: { root: { id: "theme", text: "Тема", children: [] } },
    },
  ],
};

test("inside each diagram «Фрейм» follows the pointer and leaves for the frame tool", async ({
  page,
  createProject,
}) => {
  const project = await createProject({ pages: [DIAGRAMS] });
  const canvas = await openPage(page, project.id, project.pageId);
  const tools: Record<string, string[]> = {
    Последовательность: ["Участник", "Сообщение", "Фрагмент", "Заметка", "Стикер"],
    "Модель данных": ["Таблица", "Связь колонок", "Заметка", "Стикер"],
    "Карта мыслей": ["Узел", "Структура ветки", "Стикер"],
  };
  for (const [kind, words] of Object.entries(tools)) {
    await canvas.layer(kind).click();
    await page.keyboard.press("Enter");
    await expect(canvas.crumbs).toContainText(kind);
    // The pointer, «Фрейм», then the diagram's own tools with their words.
    const names = await canvas.toolbar.evaluate((bar) =>
      [...bar.querySelectorAll("button")].map(
        (el) => el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "",
      ),
    );
    expect(names.slice(0, 2 + words.length), kind).toEqual(["Выделение", "Фрейм", ...words]);
    await expect(canvas.toolbar.getByRole("button", { name: "Вставить" })).toHaveCount(0);
    await expect(canvas.toolbar.getByRole("button", { name: "Колонка", exact: true })).toHaveCount(
      0,
    );
    // «Фрейм»: out of the diagram, the frame tool armed on the page.
    await canvas.tool("Фрейм").click();
    await expect(canvas.crumbs).toHaveCount(0);
    await expect(canvas.tool("Фрейм")).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.tool("Прямоугольник")).toBeVisible();
    await canvas.pickTool("v", "Выделение");
  }
});
