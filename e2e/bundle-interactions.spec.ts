// Edge bundles (the design's 6.1–6.5): membership lives on the lines (each
// names the block its bundle gathers at), the block keeps the settings.
// Selecting a bundle and one of its links, taking a link out and putting it
// back, B on lines sharing a block at either end, the hint, «Собирать
// автоматически», «Разобрать пучок» with undo, the trunk's grip, the PNG,
// and a bundle of an older page converted on import.
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import type { StoredNode } from "./support/api.ts";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

// Server copies are written a moment after the edit.
const STORED = { timeout: 15_000 };

const SETTINGS = { groupBy: "contour", elbow: "rounded", radius: 10, autoCollect: false };

// «Источник» with links a, b, c to three targets on its right, all in its
// bundle (as this version stores them).
function fixture(mode = "metro", settings: Record<string, unknown> = {}): StoredNode[] {
  return [
    {
      id: "source",
      type: "rect",
      text: "Источник",
      x: 100,
      y: 200,
      width: 160,
      height: 96,
      bundle: { mode, ...SETTINGS, ...settings },
    },
    ...[64, 224, 384].map((y, i) => ({
      id: `t${i}`,
      type: "rect",
      text: `Цель ${i + 1}`,
      x: 600,
      y,
      width: 160,
      height: 96,
    })),
    ...["a", "b", "c"].map((id, i) => ({
      id,
      type: "line",
      text: `Связь ${id}`,
      x1: 260,
      y1: 248,
      x2: 600,
      y2: 112 + i * 160,
      startBinding: { nodeId: "source", side: null },
      endBinding: { nodeId: `t${i}`, side: null },
      bundle: "source",
    })),
  ];
}
const memberIds = (nodes: StoredNode[], block = "source") =>
  nodes
    .filter((node) => node.bundle === block)
    .map((node) => node.id)
    .sort();
const settingsOf = (nodes: StoredNode[], id = "source") =>
  (nodes.find((node) => node.id === id)?.bundle ?? null) as Record<string, unknown> | null;

// A PNG download's alpha-inked pixels in a box (x, y, width, height).
async function inkIn(page: Page, path: string, box: [number, number, number, number]) {
  const bytes = await readFile(path);
  return page.evaluate(
    async ({ base64, box }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      ctx.drawImage(image, 0, 0);
      const [x, y, width, height] = box;
      const pixels = ctx.getImageData(x, y, width, Math.min(height, image.height)).data;
      let ink = 0;
      for (let i = 3; i < pixels.length; i += 4) if ((pixels[i] ?? 0) > 100) ink++;
      return ink;
    },
    { base64: bytes.toString("base64"), box },
  );
}

// The page as a PNG at 1×: the scale picked in the export dialog, then ⇧⌘E.
async function savePng(page: Page) {
  await page
    .getByRole("toolbar", { name: "Панель холста" })
    .getByRole("button", { name: "Экспорт", exact: true })
    .click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Экспорт «" });
  await dialog.getByRole("button", { name: /Изображения PNG/ }).click();
  await dialog.getByRole("button", { name: "1×", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.keyboard.press("ControlOrMeta+Shift+E"),
  ]);
  return download.path();
}

test("the first click picks the whole bundle, the second the nearest 5px metro lane", async ({
  page,
  createProject,
}) => {
  const project = await createProject({ pages: [{ name: "Метро", nodes: fixture() }] });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  const at = await canvas.world({ x: 290, y: 243 });
  await page.mouse.click(at.x, at.y);
  // The outline: the bundle's folder is what is selected.
  await expect(canvas.layer("Пучок · Источник")).toHaveAttribute("aria-pressed", "true");
  await expect(canvas.layer("Связь a")).toHaveAttribute("aria-pressed", "false");
  // Its chip names it (the canvas host reads it out).
  await expect(canvas.host).toHaveAttribute("aria-description", "Пучок · 3 связи · метро");
  await expect(canvas.panel.getByRole("button", { name: "Разобрать пучок" })).toBeVisible();
  await page.mouse.click(at.x, at.y);
  await expect(canvas.layer("Связь a")).toHaveAttribute("aria-pressed", "true");
  await expect(canvas.layer("Связь b")).toHaveAttribute("aria-pressed", "false");
  await expect(canvas.layer("Связь c")).toHaveAttribute("aria-pressed", "false");
  await expect(canvas.panel.getByText("1 из 3")).toBeVisible();
  await canvas.panel.getByRole("button", { name: "Выделить весь пучок" }).click();
  await expect(canvas.layer("Пучок · Источник")).toHaveAttribute("aria-pressed", "true");
  // Esc lets go of the bundle: the next click picks it whole again. (The
  // pointer leaves the panel's button first: Esc would close its tooltip.)
  await page.mouse.move(at.x, at.y);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Escape");
  await page.mouse.click(at.x, at.y);
  await expect(canvas.layer("Пучок · Источник")).toHaveAttribute("aria-pressed", "true");
});

test("a link's end pulled off leaves the bundle and attaches where it is dropped, in one undo step", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({ pages: [{ name: "Метро", nodes: fixture() }] });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  const stored = () => api.storedNodes(project.id, project.pageId);
  const a = async () => (await stored()).find((node) => node.id === "a");
  // Onto «Цель 2»: out of the bundle, attached there.
  await canvas.unfoldLines();
  await canvas.layer("Связь a").click();
  await canvas.dragWorld({ x: 600, y: 112 }, { x: 680, y: 272 });
  await expect.poll(async () => memberIds(await stored()), STORED).toEqual(["b", "c"]);
  await expect.poll(a, STORED).toMatchObject({ endBinding: { nodeId: "t1" } });
  expect((await a())?.bundle).toBeUndefined();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => memberIds(await stored()), STORED).toEqual(["a", "b", "c"]);
  await expect.poll(a, STORED).toMatchObject({ endBinding: { nodeId: "t0" } });
});

test("a line's end dropped on the trunk puts the line in the bundle, its end where it was", async ({
  page,
  api,
  createProject,
}) => {
  // «d» from the block to a fourth target level with its middle, in no bundle.
  const nodes: StoredNode[] = [
    ...fixture(),
    { id: "t3", type: "rect", text: "Цель 4", x: 800, y: 200, width: 160, height: 96 },
    {
      id: "d",
      type: "line",
      text: "Связь d",
      x1: 260,
      y1: 248,
      x2: 800,
      y2: 248,
      startBinding: { nodeId: "source", side: null },
      endBinding: { nodeId: "t3", side: null },
    },
  ];
  const project = await createProject({ pages: [{ name: "Обратно", nodes }] });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  // Picked on the canvas (the layer row would scroll its far end into view),
  // between «Цель 2» and «Цель 4» where only «d» runs.
  const on = await canvas.world({ x: 780, y: 248 });
  await page.mouse.click(on.x, on.y);
  await canvas.dragWorld({ x: 800, y: 248 }, { x: 290, y: 243 });
  const stored = () => api.storedNodes(project.id, project.pageId);
  await expect.poll(async () => memberIds(await stored()), STORED).toEqual(["a", "b", "c", "d"]);
  await expect
    .poll(async () => (await stored()).find((node) => node.id === "d"), STORED)
    .toMatchObject({ startBinding: { nodeId: "source" }, endBinding: { nodeId: "t3" } });
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => memberIds(await stored()), STORED).toEqual(["a", "b", "c"]);
});

test("«Вынуть из пучка» takes one link out; one left, the bundle takes itself apart", async ({
  page,
  api,
  createProject,
}) => {
  const nodes = fixture("metro").filter((node) => node.id !== "c" && node.id !== "t2");
  const project = await createProject({ pages: [{ name: "Два", nodes }] });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.unfoldLines();
  await canvas.layer("Связь a").click();
  await expect(canvas.panel.getByText("1 из 2")).toBeVisible();
  // From the mini bar over the link.
  const bar = page.getByRole("toolbar", { name: "Действия со связью в пучке" });
  await expect(bar.getByText("Источник → Цель 1")).toBeVisible();
  await bar.getByRole("button", { name: "Вынуть из пучка" }).click();
  const stored = () => api.storedNodes(project.id, project.pageId);
  await expect.poll(async () => memberIds(await stored()), STORED).toEqual([]);
  await expect.poll(async () => settingsOf(await stored()), STORED).toBeNull();
});

test("«Разобрать пучок» gives each link its own route back, and undoes as one step", async ({
  page,
  api,
  createProject,
}) => {
  const original = fixture("bus");
  const project = await createProject({ pages: [{ name: "Шина", nodes: original }] });
  const canvas = await openPage(page, project.id, project.pageId);
  const at = await canvas.world({ x: 290, y: 248 });
  await page.mouse.click(at.x, at.y);
  await expect(canvas.host).toHaveAttribute("aria-description", "Пучок · 3 связи · шина");
  await canvas.panel.getByRole("button", { name: "Разобрать пучок" }).click();
  const stored = () => api.storedNodes(project.id, project.pageId);
  await expect.poll(async () => memberIds(await stored()), STORED).toEqual([]);
  await expect.poll(async () => settingsOf(await stored()), STORED).toBeNull();
  for (const id of ["a", "b", "c"]) {
    const { bundle: _bundle, ...own } = original.find((node) => node.id === id) as StoredNode;
    await expect
      .poll(async () => (await stored()).find((node) => node.id === id))
      .toMatchObject(own);
  }
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => memberIds(await stored()), STORED).toEqual(["a", "b", "c"]);
  await expect.poll(async () => settingsOf(await stored())?.mode, STORED).toBe("bus");
});

test("B gathers lines sharing their target into an incoming bundle", async ({
  page,
  api,
  createProject,
}) => {
  const block = (id: string, text: string, x: number, y: number): StoredNode => ({
    id,
    type: "rect",
    text,
    x,
    y,
    width: 160,
    height: 96,
  });
  const into = (id: string, from: string, y: number): StoredNode => ({
    id,
    type: "line",
    text: `Связь ${id}`,
    x1: 260,
    y1: y,
    x2: 600,
    y2: 248,
    startBinding: { nodeId: from, side: null },
    endBinding: { nodeId: "store", side: null },
  });
  const project = await createProject({
    pages: [
      {
        name: "Входящие",
        nodes: [
          block("store", "Хранилище", 600, 200),
          block("first", "Первый", 100, 0),
          block("second", "Второй", 100, 400),
          block("third", "Третий", 100, 800),
          into("p", "first", 48),
          into("q", "second", 448),
          into("r", "third", 848),
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.unfoldLines();
  await canvas.layer("Связь p").click();
  await canvas.layer("Связь q").click({ modifiers: ["Shift"] });
  await expect(canvas.panel.getByText("2 · в Хранилище")).toBeVisible();
  await page.keyboard.press("b");
  const stored = () => api.storedNodes(project.id, project.pageId);
  await expect.poll(async () => memberIds(await stored(), "store"), STORED).toEqual(["p", "q"]);
  await expect.poll(async () => settingsOf(await stored(), "store")?.mode, STORED).toBe("bus");
  // The bundle is selected: its view from the panel.
  await canvas.panel
    .getByRole("button", { name: "Каждая связь своей линией, параллельно" })
    .click();
  await expect.poll(async () => settingsOf(await stored(), "store")?.mode, STORED).toBe("metro");
  // B on the third: it joins the bundle there, whose view stays.
  await canvas.layer("Связь r").click();
  await page.keyboard.press("b");
  await expect
    .poll(async () => memberIds(await stored(), "store"), STORED)
    .toEqual(["p", "q", "r"]);
  expect(settingsOf(await stored(), "store")?.mode).toBe("metro");
});

test("lines that share no block are not gathered, and say why", async ({
  page,
  api,
  createProject,
}) => {
  const nodes = fixture("bus").map((node) => {
    const { bundle: _bundle, ...rest } = node;
    return rest;
  });
  // A line between two targets: no block shared with a.
  nodes.push({
    id: "x",
    type: "line",
    text: "Связь x",
    x1: 680,
    y1: 160,
    x2: 680,
    y2: 224,
    startBinding: { nodeId: "t0", side: null },
    endBinding: { nodeId: "t1", side: null },
  });
  const project = await createProject({ pages: [{ name: "Врозь", nodes }] });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.unfoldLines();
  await canvas.layer("Связь c").click();
  await canvas.layer("Связь x").click({ modifiers: ["Shift"] });
  await expect(canvas.panel.getByText("Нельзя: у связей нет общего блока")).toBeVisible();
  await expect(canvas.panel.getByRole("button", { name: /Собрать в пучок/ })).toBeDisabled();
  await page.keyboard.press("b");
  await expect(page.getByText("Собрать в пучок нельзя: у связей нет общего блока")).toBeVisible();
  expect(memberIds(await api.storedNodes(project.id, project.pageId))).toEqual([]);
});

test("a new line from a block whose bundle collects automatically joins it", async ({
  page,
  api,
  createProject,
}) => {
  const nodes = [
    ...fixture("bus", { autoCollect: true }),
    { id: "t3", type: "rect", text: "Цель 4", x: 600, y: 544, width: 160, height: 96 },
  ];
  const project = await createProject({ pages: [{ name: "Сам", nodes }] });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.tool("Линия").click();
  await canvas.dragWorld({ x: 180, y: 248 }, { x: 680, y: 592 });
  const stored = () => api.storedNodes(project.id, project.pageId);
  await expect
    .poll(async () => (await stored()).filter((node) => node.bundle === "source").length, STORED)
    .toBe(4);
});

test("the trunk's grip moves only the route, on the grid, persists, and undoes as one step", async ({
  page,
  api,
  createProject,
}) => {
  for (const mode of ["bus", "metro"]) {
    const original = fixture(mode);
    const project = await createProject({
      pages: [{ name: `Магистраль ${mode}`, nodes: original }],
    });
    let canvas = await openPage(page, project.id, project.pageId);
    const trunk = await canvas.world({ x: 290, y: mode === "metro" ? 243 : 248 });
    await page.mouse.click(trunk.x, trunk.y);
    const grip = page.getByRole("button", { name: "Переместить ствол пучка", exact: true });
    await expect(grip).toBeVisible();
    const box = await grip.boundingBox();
    if (!box) throw new Error("missing trunk grip");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 62, box.y + box.height / 2 + 50, { steps: 8 });
    await page.mouse.up();
    const stored = () => api.storedNodes(project.id, project.pageId);
    const offset = async () => settingsOf(await stored())?.offset;
    await expect.poll(offset, STORED).toEqual({ x: 64, y: 48 });
    for (const node of original) {
      const { bundle: _bundle, ...unchanged } = node;
      await expect
        .poll(async () => (await stored()).find((candidate) => candidate.id === node.id))
        .toMatchObject(unchanged);
    }
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(offset, STORED).toBeUndefined();
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect.poll(offset, STORED).toEqual({ x: 64, y: 48 });
    canvas = await openPage(page, project.id, project.pageId);
    // The middle lane/spine moved down to y 296; nothing selected, to see
    // the strokes rather than the selection's outline.
    const moved = await canvas.world({ x: 340, y: 296 });
    await expect.poll(async () => (await canvas.pixel(moved))[0]).toBeLessThan(180);
    // In the PNG too (the box round the moved stem, away from the blocks).
    expect(await inkIn(page, await savePng(page), [235, 228, 12, 12])).toBeGreaterThan(10);
  }
});

test("a bus exports its trunk once, as the canvas draws it", async ({ page, createProject }) => {
  const project = await createProject({ pages: [{ name: "Шина", nodes: fixture("bus") }] });
  await openPage(page, project.id, project.pageId);
  // This strip lies strictly between the block and every target or tap.
  expect(await inkIn(page, await savePng(page), [185, 0, 10, 4000])).toBeGreaterThan(10);
});

test("read-only viewers cannot move a bundle trunk", async ({ api, createProject, asUser }) => {
  const project = await createProject({
    members: { viewer: "viewer" },
    pages: [{ name: "Шина", nodes: fixture("bus") }],
  });
  const viewer = await asUser("viewer");
  const canvas = await openPage(viewer, project.id, project.pageId);
  const trunk = await canvas.world({ x: 290, y: 248 });
  await viewer.mouse.click(trunk.x, trunk.y);
  await expect(
    viewer.getByRole("button", { name: "Переместить ствол пучка", exact: true }),
  ).toBeHidden();
  const before = await api.storedNodes(project.id, project.pageId);
  await canvas.dragWorld({ x: 324, y: 224 }, { x: 388, y: 272 });
  expect(await api.storedNodes(project.id, project.pageId)).toEqual(before);
});

// Three crossing links out of a block (curved, bent across each other).
const crossing = (id: string, name: string, x: number): StoredNode[] => [
  { id, type: "rect", text: name, x, y: 200, width: 100, height: 96 },
  ...[64, 224, 384].map((y, i) => ({
    id: `${id}-target${i}`,
    type: "rect",
    text: "Цель",
    x: x + 500,
    y,
    width: 96,
    height: 64,
  })),
  ...[0, 1, 2].map((i) => ({
    id: `${id}-line${i}`,
    type: "line",
    x1: x + 100,
    y1: 248,
    x2: x + 500,
    y2: 96 + i * 160,
    startBinding: { nodeId: id, side: "right" },
    endBinding: { nodeId: `${id}-target${i}`, side: "left" },
    style: { routing: "curved" },
    points:
      i < 2
        ? [
            { x: x + 150, y: i === 0 ? 400 : 100 },
            { x: x + 350, y: i === 0 ? 100 : 400 },
          ]
        : [],
  })),
];

test("the hint shows by a visible block with crossing links, follows the canvas, and closes for good", async ({
  page,
  api,
  createProject,
}, testInfo) => {
  const project = await createProject({
    pages: [
      {
        name: "Подсказки",
        nodes: [...crossing("hidden", "Скрытый", -1800), ...crossing("visible", "Видимый", 100)],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  const hint = page.getByRole("status").filter({ hasText: "Видимый" });
  await expect(hint).toContainText("3 связи из Видимый — собрать в пучок?");
  const before = await hint.boundingBox();
  // Panned, it stays by its block.
  await page.mouse.move(400, 400);
  await page.mouse.wheel(0, 64);
  await expect
    .poll(async () => ((await hint.boundingBox())?.y ?? 0) - (before?.y ?? 0))
    .toBeLessThan(-32);
  await page.screenshot({ path: testInfo.outputPath("bundle-hint.png") });
  await hint.getByRole("button", { name: "Больше не предлагать для этого блока" }).click();
  await expect(hint).toBeHidden();
  await expect
    .poll(
      async () => settingsOf(await api.storedNodes(project.id, project.pageId), "visible")?.hintOff,
      STORED,
    )
    .toBe(true);
  await canvas.waitReady();
});

test("the hint's «Собрать» gathers the block's links in a bus", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [{ name: "Собрать", nodes: crossing("visible", "Видимый", 100) }],
  });
  await openPage(page, project.id, project.pageId);
  const hint = page.getByRole("status").filter({ hasText: "Видимый" });
  await hint.getByRole("button", { name: "Собрать" }).click();
  await expect(hint).toBeHidden();
  const stored = () => api.storedNodes(project.id, project.pageId);
  await expect
    .poll(async () => memberIds(await stored(), "visible"), STORED)
    .toEqual(["visible-line0", "visible-line1", "visible-line2"]);
  await expect.poll(async () => settingsOf(await stored(), "visible")?.mode, STORED).toBe("bus");
});

// Converted on import (a v1 file: page schema 0, shared/page-bundles.ts —
// once the step is in PAGE_MIGRATIONS): an older page's bundle setting on
// the block, without a list, takes every link on the block.
test("an older page's bundle comes in converted: its links on their lines", async ({
  page,
  api,
  createProject,
}) => {
  const old = fixture("tree").map((node) => {
    const { bundle: _bundle, ...rest } = node;
    return node.id === "source" ? { ...rest, bundle: { mode: "tree", groupBy: "contour" } } : rest;
  });
  const project = await createProject({ pages: [{ name: "Старая", nodes: old }] });
  const stored = await api.storedNodes(project.id, project.pageId);
  expect(memberIds(stored)).toEqual(["a", "b", "c"]);
  expect(settingsOf(stored)).toMatchObject({ mode: "bus", elbow: "sharp", autoCollect: true });
  const canvas = await openPage(page, project.id, project.pageId);
  const at = await canvas.world({ x: 290, y: 248 });
  await page.mouse.click(at.x, at.y);
  await expect(canvas.host).toHaveAttribute("aria-description", "Пучок · 3 связи · шина");
});

// No control in the panel spills over its box (the segments' words fit).
async function overflowing(page: Page) {
  return page
    .getByRole("complementary", { name: "Свойства" })
    .evaluate((panel) =>
      [...panel.querySelectorAll<HTMLElement>("[aria-pressed], button, [role=radio]")]
        .filter((el) => el.offsetWidth > 0 && el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.textContent?.trim() ?? ""),
    );
}

test("a bundle's panel: Нет / Шина / Метро, a bus's elbows, a metro's groups and weights, nothing of the line's own", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({ pages: [{ name: "Панель", nodes: fixture("bus") }] });
  const canvas = await openPage(page, project.id, project.pageId);
  const at = await canvas.world({ x: 290, y: 248 });
  await page.mouse.click(at.x, at.y);
  const panel = canvas.panel;
  await expect(panel.getByText("Шина · Источник → 3 цели")).toBeVisible();
  await expect(panel.getByText("3 связи из")).toBeVisible();
  // Neither grouping nor the line's own sections.
  await expect(panel.getByRole("button", { name: /Сгруппировать/ })).toHaveCount(0);
  await expect(panel.getByText("Тип связи")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Плавные отводы" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await overflowing(page)).toEqual([]);
  const stored = () => api.storedNodes(project.id, project.pageId);
  await panel.getByRole("button", { name: "Острые отводы" }).click();
  await expect.poll(async () => settingsOf(await stored())?.elbow, STORED).toBe("sharp");
  // Metro: groups as a list and «Толщина по числу связей».
  await panel.getByRole("button", { name: "Каждая связь своей линией, параллельно" }).click();
  await expect.poll(async () => settingsOf(await stored())?.mode, STORED).toBe("metro");
  await expect(panel.getByRole("combobox", { name: "Группы" })).toContainText("По контурам");
  await panel.getByRole("switch", { name: "Толщина по числу связей" }).click();
  await expect.poll(async () => settingsOf(await stored())?.weighted, STORED).toBe(true);
  expect(await overflowing(page)).toEqual([]);
  // «Нет»: the bundle is taken apart.
  await panel.getByRole("button", { name: "Нет — каждая связь своей дорогой" }).click();
  await expect.poll(async () => memberIds(await stored()), STORED).toEqual([]);
});

test("«Вести по пучку» off keeps the link in its bundle on its own route, on again it follows", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({ pages: [{ name: "Своя дорога", nodes: fixture() }] });
  const canvas = await openPage(page, project.id, project.pageId);
  const at = await canvas.world({ x: 290, y: 243 });
  await page.mouse.click(at.x, at.y);
  await page.mouse.click(at.x, at.y);
  await expect(canvas.panel.getByText("Связь в пучке")).toBeVisible();
  const follow = canvas.panel.getByRole("switch", { name: /^Вести по пучку/ });
  await expect(follow).toBeChecked();
  await follow.click();
  const stored = () => api.storedNodes(project.id, project.pageId);
  const link = async () => (await stored()).find((node) => node.id === "a");
  await expect.poll(async () => (await link())?.bundleFree, STORED).toBe(true);
  expect(memberIds(await stored())).toEqual(["a", "b", "c"]);
  await expect(follow).not.toBeChecked();
  await follow.click();
  await expect.poll(async () => (await link())?.bundleFree, STORED).toBeUndefined();
});

test("lines to gather: «Связи» with «Линия» and «Собрать в пучок», «Линия ▾» in their bar", async ({
  page,
  api,
  createProject,
}) => {
  const loose = fixture().map((node) => {
    const { bundle: _bundle, ...rest } = node;
    return rest as StoredNode;
  });
  const project = await createProject({ pages: [{ name: "Связи", nodes: loose }] });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.unfoldLines();
  await canvas.layer("Связь a").click();
  await canvas.layer("Связь b").click({ modifiers: ["Shift"] });
  await canvas.layer("Связь c").click({ modifiers: ["Shift"] });
  await expect(canvas.panel.getByText("Выбрано 3 · все из Источник")).toBeVisible();
  await expect(canvas.panel.getByText("Тип связи")).toHaveCount(0);
  await expect(canvas.panel.getByRole("button", { name: /Сгруппировать/ })).toHaveCount(0);
  expect(await overflowing(page)).toEqual([]);
  const bar = page.getByRole("toolbar", { name: "Действия со связями" });
  await bar.getByRole("button", { name: /Линия/ }).click();
  await page.getByRole("menuitemradio", { name: "Ломаная" }).click();
  const stored = () => api.storedNodes(project.id, project.pageId);
  await expect
    .poll(
      async () =>
        (await stored())
          .filter((node) => node.type === "line")
          .map((node) => (node as { routing?: string }).routing),
      STORED,
    )
    .toEqual(["orthogonal", "orthogonal", "orthogonal"]);
  await canvas.panel.getByRole("button", { name: /Собрать в пучок/ }).click();
  await expect.poll(async () => memberIds(await stored()), STORED).toEqual(["a", "b", "c"]);
});
