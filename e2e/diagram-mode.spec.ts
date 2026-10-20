// A diagram is one object on its sheet and is edited in its own mode (the
// spec's «Режимы и выделение»): outside, a press selects it whole, a drag
// moves it and its corners scale it; Enter, a double-click or «Редактировать»
// open it — breadcrumbs, its own toolbar and keys, its structure in the
// outline —; Esc drops what is picked, then leaves; a press outside leaves;
// it stays selected afterwards. «Ещё» puts a new one on the selected frame.

import type { Page } from "@playwright/test";
import { layoutMindmap, parseMindmap } from "../src/canvas/mindmap.ts";
import { layoutSequence, parseSequence } from "../src/canvas/sequence.ts";
import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { expect, type ProjectOptions, type TestProject, test } from "./support/fixtures.ts";

// Server copies are written a moment after the edit.
const STORED = { timeout: 15_000 };

// A frame «Оплата заказа» with a sequence diagram (the client and Order API,
// a call and its answer; Order API stands for a block on the frame) and,
// below the frame on the page, a mind map.
const AT = { x: 32, y: 48 };
const SEQUENCE = {
  participants: [
    { id: "client", name: "Клиент", kind: "actor", tone: "orange" },
    { id: "api", name: "Order API", kind: "service", tone: "blue", ref: "block-api" },
  ],
  items: [
    { type: "message", id: "pay", from: "client", to: "api", text: "pay()", kind: "sync" },
    { type: "message", id: "ok", from: "api", to: "client", text: "ok", kind: "reply" },
  ],
};
const laid = layoutSequence(parseSequence(SEQUENCE), AT);
const DIAGRAM = { ...AT, width: laid.width, height: laid.height };
const FRAME = { x: 0, y: 0, width: AT.x + laid.width + 320, height: AT.y + laid.height + 160 };
const BLOCK = { x: AT.x + laid.width + 96, y: AT.y, width: 160, height: 96 };
const MIND_AT = { x: 32, y: FRAME.height + 96 };
const MIND = { root: { id: "theme", text: "Тема", children: [] } };
const mindLaid = layoutMindmap(parseMindmap(MIND), MIND_AT);

const NODES: StoredNode[] = [
  { id: "frame", type: "frame", text: "Оплата заказа", ...FRAME },
  {
    id: "diagram",
    type: "sequence",
    parent: "frame",
    ...DIAGRAM,
    sequence: SEQUENCE,
    text: "Последовательность",
  },
  { id: "block-api", type: "rect", parent: "frame", ...BLOCK, text: "Order API" },
  {
    id: "map",
    type: "mindmap",
    ...MIND_AT,
    width: mindLaid.width,
    height: mindLaid.height,
    mindmap: MIND,
    text: "Карта мыслей",
  },
];

// The middle of the first participant's head, of the first message's row,
// and an empty spot inside the diagram (its left margin, at the bottom).
const HEAD = (() => {
  const head = laid.participants[0]?.head ?? { x: 0, y: 0, width: 0, height: 0 };
  return { x: head.x + head.width / 2, y: head.y + head.height / 2 };
})();
const MESSAGE = (() => {
  const message = laid.messages[0];
  return { x: ((message?.x1 ?? 0) + (message?.x2 ?? 0)) / 2, y: (message?.y ?? 0) - 6 };
})();
const EMPTY_INSIDE = { x: AT.x + 8, y: AT.y + laid.height - 8 };
// In the frame, well below the diagram.
const OUTSIDE = { x: AT.x + 16, y: AT.y + laid.height + 80 };

async function openDiagrams(
  page: Page,
  createProject: (options?: ProjectOptions) => Promise<TestProject>,
) {
  const project = await createProject({ pages: [{ name: "Диаграммы", nodes: NODES }] });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  return { project, canvas };
}

async function press(canvas: CanvasPage, at: { x: number; y: number }) {
  const point = await canvas.world(at);
  await canvas.page.mouse.click(point.x, point.y);
}

// The panel's heading (its sections' titles are a level down).
const heading = (canvas: CanvasPage, name: string) =>
  canvas.panel.getByRole("heading", { name, exact: true, level: 2 });

type Stored = StoredNode & {
  sequence?: { participants: unknown[] };
  scale?: number;
  parent?: string;
};
const storedDiagram = async (
  api: { storedNodes(projectId: string, pageId: string): Promise<StoredNode[]> },
  project: { id: string; pageId: string },
) =>
  (await api.storedNodes(project.id, project.pageId)).find((node) => node.id === "diagram") as
    | Stored
    | undefined;

test("a press selects a diagram as one object; a drag moves it whole", async ({
  page,
  api,
  createProject,
}) => {
  const { project, canvas } = await openDiagrams(page, createProject);
  // On a participant's head: the diagram, not the participant.
  await press(canvas, HEAD);
  await expect(heading(canvas, "Диаграмма")).toBeVisible();
  await expect(canvas.panel.getByText("Последовательность · Оплата заказа")).toBeVisible();
  await expect(heading(canvas, "Участник")).toHaveCount(0);
  await expect(canvas.editDiagram).toBeVisible();
  await expect(canvas.crumbs).toHaveCount(0);
  // Its settings and its links to blocks.
  await expect(canvas.panel.getByText("Номера шагов")).toBeVisible();
  await expect(canvas.panel.getByText("Связи с блоками")).toBeVisible();
  await expect(canvas.panel.getByText("1 из 2")).toBeVisible();
  await expect(canvas.panel.getByText("блок на этом фрейме")).toBeVisible();
  await expect(canvas.layer("Последовательность")).toHaveAttribute("aria-pressed", "true");
  // Outside the diagram is one row: its structure is not listed.
  await expect(canvas.layers.getByRole("button", { name: "Клиент", exact: true })).toHaveCount(0);

  // A drag from a head moves the whole diagram (⌥: on the grid only, no
  // smart guides).
  await page.keyboard.down("Alt");
  await canvas.dragWorld(HEAD, { x: HEAD.x + 64, y: HEAD.y + 32 });
  await page.keyboard.up("Alt");
  await expect
    .poll(async () => (await storedDiagram(api, project))?.x, STORED)
    .toBe(DIAGRAM.x + 64);
  await expect(canvas.crumbs).toHaveCount(0);
});

test("Enter, a double-click and «Редактировать» open the diagram", async ({
  page,
  createProject,
}) => {
  const { canvas } = await openDiagrams(page, createProject);
  // Enter on the selected diagram.
  await press(canvas, HEAD);
  await page.keyboard.press("Enter");
  await expect(canvas.crumbs).toBeVisible();
  await expect(heading(canvas, "Последовательность")).toBeVisible();
  await expect(canvas.panel.getByText("Режим редактирования")).toBeVisible();
  await expect(canvas.editDiagram).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(canvas.crumbs).toHaveCount(0);

  // A double-click: open, and what is under the pointer picked.
  const head = await canvas.world(HEAD);
  await page.mouse.dblclick(head.x, head.y);
  await expect(canvas.crumbs).toBeVisible();
  await expect(heading(canvas, "Участник")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(canvas.crumbs).toHaveCount(0);

  // «Редактировать» over the diagram.
  await canvas.editDiagram.click();
  await expect(canvas.crumbs).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(canvas.crumbs).toHaveCount(0);

  // «Редактировать» in the panel.
  await canvas.panel.getByRole("button", { name: /^Редактировать/ }).click();
  await expect(canvas.crumbs).toBeVisible();
});

test("the breadcrumbs name the frame and the diagram; a click on them leaves", async ({
  page,
  createProject,
}) => {
  const { canvas } = await openDiagrams(page, createProject);
  await press(canvas, HEAD);
  await page.keyboard.press("Enter");
  await expect(canvas.crumbs).toHaveText(/^Оплата заказа\s*Последовательность\s*Esc — выйти$/);
  await canvas.crumbs.click();
  await expect(canvas.crumbs).toHaveCount(0);
  // Still selected as an object.
  await expect(heading(canvas, "Диаграмма")).toBeVisible();

  // A diagram on the page itself: the kind alone.
  await canvas.layer("Карта мыслей").click();
  await expect(heading(canvas, "Диаграмма")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(canvas.crumbs).toHaveText(/^Карта мыслей\s*Esc — выйти$/);
});

test("Esc drops what is picked, then leaves the diagram, which stays selected", async ({
  page,
  createProject,
}) => {
  const { canvas } = await openDiagrams(page, createProject);
  await press(canvas, HEAD);
  await page.keyboard.press("Enter");
  // A message picked inside.
  await press(canvas, MESSAGE);
  await expect(heading(canvas, "Сообщение")).toBeVisible();
  await expect(canvas.panel.getByText("1 · pay()")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(heading(canvas, "Последовательность")).toBeVisible();
  await expect(canvas.crumbs).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(canvas.crumbs).toHaveCount(0);
  await expect(heading(canvas, "Диаграмма")).toBeVisible();
  await expect(canvas.layer("Последовательность")).toHaveAttribute("aria-pressed", "true");

  // Then the canvas' own Esc: nothing selected.
  await page.keyboard.press("Escape");
  await expect(heading(canvas, "Диаграмма")).toHaveCount(0);
  await expect(canvas.layer("Последовательность")).toHaveAttribute("aria-pressed", "false");
});

test("a press outside the diagram leaves it; inside, an empty spot drops the pick", async ({
  page,
  createProject,
}) => {
  const { canvas } = await openDiagrams(page, createProject);
  await press(canvas, HEAD);
  await page.keyboard.press("Enter");
  await press(canvas, HEAD);
  await expect(heading(canvas, "Участник")).toBeVisible();
  // An empty spot inside: still editing, nothing picked.
  await press(canvas, EMPTY_INSIDE);
  await expect(canvas.crumbs).toBeVisible();
  await expect(heading(canvas, "Последовательность")).toBeVisible();

  // Outside (on its frame): left, the diagram still selected.
  await press(canvas, OUTSIDE);
  await expect(canvas.crumbs).toHaveCount(0);
  await expect(heading(canvas, "Диаграмма")).toBeVisible();
  await expect(canvas.layer("Последовательность")).toHaveAttribute("aria-pressed", "true");
});

test("the diagram's tools are on the toolbar only inside it", async ({ page, createProject }) => {
  const { canvas } = await openDiagrams(page, createProject);
  await press(canvas, HEAD);
  // Outside: the shapes, no diagram tools.
  await expect(canvas.tool("Прямоугольник")).toBeVisible();
  await expect(canvas.diagramTool("Участник")).toHaveCount(0);

  await page.keyboard.press("Enter");
  for (const tool of ["Участник", "Сообщение", "Фрагмент", "Заметка", "Стикер"]) {
    await expect(canvas.diagramTool(tool), tool).toBeVisible();
  }
  await expect(canvas.tool("Прямоугольник")).toHaveCount(0);
  await expect(canvas.tool("Выделение")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(canvas.tool("Прямоугольник")).toBeVisible();
  await expect(canvas.diagramTool("Участник")).toHaveCount(0);

  // A mind map has its own.
  await canvas.layer("Карта мыслей").click();
  await page.keyboard.press("Enter");
  await expect(canvas.diagramTool("Узел")).toBeVisible();
  await expect(canvas.diagramTool("Структура ветки")).toBeVisible();
  await expect(canvas.diagramTool("Участник")).toHaveCount(0);
});

test("P adds a participant only inside the diagram", async ({ page, api, createProject }) => {
  const { project, canvas } = await openDiagrams(page, createProject);
  await press(canvas, HEAD);
  // Selected as an object: P does nothing.
  await page.keyboard.press("p");
  await page.keyboard.press("Enter");
  await expect(canvas.crumbs).toBeVisible();
  await page.keyboard.press("p");
  await expect(heading(canvas, "Участник")).toBeVisible();
  // One participant more: the one added inside (the P outside added none).
  await expect
    .poll(async () => (await storedDiagram(api, project))?.sequence?.participants.length, STORED)
    .toBe(3);
  await expect(
    canvas.layers.getByRole("button", { name: "Участник 3", exact: true }),
  ).toBeVisible();
});

test("its structure is in the outline while it is edited; a click picks a part", async ({
  page,
  createProject,
}) => {
  const { canvas } = await openDiagrams(page, createProject);
  await press(canvas, HEAD);
  await page.keyboard.press("Enter");
  await expect(canvas.layers.getByText("Участники", { exact: true })).toBeVisible();
  await expect(canvas.layers.getByText("Сообщения", { exact: true })).toBeVisible();
  // Participants by name (from their blocks), messages numbered.
  await expect(canvas.layers.getByRole("button", { name: "Клиент", exact: true })).toBeVisible();
  await canvas.layers.getByRole("button", { name: "2 · ok", exact: true }).click();
  await expect(heading(canvas, "Сообщение")).toBeVisible();
  await expect(canvas.crumbs).toBeVisible();

  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(canvas.layers.getByText("Участники", { exact: true })).toHaveCount(0);
});

test("a corner handle scales the diagram as a whole", async ({ page, api, createProject }) => {
  const { project, canvas } = await openDiagrams(page, createProject);
  await press(canvas, HEAD);
  await expect(heading(canvas, "Диаграмма")).toBeVisible();
  // The bottom-right handle, pulled to twice the size.
  const corner = { x: DIAGRAM.x + DIAGRAM.width, y: DIAGRAM.y + DIAGRAM.height };
  await canvas.dragWorld(corner, {
    x: DIAGRAM.x + 2 * DIAGRAM.width,
    y: DIAGRAM.y + 2 * DIAGRAM.height,
  });
  await expect
    .poll(async () => (await storedDiagram(api, project))?.scale ?? 1, STORED)
    .toBeGreaterThan(1.9);
  const stored = await storedDiagram(api, project);
  expect(stored?.scale).toBeLessThan(2.1);
  // Its top-left corner stays; the box is the layout at its scale.
  expect(stored?.x).toBe(DIAGRAM.x);
  expect(stored?.y).toBe(DIAGRAM.y);
  expect(stored?.width).toBeCloseTo(DIAGRAM.width * (stored?.scale ?? 1), 0);
  expect(stored?.height).toBeCloseTo(DIAGRAM.height * (stored?.scale ?? 1), 0);
});

test("«Ещё» puts a new sequence on the selected frame and opens it", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      {
        name: "Пустой лист",
        nodes: [
          { id: "sheet", type: "frame", text: "Новый лист", x: 0, y: 0, width: 960, height: 640 },
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.layer("Новый лист").click();
  await canvas.insert("Последовательность");
  await expect(canvas.crumbs).toHaveText(/^Новый лист\s*Последовательность\s*Esc — выйти$/);
  await expect(canvas.diagramTool("Участник")).toBeVisible();
  // On the frame, empty: its card offers the first participants.
  await expect(page.getByRole("region", { name: "Пустая последовательность" })).toBeVisible();
  await expect
    .poll(async () => {
      const nodes = (await api.storedNodes(project.id, project.pageId)) as Stored[];
      const made = nodes.find((node) => node.type === "sequence");
      return made ? [made.parent, made.sequence?.participants.length] : null;
    }, STORED)
    .toEqual(["sheet", 0]);
});

test("entering a diagram brings it whole into view, clear of the toolbar", async ({
  page,
  createProject,
}) => {
  // An empty sequence (600 × 300) whose top shows at the bottom of the view
  // and the rest is below it, under the toolbar.
  const top = 560;
  const project = await createProject({
    pages: [
      {
        name: "Ниже",
        nodes: [
          {
            id: "low",
            type: "sequence",
            x: 32,
            y: top,
            width: 600,
            height: 300,
            sequence: { participants: [], items: [] },
            text: "Последовательность",
          },
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  const host = await canvas.host.boundingBox();
  const corner = await canvas.world({ x: 32, y: top });
  expect(corner.y + 300).toBeGreaterThan((host?.y ?? 0) + (host?.height ?? 0));
  // A press on what shows selects it (the view stays), Enter opens it.
  await press(canvas, { x: 300, y: top + 24 });
  await expect(heading(canvas, "Диаграмма")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(canvas.crumbs).toBeVisible();
  // Its first participant's place is 16 px in from its top: the whole
  // diagram, with its dashed frame, is above the toolbar now.
  const place = page.getByTitle("Добавить участника · P");
  await expect(place).toBeVisible();
  const toolbar = await canvas.toolbar.boundingBox();
  await expect
    .poll(async () => {
      const box = await place.boundingBox();
      return box ? box.y - 16 + 300 + 10 : Number.POSITIVE_INFINITY;
    })
    .toBeLessThan(toolbar?.y ?? 0);
  const crumbs = await canvas.crumbs.boundingBox();
  const box = await place.boundingBox();
  expect((box?.y ?? 0) - 16 - 10 - 10).toBeGreaterThan((crumbs?.y ?? 0) + (crumbs?.height ?? 0));
});
