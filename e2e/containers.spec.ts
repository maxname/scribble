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
  await canvas.panel.getByRole("switch", { name: "Вес в подписи", exact: true }).click();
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
      showWeight: true,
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
  await expect(
    canvas.panel.getByRole("switch", { name: "Вес в подписи", exact: true }),
  ).toBeChecked();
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

test("leaving rows keeps the grown container, nested block and unbound line positions", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      {
        name: "Раскладка",
        nodes: [
          { ...container("root", "Система"), width: 120, height: 100 },
          { ...container("a", "Группа A", "root"), x: 30, y: 50, width: 200, height: 200 },
          { ...container("b", "Группа B", "root"), x: 260, y: 50, width: 200, height: 200 },
          { ...BLOCK, x: 60, y: 90, width: 80, height: 40, parent: "a" },
          {
            id: "inner",
            type: "line",
            x1: 50,
            y1: 150,
            x2: 150,
            y2: 150,
            points: [
              { x: 50, y: 150 },
              { x: 100, y: 160 },
              { x: 150, y: 150 },
            ],
          },
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.layer("Система").click();
  const choose = async (value: string) => {
    await canvas.panel.getByRole("combobox", { name: "Раскладка", exact: true }).click();
    await page.getByRole("option", { name: value, exact: true }).click();
  };
  await choose("Ряды");
  await choose("Свободно");
  await expect
    .poll(async () => {
      const nodes = await api.storedNodes(project.id, project.pageId);
      return {
        root: nodes.find((n) => n.id === "root"),
        block: nodes.find((n) => n.id === "block"),
        line: nodes.find((n) => n.id === "inner"),
      };
    })
    .toMatchObject({
      root: { width: 160, height: 176, container: { layout: "free" } },
      block: { x: 46, y: 80 },
      line: { x1: 36, y1: 140, x2: 136, y2: 140 },
    });
  await page.reload();
  await canvas.waitReady();
  await expect
    .poll(async () =>
      (await api.storedNodes(project.id, project.pageId)).find((n) => n.id === "inner"),
    )
    .toMatchObject({ x1: 36, y1: 140 });
});

test("dissolving rows keeps nested descendants and undo restores the parent", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      {
        name: "Раскладка",
        nodes: [
          { ...container("root", "Система"), width: 800, height: 600, container: settings("rows") },
          { ...container("a", "Группа A", "root"), x: 30, y: 50, width: 200, height: 200 },
          { ...container("b", "Группа B", "root"), x: 260, y: 50, width: 200, height: 200 },
          { ...BLOCK, x: 60, y: 90, width: 80, height: 40, parent: "a" },
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.layer("Система").click();
  await canvas.panel.getByRole("button", { name: "Убрать контейнер, оставить блоки" }).click();
  await expect
    .poll(async () => {
      const nodes = await api.storedNodes(project.id, project.pageId);
      return {
        root: nodes.some((n) => n.id === "root"),
        child: nodes.find((n) => n.id === "a"),
        block: nodes.find((n) => n.id === "block"),
      };
    })
    .toMatchObject({
      root: false,
      child: { x: 16, y: 40, parent: null },
      block: { x: 46, y: 80, parent: "a" },
    });
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(async () => (await api.storedNodes(project.id, project.pageId)).find((n) => n.id === "a"))
    .toMatchObject({ parent: "root", x: 30, y: 50 });
});

test("a duplicated block keeps its container while its centre remains inside", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [{ name: "Копии", nodes: [container("root", "Система"), { ...BLOCK, parent: "root" }] }],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.unfoldLayer("Система");
  await canvas.layer("Сервис").click();
  await page.keyboard.press("ControlOrMeta+d");
  await expect
    .poll(async () =>
      (await api.storedNodes(project.id, project.pageId))
        .filter((node) => node.type === "rect")
        .map((node) => node.parent),
    )
    .toEqual(["root", "root"]);
});

test("corner label switch hides an ordinary container caption and persists", async ({
  page,
  createProject,
}, testInfo) => {
  const project = await createProject({
    pages: [{ name: "Метка", nodes: [container("c", "Платформа данных")] }],
  });
  let canvas = await openPage(page, project.id, project.pageId);
  const ink = async () => {
    const point = await canvas.world({ x: 12, y: 8 });
    const shot = await page.screenshot({ clip: { ...point, width: 250, height: 28 } });
    return page.evaluate(async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
      let ink = 0;
      for (let i = 0; i < pixels.length; i += 4)
        if (
          (pixels[i] ?? 255) < 130 &&
          (pixels[i + 1] ?? 255) < 130 &&
          (pixels[i + 2] ?? 255) < 130
        )
          ink++;
      return ink;
    }, shot.toString("base64"));
  };
  await expect.poll(ink).toBeGreaterThan(20);
  await canvas.showSidebar();
  await canvas.layer("Платформа данных").click();
  await canvas.panel.getByRole("switch", { name: "Метка в углу", exact: true }).click();
  await expect.poll(ink).toBe(0);
  canvas = await openPage(page, project.id, project.pageId);
  await expect.poll(ink).toBe(0);
  await canvas.showSidebar();
  await canvas.layer("Платформа данных").click();
  await expect(
    canvas.panel.getByRole("switch", { name: "Метка в углу", exact: true }),
  ).not.toBeChecked();
  await page.screenshot({
    path: testInfo.outputPath("container-corner-label-hidden.png"),
    animations: "disabled",
  });
});
