// Unified containers: actual palette/drawing, grouping, persisted settings and undo.
import type { StoredNode } from "./support/api.ts";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

const BLOCK = { id: "block", type: "rect", text: "Сервис", x: 80, y: 100, width: 96, height: 64 };
const settings = (layout = "free") => ({
  layout,
  treemapWeight: "blocks",
  weight: 1,
  zone: "none",
  encryption: { on: false, protocol: "TLS", lockMarks: true },
  border: "solid",
  cornerLabel: true,
  color: "#8b8494",
  fill: true,
});
const container = (id: string, text: string, parent?: string): StoredNode => ({
  id,
  type: "container",
  text,
  x: 0,
  y: 0,
  width: 620,
  height: 420,
  parent,
  container: settings(),
});

test("drawn container captures whole blocks; dissolve and undo preserve their data", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      { name: "Контейнеры", nodes: [BLOCK, { ...BLOCK, id: "outside", text: "Снаружи", x: 480 }] },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  const palette = await canvas.openPalette();
  await palette.getByRole("textbox", { name: "Что вставить" }).fill("Контейнер");
  await palette.getByRole("button", { name: /^Контейнер нарисуйте рамку/ }).click();
  await expect(palette).toBeHidden();
  await expect(
    page.getByRole("checkbox", { name: /^Захватить (блоки|содержимое)$/ }),
  ).toBeChecked();
  await canvas.dragWorld({ x: 40, y: 48 }, { x: 352, y: 272 });
  await expect(canvas.panel.getByRole("textbox", { name: "Название контейнера" })).toHaveValue(
    "Контейнер",
  );
  const getNodes = () => api.storedNodes(project.id, project.pageId);
  await expect
    .poll(async () => {
      const nodes = await getNodes();
      const c = nodes.find((node) => node.type === "container");
      return {
        container: !!c,
        parent: nodes.find((node) => node.id === "block")?.parent === c?.id,
        outside: nodes.find((node) => node.id === "outside")?.parent ?? null,
      };
    })
    .toEqual({ container: true, parent: true, outside: null });
  await canvas.panel.getByRole("button", { name: "Убрать контейнер, оставить блоки" }).click();
  await expect
    .poll(async () => {
      const nodes = await getNodes();
      return {
        containers: nodes.filter((node) => node.type === "container").length,
        block: nodes.find((node) => node.id === "block"),
      };
    })
    .toMatchObject({
      containers: 0,
      block: { text: "Сервис", x: 80, y: 100, width: 96, height: 64, parent: null },
    });
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(async () => {
      const nodes = await getNodes();
      const c = nodes.find((node) => node.type === "container");
      return !!c && nodes.find((node) => node.id === "block")?.parent === c.id;
    })
    .toBe(true);
});

test("capture can be disabled and Ctrl Alt G wraps only the selected blocks", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({ pages: [{ name: "Контейнеры", nodes: [BLOCK] }] });
  const canvas = await openPage(page, project.id, project.pageId);
  const palette = await canvas.openPalette();
  await palette.getByRole("textbox", { name: "Что вставить" }).fill("Контейнер");
  await palette.getByRole("button", { name: /^Контейнер нарисуйте рамку/ }).click();
  await page.getByRole("checkbox", { name: /^Захватить (блоки|содержимое)$/ }).uncheck();
  await canvas.dragWorld({ x: 40, y: 48 }, { x: 352, y: 272 });
  await expect
    .poll(async () => {
      const nodes = await api.storedNodes(project.id, project.pageId);
      return {
        containers: nodes.filter((node) => node.type === "container").length,
        parent: nodes.find((node) => node.id === "block")?.parent ?? null,
      };
    })
    .toEqual({ containers: 1, parent: null });
  await canvas.showSidebar();
  await canvas.layer("Сервис").click();
  await page.keyboard.press("ControlOrMeta+Alt+g");
  await expect(canvas.panel.getByRole("textbox", { name: "Название контейнера" })).toBeVisible();
  await expect
    .poll(async () => {
      const nodes = await api.storedNodes(project.id, project.pageId);
      return {
        containers: nodes.filter((node) => node.type === "container").length,
        parent: !!nodes.find((node) => node.id === "block")?.parent,
      };
    })
    .toEqual({ containers: 2, parent: true });
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(async () => {
      const nodes = await api.storedNodes(project.id, project.pageId);
      return {
        containers: nodes.filter((node) => node.type === "container").length,
        parent: nodes.find((node) => node.id === "block")?.parent ?? null,
      };
    })
    .toEqual({ containers: 1, parent: null });
});

test("rows, treemap weights and security settings survive reopening; nesting stops at four", async ({
  page,
  api,
  createProject,
}, testInfo) => {
  const project = await createProject({
    pages: [
      {
        name: "Контейнеры",
        nodes: [
          container("root", "Система"),
          { ...container("a", "API", "root"), x: 24, y: 48, width: 240, height: 300 },
          { ...container("b", "Данные", "root"), x: 300, y: 48, width: 240, height: 300 },
          { ...BLOCK, parent: "a" },
        ],
      },
    ],
  });
  let canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.layer("Система").click();
  const choose = async (label: string, value: string) => {
    await canvas.panel.getByRole("combobox", { name: label, exact: true }).click();
    await page.getByRole("option", { name: value, exact: true }).click();
  };
  await choose("Раскладка", "Ряды");
  await choose("Раскладка", "Тримап");
  await choose("Площадь по", "Вручную");
  await choose("Зона", "DMZ");
  await canvas.panel.getByRole("switch", { name: "Шифрование на входе", exact: true }).click();
  await choose("Протокол", "mTLS");
  await canvas.panel.getByRole("switch", { name: "Замки на пересечениях", exact: true }).click();
  const getRoot = async () =>
    (await api.storedNodes(project.id, project.pageId)).find((node) => node.id === "root");
  await expect.poll(getRoot).toMatchObject({
    container: {
      layout: "treemap",
      treemapWeight: "manual",
      zone: "dmz",
      encryption: { on: true, protocol: "mTLS", lockMarks: false },
    },
  });
  canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.layer("Система").click();
  await expect(canvas.panel.getByRole("combobox", { name: "Раскладка", exact: true })).toHaveText(
    /Тримап/,
  );
  await expect(canvas.panel.getByRole("combobox", { name: "Протокол", exact: true })).toHaveText(
    /mTLS/,
  );
  await page.screenshot({ path: testInfo.outputPath("container-settings.png") });
  await canvas.panel
    .getByRole("button", { name: "Добавить вложенный контейнер", exact: true })
    .click();
  await expect(canvas.panel.getByText("Уровень 2 из 4")).toBeVisible();
  await canvas.panel
    .getByRole("button", { name: "Добавить вложенный контейнер", exact: true })
    .click();
  await expect(canvas.panel.getByText("Уровень 3 из 4")).toBeVisible();
  await canvas.panel
    .getByRole("button", { name: "Добавить вложенный контейнер", exact: true })
    .click();
  await expect(canvas.panel.getByText("Уровень 4 из 4")).toBeVisible();
  await expect(
    canvas.panel.getByRole("button", { name: "Добавить вложенный контейнер", exact: true }),
  ).toBeDisabled();
});

test("a block exits at its centre and a moved container carries its children", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      {
        name: "Перенос",
        nodes: [
          { ...container("root", "Зона приложения"), width: 320, height: 280 },
          { ...BLOCK, parent: "root" },
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  const block = async () =>
    (await api.storedNodes(project.id, project.pageId)).find((node) => node.id === "block");
  await canvas.dragWorld({ x: 128, y: 132 }, { x: 352, y: 132 });
  await expect.poll(block).toMatchObject({ x: 304, parent: null });
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(block).toMatchObject({ x: 80, parent: "root" });
  await canvas.dragWorld({ x: 150, y: 18 }, { x: 198, y: 50 });
  await expect.poll(block).toMatchObject({ x: 128, y: 132, parent: "root" });
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(block).toMatchObject({ x: 80, y: 100, parent: "root" });
});
