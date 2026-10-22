import { layoutMindmap, parseMindmap } from "../src/canvas/mindmap.ts";
import { layoutSequence, parseSequence } from "../src/canvas/sequence.ts";
import { HEAD_NAME } from "../src/canvas/sequence-edit.ts";
import type { StoredNode } from "./support/api.ts";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

const sequence = parseSequence({
  participants: [
    { id: "client", name: "Клиент", kind: "actor", tone: "orange" },
    { id: "api", name: "Order API", kind: "service", tone: "blue" },
  ],
  items: [{ id: "call", type: "message", from: "client", to: "api", text: "pay()", kind: "sync" }],
});
const layout = layoutSequence(sequence, { x: 0, y: 0 });

// A sequence at (x, 64); `inset`: its box given that much room left of and
// above its content (which then starts that far in).
function sequenceNode(inset = { x: 0, y: 0 }, x = 0): StoredNode {
  const room = inset.x > 0 || inset.y > 0;
  return {
    id: "sequence",
    type: "sequence",
    text: "Проверка последовательности",
    x,
    y: 64,
    width: layout.width + inset.x,
    height: layout.height + inset.y,
    ...(room && {
      room: {
        x: -inset.x,
        y: -inset.y,
        width: layout.width + inset.x,
        height: layout.height + inset.y,
      },
    }),
    sequence,
  };
}

test.beforeEach(async ({ page }, info) => {
  if (info.project.name === "chromium") await page.setViewportSize({ width: 1280, height: 900 });
});

test(
  "selected ER column exposes its own properties without scrolling past diagram settings",
  { tag: "@layout" },
  async ({ page, createProject }, info) => {
    const project = await createProject();
    const canvas = await openPage(page, project.id, project.pageId);
    await canvas.insert("Таблица");
    await page.getByRole("button", { name: "Колонка table_1.id", exact: true }).click();
    await expect(canvas.panel.getByRole("heading", { level: 2, name: "Колонка" })).toBeVisible();
    await page.mouse.move(8, 8);
    await page.screenshot({ path: info.outputPath("er-column-properties.png") });
    await expect(
      canvas.panel.getByRole("textbox", { name: "Имя колонки", exact: true }),
    ).toBeInViewport();
    await expect(canvas.panel.getByRole("combobox", { name: "Нотация", exact: true })).toHaveCount(
      0,
    );
    const longName = "customer_identifier_from_external_system";
    const longType = "company_namespace.customer_identifier";
    const column = canvas.panel.getByRole("textbox", { name: "Имя колонки", exact: true });
    await column.fill(longName);
    await column.press("Tab");
    const type = canvas.panel.getByRole("textbox", { name: "Тип колонки", exact: true });
    await type.fill(longType);
    await type.press("Tab");
    await page.getByRole("button", { name: "Выбрать таблицу table_1", exact: true }).click();
    await expect(canvas.panel.getByText(longName, { exact: true })).toHaveAttribute(
      "title",
      longName,
    );
    const [typeBox, panelBox] = await Promise.all([
      canvas.panel.getByText(longType, { exact: true }).boundingBox(),
      canvas.panel.boundingBox(),
    ]);
    expect((typeBox?.x ?? 0) + (typeBox?.width ?? 0)).toBeLessThanOrEqual(
      (panelBox?.x ?? 0) + (panelBox?.width ?? 0),
    );
    await page.mouse.move(8, 8);
    await page.screenshot({ path: info.outputPath("er-table-long-names.png") });
  },
);

test(
  "sequence fragment type is readable in full",
  { tag: "@layout" },
  async ({ page, createProject }, info) => {
    const project = await createProject({ pages: [{ name: "Сценарий", nodes: [sequenceNode()] }] });
    const canvas = await openPage(page, project.id, project.pageId);
    const head = await canvas.world({ x: layout.participants[0]?.x ?? 94, y: 64 + 48 });
    await page.mouse.click(head.x, head.y);
    await page.keyboard.press("Enter");
    await expect(canvas.crumbs).toBeVisible();
    // Pick the existing message, then wrap it in the longest fragment type.
    await canvas.showSidebar();
    await canvas.layer("1 · pay()").click();
    await expect(canvas.panel.getByRole("heading", { level: 2, name: "Сообщение" })).toBeVisible();
    await canvas.panel.getByRole("button", { name: "В фрагмент alt / loop" }).click();
    await page.getByRole("menuitem", { name: /^Необязательно/ }).click();
    const type = canvas.panel.getByRole("combobox", { name: "Вид фрагмента", exact: true });
    await expect(type).toContainText("Необязательно");
    await page.mouse.move(8, 8);
    await page.screenshot({ path: info.outputPath("sequence-fragment.png") });
    const label = type.locator('span[title="Необязательно"]');
    expect(await label.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  },
);

test(
  "sequence inline label follows the content in a box with room",
  { tag: "@layout" },
  async ({ page, createProject }, info) => {
    const inset = { x: 64, y: 32 };
    const project = await createProject({
      pages: [{ name: "Сценарий", nodes: [sequenceNode(inset)] }],
    });
    const canvas = await openPage(page, project.id, project.pageId);
    // A double-click on the name enters the diagram picking its head (at
    // the page's first view); F2 then renames it in place. Entering may
    // bring the diagram into view (narrow layouts zoom out), so where it
    // lands on screen is checked only on the wide layout.
    const name = await canvas.world({
      x: inset.x + (layout.participants[0]?.x ?? 94),
      y: 64 + inset.y + HEAD_NAME.top + HEAD_NAME.size * 0.65,
    });
    await page.mouse.dblclick(name.x, name.y);
    await expect(canvas.crumbs).toBeVisible();
    await page.keyboard.press("F2");
    const input = page.getByRole("textbox", { name: "Имя участника", exact: true });
    await expect(input).toBeVisible();
    await page.screenshot({ path: info.outputPath("sequence-room-label.png") });
    // The field is 30 px tall in the diagram's own units, however the view
    // is zoomed.
    expect(await input.evaluate((el) => (el as HTMLElement).offsetHeight)).toBeCloseTo(30, 0);
    const field = await input.boundingBox();
    if (info.project.name === "chromium") {
      // The view stayed where it was: centred on the name's place in the
      // content, not the box's corner.
      expect(field?.height).toBeCloseTo(30, 0);
      expect((field?.x ?? 0) + (field?.width ?? 0) / 2).toBeCloseTo(name.x, -1);
    }
    const panelBox = await canvas.panel.boundingBox();
    expect(panelBox).not.toBeNull();
    for (const color of ["Оранжевый", "Синий", "Фиолетовый", "Зелёный", "Жёлтый", "Серый"]) {
      const button = canvas.panel.getByRole("button", { name: color, exact: true });
      await expect(button).toBeInViewport({ ratio: 1 });
      await expect(button).toBeEnabled();
      const box = await button.boundingBox();
      expect(box).not.toBeNull();
      expect(box?.x).toBeGreaterThanOrEqual(panelBox?.x ?? 0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
        (panelBox?.x ?? 0) + (panelBox?.width ?? 0),
      );
    }
  },
);

test("the diagram edit action stays reachable when its centre is outside the viewport", async ({
  page,
  createProject,
}, info) => {
  const project = await createProject({
    pages: [{ name: "Сценарий", nodes: [sequenceNode(undefined, 600)] }],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  const corner = await canvas.world({ x: 610, y: 94 });
  await page.mouse.click(corner.x, corner.y);
  await expect(canvas.editDiagram).toBeVisible();
  const [button, host] = await Promise.all([
    canvas.editDiagram.boundingBox(),
    canvas.host.boundingBox(),
  ]);
  await page.screenshot({ path: info.outputPath("diagram-edit-action.png") });
  expect((button?.x ?? 0) + (button?.width ?? 0)).toBeLessThanOrEqual(
    (host?.x ?? 0) + (host?.width ?? 0),
  );
  await canvas.editDiagram.click();
  await expect(canvas.crumbs).toBeVisible();
});

test("a block mini toolbar stays inside the canvas near its right edge", async ({
  page,
  createProject,
}, info) => {
  const project = await createProject({
    pages: [
      {
        name: "Блок",
        nodes: [
          {
            id: "block",
            type: "rect",
            text: "Сервис",
            x: 600,
            y: 64,
            width: 160,
            height: 96,
          },
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  const corner = await canvas.world({ x: 610, y: 94 });
  await page.mouse.click(corner.x, corner.y);
  const bar = page.getByRole("toolbar", { name: "Действия с блоком", exact: true });
  await expect(bar).toBeVisible();
  const [box, host] = await Promise.all([bar.boundingBox(), canvas.host.boundingBox()]);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
    (host?.x ?? 0) + (host?.width ?? 0),
  );
  await page.screenshot({ path: info.outputPath("block-mini-toolbar.png") });
  await bar.getByRole("button", { name: "Цвет блока", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByRole("group", { name: "Встроенные стили", exact: true }),
  ).toBeVisible();
});

test(
  "mind-map node properties keep full branch names and equal progress choices",
  { tag: "@layout" },
  async ({ page, createProject }, info) => {
    const mindmap = parseMindmap({
      root: {
        id: "root",
        text: "Главная тема",
        children: [
          {
            id: "branch",
            text: "Раздел",
            children: [{ id: "leaf", text: "Деталь", children: [] }],
          },
        ],
      },
    });
    const size = layoutMindmap(mindmap, { x: 0, y: 0 });
    const project = await createProject({
      pages: [
        {
          name: "Карта",
          nodes: [
            {
              id: "map",
              type: "mindmap",
              text: "План",
              x: 0,
              y: 64,
              width: size.width,
              height: size.height,
              mindmap,
            },
          ],
        },
      ],
    });
    const canvas = await openPage(page, project.id, project.pageId);
    await canvas.showSidebar();
    await canvas.layer("План").click();
    await canvas.panel.getByRole("button", { name: /^Редактировать/ }).click();
    // The map's branches below the centre start folded in the outline.
    await canvas.unfoldLayer("Раздел");
    await canvas.layer("Деталь").click();
    const structure = canvas.panel.getByRole("combobox", { name: "Структура", exact: true });
    await structure.click();
    await page.getByRole("option", { name: "Логическая схема", exact: true }).click();
    const label = structure.locator('span[title="Логическая схема"]');
    expect(await label.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    // «Приоритет» beside its label, equal segments; «Прогресс» a slider.
    const priority = canvas.panel.getByRole("group", { name: "Приоритет", exact: true });
    const widths = await priority
      .getByRole("button")
      .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().width));
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
    await priority.getByRole("button", { name: "Приоритет 2", exact: true }).click();
    await expect(
      priority.getByRole("button", { name: "Приоритет 2", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await canvas.panel.getByRole("slider", { name: "Прогресс" }).focus();
    await page.keyboard.press("End");
    await expect(canvas.panel.getByText("100%", { exact: true })).toBeVisible();
    await page.mouse.move(8, 8);
    await page.screenshot({ path: info.outputPath("mindmap-selected-node.png") });
  },
);
