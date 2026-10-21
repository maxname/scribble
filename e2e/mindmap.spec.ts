// A mind map's own settings and «Ветку → блоки на схеме» (stage 6, screens
// 2.7–2.8): «Цвет по веткам» and «Скруглённые ветки» are stored with the
// map; the picked branch becomes blocks and lines on the map's frame beside
// it — one undo step, the map unchanged; with nothing picked the action is
// off and says why.

import { layoutMindmap, mindPlusButtons, parseMindmap } from "../src/canvas/mindmap.ts";
import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { expect, type ProjectOptions, type TestProject, test } from "./support/fixtures.ts";

// Server copies are written a moment after the edit.
const STORED = { timeout: 15_000 };

const MIND = {
  root: {
    id: "root",
    text: "Платформа данных",
    children: [
      {
        id: "load",
        text: "Загрузка",
        children: [
          { id: "airflow", text: "Airflow", children: [] },
          { id: "kafka", text: "Kafka CDC", children: [] },
          { id: "checks", text: "Проверки", children: [] },
        ],
      },
      { id: "store", text: "Хранилище", children: [] },
    ],
  },
};
const AT = { x: 32, y: 48 };
const laid = layoutMindmap(parseMindmap(MIND), AT);
const FRAME = { x: 0, y: 0, width: AT.x + laid.width + 64, height: AT.y + laid.height + 64 };

const NODES = [
  { id: "frame", type: "frame", ...FRAME, text: "Карта работ" },
  {
    id: "map",
    type: "mindmap",
    parent: "frame",
    ...AT,
    width: laid.width,
    height: laid.height,
    mindmap: MIND,
    text: "Карта мыслей",
  },
];

type Stored = StoredNode & {
  mindmap?: { colorByBranch?: boolean; roundedBranches?: boolean; root: unknown };
  parent?: string;
  startBinding?: { nodeId: string };
  endBinding?: { nodeId: string };
};

async function openMap(
  page: import("@playwright/test").Page,
  createProject: (options?: ProjectOptions) => Promise<TestProject>,
) {
  const project = await createProject({ pages: [{ name: "Карта", nodes: NODES }] });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  // Frames start folded in «Структура страницы».
  await canvas.unfoldLayer("Карта работ");
  return { project, canvas };
}

const stored = async (
  api: { storedNodes(projectId: string, pageId: string): Promise<StoredNode[]> },
  project: { id: string; pageId: string },
) => (await api.storedNodes(project.id, project.pageId)) as Stored[];

const toBlocks = (canvas: CanvasPage) =>
  canvas.panel.getByRole("button", { name: "Ветку → блоки на схеме", exact: true });

test("«Цвет по веткам» and «Скруглённые ветки» are stored with the map", async ({
  page,
  api,
  createProject,
}) => {
  const { project, canvas } = await openMap(page, createProject);
  await canvas.layer("Карта мыслей").click();
  const map = async () => (await stored(api, project)).find((node) => node.id === "map")?.mindmap;

  const colors = canvas.panel.getByRole("switch", { name: /^Цвет по веткам/ });
  await expect(colors).toBeChecked();
  await colors.click();
  await expect(colors).not.toBeChecked();
  await expect.poll(async () => (await map())?.colorByBranch, STORED).toBe(false);

  const rounded = canvas.panel.getByRole("switch", { name: /^Скруглённые ветки/ });
  await expect(rounded).toBeChecked();
  await rounded.click();
  await expect.poll(async () => (await map())?.roundedBranches, STORED).toBe(false);
  // The tree itself stays as it was.
  expect(parseMindmap(await map()).root).toEqual(parseMindmap(MIND).root);

  // One undo step each: back to rounded, then to colours (the defaults are
  // not stored).
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await map())?.roundedBranches, STORED).not.toBe(false);
  expect((await map())?.colorByBranch).toBe(false);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await map())?.colorByBranch, STORED).not.toBe(false);
});

// The view as the editor last reported it (into the remembered outline,
// 300 ms after it settles), once two reads agree: entering a map or picking
// a node may bring it into view.
async function settledCamera(page: import("@playwright/test").Page, pageId: string) {
  const read = () =>
    page.evaluate((id) => {
      const stored = JSON.parse(localStorage.getItem("scribble-outline") ?? "{}");
      return JSON.stringify(stored?.state?.views?.[id] ?? null);
    }, pageId);
  let last = "";
  await expect
    .poll(
      async () => {
        const now = await read();
        const settled = now === last && now !== "null";
        last = now;
        return settled;
      },
      { intervals: [400], timeout: 10_000 },
    )
    .toBe(true);
  return JSON.parse(last) as { x: number; y: number; zoom: number };
}

// The map as stored, and a point of its layout (world px) on screen.
async function onMap(
  page: import("@playwright/test").Page,
  canvas: CanvasPage,
  project: { id: string; pageId: string },
  root: unknown,
) {
  const camera = await settledCamera(page, project.pageId);
  const box = await canvas.host.boundingBox();
  if (!box) throw new Error("no canvas");
  const layout = layoutMindmap(parseMindmap(root), AT);
  const plus = (id: string, kind: "child" | "sibling") => {
    const node = layout.nodes.find((n) => n.node.id === id);
    const at = node && mindPlusButtons(node).find((b) => b.kind === kind)?.at;
    if (!at) throw new Error(`no «+» ${kind} on ${id}`);
    return { x: box.x + camera.x + at.x * camera.zoom, y: box.y + camera.y + at.y * camera.zoom };
  };
  return { plus };
}

test("a picked node's «+» add a child and a sibling, typed in a ringed field", async ({
  page,
  api,
  createProject,
}) => {
  const { project, canvas } = await openMap(page, createProject);
  const map = async () =>
    parseMindmap((await stored(api, project)).find((node) => node.id === "map")?.mindmap);
  await canvas.layer("Карта мыслей").click();
  await page.keyboard.press("Enter");
  await expect(canvas.crumbs).toBeVisible();
  await canvas.layer("Загрузка").click();

  // The filled «+» past the branch: a child, its words typed at once in a
  // white field with the selection ring (2.8).
  let at = (await onMap(page, canvas, project, MIND)).plus("load", "child");
  await page.mouse.click(at.x, at.y);
  const field = page.getByRole("textbox", { name: "Текст узла" });
  await expect(field).toBeFocused();
  await expect(field).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(field).toHaveCSS("border-top-style", "solid");
  await expect(field).not.toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await field.fill("Kafka Connect");
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await map()).root.children[0]?.children.map((child) => child.text), STORED)
    .toEqual(["Airflow", "Kafka CDC", "Проверки", "Kafka Connect"]);

  // The outlined «+» under it: a sibling after it.
  await canvas.layer("Загрузка").click();
  at = (await onMap(page, canvas, project, (await map()) as unknown)).plus("load", "sibling");
  await page.mouse.click(at.x, at.y);
  await expect(field).toBeFocused();
  await field.fill("Качество");
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await map()).root.children.map((child) => child.text), STORED)
    .toEqual(["Загрузка", "Качество", "Хранилище"]);
});

test("a node's marks: progress by any percent, eight branch colours", async ({
  page,
  api,
  createProject,
}) => {
  const { project, canvas } = await openMap(page, createProject);
  const load = async () =>
    parseMindmap((await stored(api, project)).find((node) => node.id === "map")?.mindmap).root
      .children[0];
  await canvas.layer("Карта мыслей").click();
  await page.keyboard.press("Enter");
  await canvas.layer("Загрузка").click();

  // «Прогресс»: a slider, any whole percent (one undo step for the drag).
  const progress = canvas.panel.getByRole("slider", { name: "Прогресс" });
  await progress.focus();
  for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowRight");
  await expect(canvas.panel.getByText("40%", { exact: true })).toBeVisible();
  await expect.poll(async () => (await load())?.progress, STORED).toBe(40);

  // «Цвет ветки — все потомки»: eight swatches in one row, the worn one
  // pressed; red is new.
  const colors = canvas.panel.getByRole("group", { name: "Цвет ветки — все потомки" });
  const swatches = colors.getByRole("button");
  await expect(swatches).toHaveCount(8);
  const tops = await swatches.evaluateAll((items) =>
    items.map((item) => Math.round(item.getBoundingClientRect().top)),
  );
  expect(new Set(tops).size).toBe(1);
  await colors.getByRole("button", { name: "Красный", exact: true }).click();
  await expect.poll(async () => (await load())?.color, STORED).toBe("red");
  await expect(colors.getByRole("button", { name: "Красный", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("a picked branch becomes blocks and lines beside the map, one undo step", async ({
  page,
  api,
  createProject,
}) => {
  const { project, canvas } = await openMap(page, createProject);
  await canvas.layer("Карта мыслей").click();
  await page.keyboard.press("Enter");
  await expect(canvas.crumbs).toBeVisible();

  // Nothing picked: off, and why.
  await expect(toBlocks(canvas)).toBeDisabled();
  await expect(canvas.panel.getByText("Выберите узел на карте", { exact: true })).toBeVisible();

  await canvas.layer("Загрузка").click();
  await expect(toBlocks(canvas)).toBeEnabled();
  await toBlocks(canvas).click();

  const made = async () => (await stored(api, project)).filter((node) => node.type === "rect");
  await expect
    .poll(async () => (await made()).map((node) => node.text).sort(), STORED)
    .toEqual(["Airflow", "Kafka CDC", "Загрузка", "Проверки"]);
  const nodes = await stored(api, project);
  const blocks = nodes.filter((node) => node.type === "rect");
  const ids = new Set(blocks.map((node) => node.id));
  // On the map's frame, right of the map, clear of it.
  for (const block of blocks) {
    expect(block.parent).toBe("frame");
    expect(block.x ?? 0).toBeGreaterThanOrEqual(AT.x + laid.width);
  }
  // A line from the branch's block to each of its children's.
  const parent = blocks.find((node) => node.text === "Загрузка");
  const lines = nodes.filter((node) => node.type === "line");
  expect(lines).toHaveLength(3);
  for (const line of lines) {
    expect(line.startBinding?.nodeId).toBe(parent?.id);
    expect(ids.has(line.endBinding?.nodeId ?? "")).toBe(true);
  }
  // The map is unchanged, and the new blocks are selected.
  const map = nodes.find((node) => node.id === "map");
  expect(parseMindmap(map?.mindmap).root).toEqual(parseMindmap(MIND).root);
  await expect(canvas.crumbs).toHaveCount(0);
  await expect(canvas.layer("Загрузка")).toHaveAttribute("aria-pressed", "true");

  // One undo step takes all of it back.
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(
      async () =>
        (await stored(api, project)).filter((node) => node.type === "rect" || node.type === "line")
          .length,
      STORED,
    )
    .toBe(0);
});
