// Containers: drawn with «Захватить блоки», «В контейнер» (nested when the
// blocks are in one), the panel's settings persisted, layouts stored as laid
// out (a block in a row moves by exactly the drag), rows pulled by their far
// edge and reordered, encrypted boundaries with pills and the zone's chip,
// thumbnails, and older zones and lanes converted on import.
import type { StoredNode } from "./support/api.ts";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

const BLOCK = { id: "block", type: "rect", text: "Сервис", x: 80, y: 96, width: 96, height: 64 };
const settings = (patch: Record<string, unknown> = {}) => ({
  layout: "free",
  treemapWeight: "blocks",
  weight: 1,
  zone: "none",
  encryption: { on: false, protocol: "TLS", lockMarks: true },
  border: "solid",
  cornerLabel: true,
  color: "#7fa0da",
  ownColor: false,
  fill: true,
  ...patch,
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

test("a drawn container takes whole blocks; dissolving and undo keep their data", async ({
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
  await palette.getByRole("button", { name: /^Контейнер для блоков/ }).click();
  await expect(palette).toBeHidden();
  // The panel's «Новый контейнер»: capture is a switch there, on by default.
  const capture = canvas.panel.getByRole("switch", { name: /^Захватить блоки/ });
  await expect(capture).toBeChecked();
  await expect(
    canvas.panel.getByRole("radiogroup", { name: "Цвет контейнера" }).getByRole("radio", {
      name: "Синий",
    }),
  ).toHaveAttribute("aria-checked", "true");
  // While it is drawn: dashed, with its size on the chip.
  const start = await canvas.world({ x: 48, y: 48 });
  const end = await canvas.world({ x: 352, y: 272 });
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await expect(canvas.host).toHaveAttribute("aria-description", /^Контейнер · \d+ × \d+$/);
  await page.mouse.up();
  await expect(canvas.panel.getByRole("textbox", { name: "Название контейнера" })).toHaveValue(
    "Контейнер",
  );
  const getNodes = () => api.storedNodes(project.id, project.pageId);
  await expect
    .poll(async () => {
      const nodes = await getNodes();
      const c = nodes.find((node) => node.type === "container");
      return {
        border: (c?.container as { border?: string } | undefined)?.border,
        parent: nodes.find((node) => node.id === "block")?.parent === c?.id,
        outside: nodes.find((node) => node.id === "outside")?.parent ?? null,
      };
    })
    .toEqual({ border: "solid", parent: true, outside: null });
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
      block: { text: "Сервис", x: 80, y: 96, width: 96, height: 64, parent: null },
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

test("capture can be switched off; «В контейнер» wraps the selection, nested in its container", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      {
        name: "Контейнеры",
        nodes: [BLOCK, { ...BLOCK, id: "second", text: "Очередь", x: 224 }],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  const palette = await canvas.openPalette();
  await palette.getByRole("textbox", { name: "Что вставить" }).fill("Контейнер");
  await palette.getByRole("button", { name: /^Контейнер для блоков/ }).click();
  const capture = canvas.panel.getByRole("switch", { name: /^Захватить блоки/ });
  await capture.click();
  await expect(capture).not.toBeChecked();
  await canvas.dragWorld({ x: 32, y: 32 }, { x: 400, y: 256 });
  const nodes = () => api.storedNodes(project.id, project.pageId);
  await expect
    .poll(async () => {
      const all = await nodes();
      return {
        containers: all.filter((node) => node.type === "container").length,
        parent: all.find((node) => node.id === "block")?.parent ?? null,
      };
    })
    .toEqual({ containers: 1, parent: null });
  // ⌘⌥G on the two blocks: one new container round them.
  await canvas.showSidebar();
  await canvas.layer("Сервис").click();
  await canvas.layer("Очередь").click({ modifiers: ["Shift"] });
  await expect(canvas.panel.getByRole("button", { name: /^В контейнер/ })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Alt+g");
  const name = canvas.panel.getByRole("textbox", { name: "Название контейнера" });
  await expect(name).toHaveValue("Контейнер");
  await name.fill("Внешний");
  await name.press("Enter");
  let outer = "";
  await expect
    .poll(async () => {
      const all = await nodes();
      const parent = all.find((node) => node.id === "block")?.parent;
      outer = typeof parent === "string" ? parent : "";
      return {
        containers: all.filter((node) => node.type === "container").length,
        same: !!parent && all.find((node) => node.id === "second")?.parent === parent,
      };
    })
    .toEqual({ containers: 2, same: true });
  // The blocks are in a container now: «В контейнер» from the panel puts
  // one block into a container inside that one.
  await canvas.unfoldLayer("Внешний");
  await canvas.layer("Сервис").click();
  await canvas.layer("Очередь").click({ modifiers: ["Shift"] });
  await canvas.panel.getByRole("button", { name: /^В контейнер/ }).click();
  await expect
    .poll(async () => {
      const all = await nodes();
      const inner = all.find((node) => node.id === "block")?.parent;
      return {
        containers: all.filter((node) => node.type === "container").length,
        nested: all.find((node) => node.id === inner)?.parent === outer,
      };
    })
    .toEqual({ containers: 3, nested: true });
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(async () => (await nodes()).find((node) => node.id === "block")?.parent)
    .toBe(outer);
});

test("pointing at «В контейнер» previews the container on the canvas and writes nothing", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      {
        name: "Контейнеры",
        nodes: [BLOCK, { ...BLOCK, id: "second", text: "Очередь", x: 224 }],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.layer("Сервис").click();
  await canvas.layer("Очередь").click({ modifiers: ["Shift"] });
  const wrap = canvas.panel.getByRole("button", { name: /^В контейнер/ });
  await expect(wrap).toBeVisible();
  // Round the blocks, with room for the caption above them.
  const area = async () => {
    const world = await canvas.world({ x: 64, y: 40 });
    const end = await canvas.world({ x: 336, y: 176 });
    return { x: world.x, y: world.y, width: end.x - world.x, height: end.y - world.y };
  };
  const clip = await area();
  const before = await page.screenshot({ clip });
  await wrap.hover();
  await expect.poll(async () => (await page.screenshot({ clip })).equals(before)).toBe(false);
  await page.mouse.move(0, 0);
  await expect.poll(async () => (await page.screenshot({ clip })).equals(before)).toBe(true);
  expect((await api.storedNodes(project.id, project.pageId)).map((node) => node.type)).toEqual([
    "rect",
    "rect",
  ]);
});

test("rows, treemap weights, zone, colour and border survive reopening; nesting stops at four", async ({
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
  const segment = (group: string, value: string) =>
    canvas.panel
      .getByRole("group", { name: group, exact: true })
      .getByRole("button", { name: value, exact: true });
  await segment("Раскладка", "Ряды").click();
  await segment("Раскладка", "Тримап").click();
  await segment("Вес", "Вручную").click();
  await canvas.panel.getByRole("switch", { name: /^Вес в подписи/ }).click();
  await canvas.panel.getByRole("combobox", { name: "Зона", exact: true }).click();
  await page.getByRole("option", { name: "DMZ", exact: true }).click();
  await canvas.panel.getByRole("switch", { name: /^Шифрование на входе/ }).click();
  await segment("Протокол", "mTLS").click();
  await canvas.panel.getByRole("switch", { name: /^Замки на пересечениях/ }).click();
  await segment("Линия", "Пунктир").click();
  const getRoot = async () =>
    (await api.storedNodes(project.id, project.pageId)).find((node) => node.id === "root");
  // A zone colours the container until a colour is picked.
  await expect.poll(getRoot).toMatchObject({
    container: {
      layout: "treemap",
      treemapWeight: "manual",
      showWeight: true,
      zone: "dmz",
      color: "#de8a84",
      ownColor: false,
      border: "dashed",
      encryption: { on: true, protocol: "mTLS", lockMarks: false },
    },
  });
  await canvas.panel
    .getByRole("radiogroup", { name: "Цвет контейнера" })
    .getByRole("radio", { name: "Зелёный" })
    .click();
  await expect
    .poll(getRoot)
    .toMatchObject({ container: { color: "#6fb08c", ownColor: true, zone: "dmz" } });
  // The treemap laid its children out in the document.
  await expect
    .poll(async () => {
      const nodes = await api.storedNodes(project.id, project.pageId);
      return nodes.find((node) => node.id === "a")?.x;
    })
    .toBe(16);
  // A child's own weight, set in its panel while its parent goes «Вручную».
  await canvas.unfoldLayer("Система");
  await canvas.layer("API").click();
  const weight = canvas.panel.getByRole("textbox", { name: "Ручной вес контейнера" });
  await weight.fill("5");
  await weight.press("Enter");
  await expect
    .poll(async () =>
      (await api.storedNodes(project.id, project.pageId)).find((node) => node.id === "a"),
    )
    .toMatchObject({ container: { weight: 5 } });
  canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.layer("Система").click();
  await expect(segment("Раскладка", "Тримап")).toHaveAttribute("aria-pressed", "true");
  await expect(segment("Протокол", "mTLS")).toHaveAttribute("aria-pressed", "true");
  await expect(canvas.panel.getByRole("switch", { name: /^Вес в подписи/ })).toBeChecked();
  await page.screenshot({ path: testInfo.outputPath("container-settings.png") });
  const nest = canvas.panel.getByRole("button", { name: "Вложенный контейнер", exact: true });
  // On one line in the panel.
  const box = await nest.boundingBox();
  expect(box?.height).toBeLessThanOrEqual(36);
  for (let level = 2; level <= 4; level++) {
    await nest.click();
    await expect(canvas.panel.getByRole("textbox", { name: "Название контейнера" })).toHaveValue(
      "Контейнер",
    );
  }
  await expect(nest).toBeDisabled();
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
  await canvas.dragWorld({ x: 128, y: 128 }, { x: 352, y: 128 });
  await expect.poll(block).toMatchObject({ x: 304, parent: null });
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(block).toMatchObject({ x: 80, parent: "root" });
  await canvas.dragWorld({ x: 150, y: 18 }, { x: 198, y: 50 });
  await expect.poll(block).toMatchObject({ x: 128, y: 128, parent: "root" });
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(block).toMatchObject({ x: 80, y: 96, parent: "root" });
});

test("rows are stored as laid out: a pulled row moves the next with their blocks, a dragged block lands where dropped", async ({
  page,
  api,
  createProject,
}) => {
  // A table of three lanes of 128 under its 32px title band, edge to edge;
  // a block in the third.
  const row = (n: number): StoredNode => ({
    ...container(`row${n}`, `Ряд ${n}`, "rows"),
    x: 0,
    y: 32 + (n - 1) * 128,
    width: 640,
    height: 128,
  });
  const project = await createProject({
    pages: [
      {
        name: "Ряды",
        nodes: [
          {
            ...container("rows", "Ряды"),
            width: 640,
            height: 416,
            container: settings({ layout: "rows" }),
          },
          row(1),
          row(2),
          row(3),
          { ...BLOCK, x: 192, y: 336, parent: "row3" },
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  const nodes = () => api.storedNodes(project.id, project.pageId);
  const find = async (id: string) => (await nodes()).find((node) => node.id === id);
  // A lane's header column picks the lane.
  const header = await canvas.world({ x: 60, y: 200 });
  await page.mouse.click(header.x, header.y);
  await expect(canvas.panel.getByRole("textbox", { name: "Название контейнера" })).toHaveValue(
    "Ряд 2",
  );
  await canvas.showSidebar();
  await canvas.layer("Ряды").click();
  // Row 1's far edge pulled down to y 272: it is 240 tall, the rest 112 lower.
  await canvas.dragWorld({ x: 300, y: 160 }, { x: 300, y: 272 });
  await expect
    .poll(async () => ({
      row1: (await find("row1"))?.height,
      row3: (await find("row3"))?.y,
      block: (await find("block"))?.y,
      rows: (await find("rows"))?.height,
    }))
    .toEqual({ row1: 240, row3: 400, block: 448, rows: 528 });
  // The block dragged 16px right: stored exactly there, still in its row.
  await canvas.dragWorld({ x: 240, y: 480 }, { x: 256, y: 480 });
  await expect.poll(() => find("block")).toMatchObject({ x: 208, y: 448, parent: "row3" });
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => find("block")).toMatchObject({ x: 192, y: 448 });
  // ↓ on row 1 in the panel: it goes under row 2, its content along.
  await canvas.layer("Ряды").click();
  const list = canvas.panel.getByRole("button", { name: "Ряд 1", exact: true }).locator("..");
  await list.getByRole("button", { name: "Ниже", exact: true }).click();
  await expect
    .poll(async () => ({
      row2: (await find("row2"))?.y,
      row1: (await find("row1"))?.y,
    }))
    .toEqual({ row2: 32, row1: 160 });
});

test("opening a page writes no layout; a treemap tile is never narrower than its blocks", async ({
  page,
  api,
  createProject,
}) => {
  // A treemap stored off its layout (another version laid it out), a wide
  // block in one tile, and a loose block elsewhere on the page.
  const project = await createProject({
    pages: [
      {
        name: "Тримап",
        nodes: [
          {
            ...container("map", "Платформа"),
            width: 400,
            height: 300,
            container: settings({ layout: "treemap" }),
          },
          { ...container("wide", "Ingest", "map"), x: 16, y: 40, width: 200, height: 120 },
          { ...container("small", "BI", "map"), x: 224, y: 40, width: 160, height: 120 },
          { ...BLOCK, id: "long", x: 32, y: 80, width: 480, parent: "wide" },
          { ...BLOCK, id: "loose", x: 800, y: 96 },
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  const find = async (id: string) =>
    (await api.storedNodes(project.id, project.pageId)).find((node) => node.id === id);
  // An edit elsewhere on the page: written, the treemap left as stored.
  await canvas.dragWorld({ x: 848, y: 128 }, { x: 880, y: 128 });
  await expect.poll(() => find("loose")).toMatchObject({ x: 832 });
  expect(await find("wide")).toMatchObject({ x: 16, y: 40, width: 200, height: 120 });
  // An edit in the treemap lays it out, every tile round what it holds.
  await canvas.dragWorld({ x: 300, y: 50 }, { x: 300, y: 70 });
  await expect
    .poll(async () => {
      const wide = await find("wide");
      const long = await find("long");
      const right = (node?: StoredNode) => Number(node?.x) + Number(node?.width);
      return right(wide) - right(long);
    })
    .toBeGreaterThanOrEqual(16);
});

test("an encrypted zone puts protocol pills on crossing lines and counts them on its chip", async ({
  page,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      {
        name: "Зоны",
        nodes: [
          {
            ...container("dmz", "DMZ"),
            width: 320,
            height: 240,
            container: settings({
              zone: "dmz",
              border: "dashed",
              encryption: { on: true, protocol: "TLS", lockMarks: true },
            }),
          },
          { ...BLOCK, id: "nginx", text: "Nginx", x: 96, y: 96, parent: "dmz" },
          { ...BLOCK, id: "api", text: "API", x: 512, y: 96 },
          {
            id: "link",
            type: "line",
            x1: 144,
            y1: 128,
            x2: 560,
            y2: 128,
            startBinding: { nodeId: "nginx", side: "right" },
            endBinding: { nodeId: "api", side: "left" },
            routing: "straight",
          },
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  // Where the line crosses the boundary (y 128), under the protocol: the
  // pill's white body — the canvas there is not pure white.
  const pill = await canvas.world({ x: 320, y: 135 });
  const white = async () => {
    const [r, g, b] = await canvas.pixel(pill);
    return r >= 250 && g >= 250 && b >= 250;
  };
  await expect.poll(white).toBe(true);
  await canvas.showSidebar();
  await canvas.layer("DMZ").click();
  await expect(canvas.host).toHaveAttribute("aria-description", "DMZ · 1 связь пересекает");
  // Counted on the chip only: the panel has no «Пересечения» row.
  await expect(canvas.panel.getByText("DMZ · 1 связь пересекает", { exact: true })).toHaveCount(0);
  await canvas.panel.getByRole("switch", { name: /^Шифрование на входе/ }).click();
  // Nothing selected (its outline would cover the boundary): no pill.
  const empty = await canvas.world({ x: 720, y: 520 });
  await page.mouse.click(empty.x, empty.y);
  await expect(canvas.panel.getByRole("textbox", { name: "Название контейнера" })).toBeHidden();
  await expect.poll(white).toBe(false);
});

test("a sheet's thumbnail shows the containers on it and what they hold", async ({
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      {
        name: "Миниатюра",
        nodes: [
          { id: "sheet", type: "frame", text: "Лист", x: 0, y: 0, width: 800, height: 600 },
          { ...container("c", "Контур", "sheet"), x: 64, y: 64, width: 400, height: 300 },
          { ...BLOCK, x: 128, y: 160, parent: "c" },
        ],
      },
    ],
  });
  await expect
    .poll(async () => (await api.getProject(project.id)).pages[0]?.preview?.frames?.[0]?.shapes)
    .toHaveLength(2);
});

test("older zones and lanes come in as containers", async ({ page, api, createProject }) => {
  // A page as stored before containers (page schema 0): converted on import.
  const project = await createProject({
    pages: [
      {
        name: "Старое",
        nodes: [
          { id: "sheet", type: "frame", text: "Лист", x: 0, y: 0, width: 1200, height: 900 },
          {
            id: "zone",
            type: "zone",
            text: "",
            x: 64,
            y: 64,
            width: 320,
            height: 240,
            parent: "sheet",
            zone: { kind: "dmz" },
          },
          { ...BLOCK, id: "in-zone", x: 128, y: 128, parent: "sheet" },
          {
            id: "lanes",
            type: "lanes",
            text: "",
            x: 64,
            y: 400,
            width: 960,
            height: 256,
            parent: "sheet",
            lanes: {
              items: [
                { id: "a", title: "Клиент", size: 128 },
                { id: "b", title: "Оплата", subtitle: "команда", size: 128 },
              ],
            },
          },
          { ...BLOCK, id: "in-lane", x: 400, y: 560, parent: "sheet" },
        ],
      },
    ],
  });
  const nodes = await api.storedNodes(project.id, project.pageId);
  const zone = nodes.find((node) => node.id === "zone");
  expect(zone).toMatchObject({
    type: "container",
    text: "DMZ",
    container: { zone: "dmz", encryption: { on: true }, border: "dashed" },
  });
  expect(nodes.find((node) => node.id === "in-zone")?.parent).toBe("zone");
  expect(nodes.find((node) => node.id === "lanes")).toMatchObject({
    type: "container",
    container: { layout: "rows" },
  });
  const lane = nodes.find((node) => node.text === "Оплата · команда");
  expect(lane).toMatchObject({ type: "container", parent: "lanes" });
  expect(nodes.find((node) => node.id === "in-lane")?.parent).toBe(lane?.id);
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.unfoldLayer("Лист");
  await expect(canvas.layer("DMZ")).toBeVisible();
  await expect(canvas.layer("Дорожки")).toBeVisible();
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

test("the corner label switch hides a container's caption and persists", async ({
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
      // The caption is in its colour's deep tone (dark blue here).
      for (let i = 0; i < pixels.length; i += 4)
        if ((pixels[i] ?? 255) + (pixels[i + 1] ?? 255) + (pixels[i + 2] ?? 255) < 360) ink++;
      return ink;
    }, shot.toString("base64"));
  };
  await expect.poll(ink).toBeGreaterThan(20);
  await canvas.showSidebar();
  await canvas.layer("Платформа данных").click();
  await canvas.panel.getByRole("switch", { name: /^Метка в углу/ }).click();
  await expect.poll(ink).toBe(0);
  canvas = await openPage(page, project.id, project.pageId);
  await expect.poll(ink).toBe(0);
  await canvas.showSidebar();
  await canvas.layer("Платформа данных").click();
  await expect(canvas.panel.getByRole("switch", { name: /^Метка в углу/ })).not.toBeChecked();
  await page.screenshot({
    path: testInfo.outputPath("container-corner-label-hidden.png"),
    animations: "disabled",
  });
});
