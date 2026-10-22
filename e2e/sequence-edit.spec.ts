// Editing a sequence diagram on the canvas (the spec's «Последовательность:
// правка», screens 2.1–2.5): a new one starts empty with its first place and
// a card; a «+» between heads puts a participant there; a head dragged
// elsewhere takes its lifeline and messages along; a message pulled from one
// lifeline to another asks for its words and type (Enter writes it, Esc
// drops it); words change in place by a double-click; a picked message's
// ⋮⋮ grip moves it; «Шаг» spaces the diagram out; Mermaid pasted inside
// replaces the scenario. The panel as the design's 1.7 and 2.1–2.6: «Добавить»
// as a column and «Текст», a message's own «Номер шага» and «В фрагмент alt /
// loop», a linked participant without «Имя»; the words typed in place lie on
// the sheet's white paper in the dark theme too (5.10).

import type { Page } from "@playwright/test";
import { layoutSequence, parseSequence } from "../src/canvas/sequence.ts";
import { HEAD_NAME, messageLabelAnchor } from "../src/canvas/sequence-edit.ts";
import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { expect, type ProjectOptions, type TestProject, test } from "./support/fixtures.ts";

// Server copies are written a moment after the edit.
const STORED = { timeout: 15_000 };

// A frame «Оплата заказа» with a sequence (the client calls Order API, which
// answers) and a block «Ledger» right of it.
const AT = { x: 32, y: 48 };
const SEQUENCE = {
  participants: [
    { id: "client", name: "Клиент", kind: "actor", tone: "orange" },
    { id: "api", name: "Order API", kind: "service", tone: "blue" },
  ],
  items: [
    { type: "message", id: "pay", from: "client", to: "api", text: "pay()", kind: "sync" },
    { type: "message", id: "ok", from: "api", to: "client", text: "ok", kind: "reply" },
  ],
};
const laid = layoutSequence(parseSequence(SEQUENCE), AT);
const FRAME = { x: 0, y: 0, width: 1040, height: 520 };
const LEDGER = { x: 800, y: 64, width: 96, height: 80 };

const NODES: StoredNode[] = [
  { id: "frame", type: "frame", text: "Оплата заказа", ...FRAME },
  {
    id: "diagram",
    type: "sequence",
    parent: "frame",
    ...AT,
    width: laid.width,
    height: laid.height,
    sequence: SEQUENCE,
    text: "Последовательность",
  },
  {
    id: "ledger",
    type: "shape",
    kind: "database",
    parent: "frame",
    ...LEDGER,
    text: "Ledger",
  },
];

// Where things are (world px; the diagram is at scale 1): the heads' band,
// each lifeline, the rows of the two messages.
const [CLIENT, API] = laid.participants.map((head) => head.x) as [number, number];
const HEAD_Y = AT.y + 48;
const NAME_Y = AT.y + HEAD_NAME.top + HEAD_NAME.size * 0.6;
const [PAY, OK] = laid.messages as [(typeof laid.messages)[0], (typeof laid.messages)[0]];
// Below the last row, still on the lifelines.
const PULL_Y = laid.lifelineBottom - 6;
// The gap between the two heads, and right of the last.
const BETWEEN = (CLIENT + 70 + (API - 70)) / 2;
const AFTER = (heads: number) => AT.x + 24 + 70 + (heads - 1) * 220 + 70 + 12;

type Stored = StoredNode & {
  sequence?: {
    participants: { id: string; name: string; kind: string; ref?: string }[];
    items: { id: string; type: string; text?: string; kind?: string; from?: string; to?: string }[];
    density?: string;
  };
};

async function storedDiagram(
  api: { storedNodes(projectId: string, pageId: string): Promise<StoredNode[]> },
  project: { id: string; pageId: string },
  type = "sequence",
): Promise<Stored | undefined> {
  const nodes = (await api.storedNodes(project.id, project.pageId)) as Stored[];
  return nodes.find((node) => node.type === type);
}

async function openDiagram(
  page: Page,
  createProject: (options?: ProjectOptions) => Promise<TestProject>,
) {
  const project = await createProject({ pages: [{ name: "Сценарии", nodes: NODES }] });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  // Selected as an object, then opened.
  await press(canvas, { x: CLIENT, y: HEAD_Y });
  await page.keyboard.press("Enter");
  await expect(canvas.crumbs).toBeVisible();
  return { project, canvas };
}

async function press(canvas: CanvasPage, at: { x: number; y: number }) {
  const point = await canvas.world(at);
  await canvas.page.mouse.click(point.x, point.y);
}

const heading = (canvas: CanvasPage, name: string) =>
  canvas.panel.getByRole("heading", { name, exact: true, level: 2 });

test("a new sequence is empty: its first place, a card, and «+ Участник» adds one", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [{ name: "Пустой лист", nodes: [NODES[0] as StoredNode, NODES[2] as StoredNode] }],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.layer("Оплата заказа").click();
  await canvas.insert("Последовательность");
  await expect(canvas.crumbs).toBeVisible();

  const card = page.getByRole("region", { name: "Пустая последовательность" });
  await expect(card).toBeVisible();
  await expect(card.getByText("Пустая последовательность", { exact: true })).toBeVisible();
  await expect(card.getByRole("button", { name: "Взять блоки со схемы" })).toBeEnabled();
  await expect(card.getByText("или вставить текст Mermaid · Ctrl V")).toBeVisible();
  // The first participant's place.
  await expect(page.getByTitle("Добавить участника · P")).toBeVisible();
  await expect
    .poll(async () => (await storedDiagram(api, project))?.sequence?.participants.length, STORED)
    .toBe(0);

  await card.getByRole("button", { name: /^Участник/ }).click();
  await expect(card).toBeHidden();
  await expect(heading(canvas, "Участник")).toBeVisible();
  await expect
    .poll(async () => (await storedDiagram(api, project))?.sequence?.participants.length, STORED)
    .toBe(1);
});

test("«Взять блоки со схемы» links the ticked blocks as participants", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [{ name: "Пустой лист", nodes: [NODES[0] as StoredNode, NODES[2] as StoredNode] }],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.layer("Оплата заказа").click();
  await canvas.insert("Последовательность");
  const card = page.getByRole("region", { name: "Пустая последовательность" });
  await card.getByRole("button", { name: "Взять блоки со схемы" }).click();
  const search = page.getByRole("textbox", { name: "Найти блок" });
  const popup = page.getByRole("dialog").filter({ has: search });
  await search.fill("led");
  await popup.getByRole("checkbox", { name: "Ledger" }).click();
  await popup.getByRole("button", { name: /^Добавить/ }).click();
  await expect(card).toBeHidden();
  await expect
    .poll(async () => {
      const participants = (await storedDiagram(api, project))?.sequence?.participants ?? [];
      return participants.map((p) => [p.name, p.kind, p.ref]);
    }, STORED)
    .toEqual([["Ledger", "database", "ledger"]]);
});

test("«+» between heads puts a new participant at that place", async ({
  page,
  api,
  createProject,
}) => {
  const { project, canvas } = await openDiagram(page, createProject);
  // Between the client and Order API: a block of the page, by its name.
  await press(canvas, { x: BETWEEN, y: HEAD_Y });
  const picker = page.getByRole("dialog", { name: "Новый участник" });
  await expect(picker).toBeVisible();
  await picker.getByRole("textbox", { name: "Найти блок или назвать участника" }).fill("Led");
  await expect(picker.getByText("Блоки со схемы")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(picker).toBeHidden();
  await expect
    .poll(async () => {
      const participants = (await storedDiagram(api, project))?.sequence?.participants ?? [];
      return participants.map((p) => p.ref ?? p.id);
    }, STORED)
    .toEqual(["client", "ledger", "api"]);

  // Right of the last head: a new queue by its name.
  await press(canvas, { x: AFTER(3), y: HEAD_Y });
  await expect(picker).toBeVisible();
  await picker.getByRole("textbox", { name: "Найти блок или назвать участника" }).fill("Kafka");
  await expect(picker.getByText("Новый участник «Kafka»")).toBeVisible();
  await picker.getByRole("button", { name: "Очередь" }).click();
  await expect
    .poll(async () => {
      const participants = (await storedDiagram(api, project))?.sequence?.participants ?? [];
      return participants.map((p) => [p.name, p.kind]);
    }, STORED)
    .toEqual([
      ["Клиент", "actor"],
      ["Ledger", "database"],
      ["Order API", "service"],
      ["Kafka", "queue"],
    ]);
});

test("dragging a head reorders the participants, the messages staying", async ({
  page,
  api,
  createProject,
}) => {
  const { project, canvas } = await openDiagram(page, createProject);
  // The client's head past Order API's lifeline.
  await canvas.dragWorld({ x: CLIENT, y: HEAD_Y }, { x: API + 90, y: HEAD_Y + 8 });
  await expect
    .poll(async () => {
      const sequence = (await storedDiagram(api, project))?.sequence;
      return [sequence?.participants.map((p) => p.id), sequence?.items.map((item) => item.id)];
    }, STORED)
    .toEqual([
      ["api", "client"],
      ["pay", "ok"],
    ]);
  await expect(heading(canvas, "Участник")).toBeVisible();
});

test("a pulled message asks for its words and type: Enter writes it, Esc drops it", async ({
  page,
  api,
  createProject,
}) => {
  const { project, canvas } = await openDiagram(page, createProject);
  const draft = page.getByRole("dialog", { name: "Новое сообщение" });
  const words = draft.getByRole("textbox", { name: "Подпись сообщения" });

  // Esc: nothing is written.
  await canvas.dragWorld({ x: CLIENT, y: PULL_Y }, { x: API, y: PULL_Y });
  await expect(draft).toBeVisible();
  await expect(words).toBeFocused();
  await expect(words).toHaveValue("");
  await expect(draft.getByText("Enter — готово · Esc — отмена")).toBeVisible();
  await words.fill("x");
  await page.keyboard.press("Escape");
  await expect(draft).toBeHidden();
  await expect(canvas.crumbs).toBeVisible();

  // Enter: written with its words and type.
  await canvas.dragWorld({ x: CLIENT, y: PULL_Y }, { x: API, y: PULL_Y });
  await expect(draft).toBeVisible();
  await words.fill("order.paid");
  await draft.getByRole("radio", { name: "Событие" }).click();
  await expect(words).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(draft).toBeHidden();
  await expect(heading(canvas, "Сообщение")).toBeVisible();
  await expect
    .poll(async () => {
      const items = (await storedDiagram(api, project))?.sequence?.items ?? [];
      return items
        .filter((item) => item.type === "message")
        .map((item) => [item.text, item.kind, item.from, item.to]);
    }, STORED)
    .toEqual([
      ["pay()", "sync", "client", "api"],
      ["ok", "reply", "api", "client"],
      ["order.paid", "async", "client", "api"],
    ]);
});

test("a double-click changes a message's words and a participant's name in place", async ({
  page,
  api,
  createProject,
}) => {
  const { project, canvas } = await openDiagram(page, createProject);
  const label = await canvas.world(messageLabelAnchor(PAY));
  await page.mouse.dblclick(label.x, label.y);
  const field = page.getByRole("textbox", { name: "Подпись сообщения" });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("pay()");
  await field.fill("charge(amount)");
  await page.keyboard.press("Enter");
  await expect(field).toBeHidden();

  const name = await canvas.world({ x: CLIENT, y: NAME_Y });
  await page.mouse.dblclick(name.x, name.y);
  const nameField = page.getByRole("textbox", { name: "Имя участника" });
  await expect(nameField).toHaveValue("Клиент");
  await nameField.fill("Покупатель");
  // Esc drops a change…
  await page.keyboard.press("Escape");
  await expect(nameField).toBeHidden();
  await page.mouse.dblclick(name.x, name.y);
  // …Enter keeps it.
  await nameField.fill("Покупатель");
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => {
      const sequence = (await storedDiagram(api, project))?.sequence;
      return [sequence?.items[0]?.text, sequence?.participants[0]?.name];
    }, STORED)
    .toEqual(["charge(amount)", "Покупатель"]);
});

test("a picked message's ⋮⋮ grip moves it to another row", async ({ page, api, createProject }) => {
  const { project, canvas } = await openDiagram(page, createProject);
  // The answer picked, then dragged above the call by its grip.
  await press(canvas, { x: (OK.x1 + OK.x2) / 2, y: OK.y - 4 });
  await expect(heading(canvas, "Сообщение")).toBeVisible();
  const grip = { x: Math.min(OK.x1, OK.x2) - 16, y: OK.y - 8 };
  await canvas.dragWorld(grip, { x: grip.x, y: PAY.y - 30 });
  await expect
    .poll(
      async () => (await storedDiagram(api, project))?.sequence?.items.map((item) => item.id),
      STORED,
    )
    .toEqual(["ok", "pay"]);
});

test("«Порядок» moves a picked message's row, a picked participant's place", async ({
  page,
  api,
  createProject,
}) => {
  const { project, canvas } = await openDiagram(page, createProject);
  await press(canvas, { x: (OK.x1 + OK.x2) / 2, y: OK.y - 4 });
  await expect(heading(canvas, "Сообщение")).toBeVisible();
  await canvas.panel.getByRole("button", { name: "На передний план" }).click();
  await expect
    .poll(
      async () => (await storedDiagram(api, project))?.sequence?.items.map((item) => item.id),
      STORED,
    )
    .toEqual(["ok", "pay"]);
  // The second head one place up: before the first.
  await press(canvas, { x: API, y: HEAD_Y });
  await expect(heading(canvas, "Участник")).toBeVisible();
  await canvas.panel.getByRole("button", { name: "Вперёд" }).click();
  await expect
    .poll(
      async () =>
        (await storedDiagram(api, project))?.sequence?.participants.map((item) => item.id),
      STORED,
    )
    .toEqual(["api", "client"]);
});

test("«Шаг» spaces the diagram out and changes its stored size", async ({
  page,
  api,
  createProject,
}) => {
  const { project, canvas } = await openDiagram(page, createProject);
  await page.keyboard.press("Escape");
  await expect(canvas.crumbs).toHaveCount(0);
  // Outside only the numbers and the step (activations and replies while
  // it is edited), with «Открыть как Mermaid» and a secondary
  // «Редактировать · Enter» in the section (the design's 1.7).
  await expect(canvas.panel.getByText("Номера шагов", { exact: true })).toBeVisible();
  await expect(canvas.panel.getByText("Активации", { exact: true })).toHaveCount(0);
  await expect(canvas.panel.getByRole("button", { name: "Открыть как Mermaid" })).toBeVisible();
  await expect(canvas.panel.getByRole("button", { name: "Редактировать Enter" })).toBeVisible();
  await canvas.panel.getByRole("button", { name: "Шире", exact: true }).click();
  await expect
    .poll(async () => (await storedDiagram(api, project))?.sequence?.density, STORED)
    .toBe("wide");
  const wide = layoutSequence(parseSequence({ ...SEQUENCE, density: "wide" }), AT);
  const stored = await storedDiagram(api, project);
  expect(wide.width).toBeGreaterThan(laid.width);
  expect(stored?.width).toBe(wide.width);
  expect(stored?.height).toBe(wide.height);
  // Inside, the rest of the display.
  await canvas.editDiagram.click();
  await expect(canvas.panel.getByText("Активации", { exact: true })).toBeVisible();
  await expect(canvas.panel.getByText("Ответы", { exact: true })).toBeVisible();
});

test("Mermaid pasted inside replaces the scenario; text that does not read says where", async ({
  page,
  api,
  createProject,
}) => {
  const { project, canvas } = await openDiagram(page, createProject);
  const paste = (text: string) =>
    page.evaluate((value) => {
      const data = new DataTransfer();
      data.setData("text/plain", value);
      document.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
      );
    }, text);
  await paste("sequenceDiagram\n  participant Shop\n  Shop->>Bank: charge\n  Bank-->>Shop: ok");
  await expect
    .poll(async () => {
      const sequence = (await storedDiagram(api, project))?.sequence;
      return sequence?.participants.map((p) => p.name);
    }, STORED)
    .toEqual(["Shop", "Bank"]);
  await expect(canvas.crumbs).toBeVisible();

  await paste("sequenceDiagram\n  Shop->>Bank: ok\n  что-то не то");
  await expect(page.getByText("Не удалось разобрать, строка 3")).toBeVisible();
});

test("the panel inside: «Добавить» as a column and «Текст»; a message's own step number and its fragment", async ({
  page,
  api,
  createProject,
}) => {
  const { project, canvas } = await openDiagram(page, createProject);
  const adds = ["Участник", "Сообщение", "Фрагмент alt / loop"].map((name) =>
    canvas.panel.getByRole("button", { name, exact: true }),
  );
  const boxes = await Promise.all(adds.map((button) => button.boundingBox()));
  expect(new Set(boxes.map((box) => box?.x)).size).toBe(1);
  expect(boxes.map((box) => box?.y)).toEqual(
    [...boxes.map((box) => box?.y)].sort((a, b) => (a ?? 0) - (b ?? 0)),
  );
  await expect(canvas.panel.getByText("Текст", { exact: true })).toBeVisible();
  await expect(canvas.panel.getByRole("button", { name: "Открыть как Mermaid" })).toBeVisible();

  // The call picked: its number, then left out of the numbers.
  await press(canvas, { x: (PAY.x1 + PAY.x2) / 2, y: PAY.y - 4 });
  await expect(heading(canvas, "Сообщение")).toBeVisible();
  await expect(canvas.panel.getByText("1 · сквозная нумерация фрейма")).toBeVisible();
  await canvas.panel.getByRole("switch", { name: /^Номер шага/ }).click();
  await expect(canvas.panel.getByText("без номера")).toBeVisible();
  await expect
    .poll(async () => {
      const items = (await storedDiagram(api, project))?.sequence?.items ?? [];
      return (items[0] as { numbered?: boolean } | undefined)?.numbered;
    }, STORED)
    .toBe(false);

  // «В фрагмент alt / loop»: a menu of the four.
  await canvas.panel.getByRole("button", { name: "В фрагмент alt / loop" }).click();
  await page.getByRole("menuitem", { name: /^Повтор/ }).click();
  await expect
    .poll(async () => {
      const items = (await storedDiagram(api, project))?.sequence?.items ?? [];
      return items.map((item) =>
        item.type === "start" ? `start:${(item as { op?: string }).op}` : item.type,
      );
    }, STORED)
    .toEqual(["start:loop", "message", "end", "message"]);
});

test("the «+» offers four kinds as tiles; a participant standing for a block has no «Имя»", async ({
  page,
  createProject,
}) => {
  const { canvas } = await openDiagram(page, createProject);
  await press(canvas, { x: BETWEEN, y: HEAD_Y });
  const picker = page.getByRole("dialog", { name: "Новый участник" });
  await expect(picker).toBeVisible();
  const tiles = await Promise.all(
    ["Актор", "Сервис", "База", "Очередь"].map((name) =>
      picker.getByRole("button", { name, exact: true }).boundingBox(),
    ),
  );
  expect(new Set(tiles.map((box) => Math.round(box?.y ?? 0))).size).toBe(1);
  await picker.getByRole("textbox", { name: "Найти блок или назвать участника" }).fill("Led");
  await page.keyboard.press("Enter");
  await expect(picker).toBeHidden();

  // The new participant stands for «Ledger»: its kind, caption and colour;
  // the block's card with the sheets showing it.
  await expect(heading(canvas, "Участник")).toBeVisible();
  await expect(canvas.panel.getByRole("textbox", { name: "Имя", exact: true })).toHaveCount(0);
  await expect(canvas.panel.getByRole("button", { name: "Блок «Ledger»" })).toBeVisible();
  await expect(canvas.panel.getByText("1 фрейм", { exact: true })).toBeVisible();
  const colours = await Promise.all(
    ["Оранжевый", "Синий", "Фиолетовый", "Зелёный", "Жёлтый", "Серый"].map((name) =>
      canvas.panel.getByRole("button", { name, exact: true }).boundingBox(),
    ),
  );
  expect(new Set(colours.map((box) => Math.round(box?.y ?? 0))).size).toBe(1);
});

test.describe("in the dark theme", () => {
  test.use({ colorScheme: "dark" });

  test("words typed in place lie on the sheet's white paper", async ({ page, createProject }) => {
    const { canvas } = await openDiagram(page, createProject);
    const label = await canvas.world(messageLabelAnchor(PAY));
    await page.mouse.dblclick(label.x, label.y);
    const field = page.getByRole("textbox", { name: "Подпись сообщения" });
    await expect(field).toBeFocused();
    await expect(field).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(field).toHaveCSS("color", "rgb(40, 33, 29)");
  });
});
