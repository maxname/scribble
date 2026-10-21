// A data model is one object (the spec's 2.9, decision R2): edited in its
// own mode — columns renamed in place, «+ Колонка · Enter» typing on, a
// foreign key pulled from a column's dot, a table dragged (drawn as it moves,
// written once when let go), folded and unfolded, the canvas still zooming
// and panning over it —; its DDL card keeps ids and survives a cleared text;
// an erDiagram paste makes one; old `table` nodes come converted.

import type { Page } from "@playwright/test";
import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { CollabSockets } from "./support/collab.ts";
import { expect, test } from "./support/fixtures.ts";

// Server copies are written a moment after the edit.
const STORED = { timeout: 15_000 };
// Between a data model's box and its tables (shared/datamodel.ts).
const PAD = 16;

type Column = {
  id: string;
  name: string;
  type: string;
  pk?: boolean;
  fk?: { table: string; column: string };
};
type ErTable = {
  id: string;
  x: number;
  y: number;
  table: { name: string; schema?: string; columns: Column[]; collapsed?: boolean; shown?: number };
};
type ErNode = StoredNode & {
  er?: {
    notation: string;
    showTypes: boolean;
    tables: ErTable[];
    relations: { from: { table: string }; to: { table: string }; label?: string }[];
  };
};

const modelOf = async (
  api: { storedNodes(projectId: string, pageId: string): Promise<StoredNode[]> },
  project: { id: string; pageId: string },
) =>
  ((await api.storedNodes(project.id, project.pageId)) as ErNode[]).find(
    (node) => node.type === "datamodel",
  );

// A table's top-left corner in the world (from its object's corner).
const worldOf = (node: ErNode | undefined, id: string) => {
  const table = node?.er?.tables.find((t) => t.id === id);
  return table ? [(node?.x ?? 0) + PAD + table.x, (node?.y ?? 0) + PAD + table.y] : null;
};

const column = (id: string, extra: Partial<Column> = {}): Column => ({
  id,
  name: id,
  type: "bigint",
  ...extra,
});

// A page holding one data model at (64, 64): «users» (with `extra` columns)
// and «orders» under it, whose `user_id` refers to it — narrow, so opening
// it keeps the view as it is (100%, the origin where `canvas.world` has it).
const modelPage = (extra = 0) => ({
  name: "Модель",
  nodes: [
    {
      id: "model",
      type: "datamodel",
      x: 64,
      y: 64,
      width: 720,
      height: 320,
      text: "Модель данных",
      er: {
        tables: [
          {
            id: "users",
            x: 0,
            y: 0,
            width: 240,
            table: {
              name: "users",
              columns: [
                column("id", { pk: true }),
                ...Array.from({ length: extra }, (_, i) => column(`c${i + 1}`, { type: "text" })),
              ],
            },
          },
          {
            id: "orders",
            x: 0,
            y: extra > 0 ? 256 : 160,
            width: 240,
            table: {
              name: "orders",
              columns: [
                column("order_id", { pk: true }),
                column("user_id", { fk: { table: "users", column: "id" } }),
              ],
            },
          },
        ],
        relations: [],
      },
    },
  ],
});

const overlayOf = (page: Page) =>
  page.getByRole("region", { name: "Редактирование модели данных" });

// The model opened in its own mode by a double-click at `at` (a world point
// on a table's header, in the page's first view): that table picked.
async function editModel(page: Page, canvas: CanvasPage, at: { x: number; y: number }) {
  const point = await canvas.world(at);
  await page.mouse.dblclick(point.x, point.y);
  await expect(canvas.crumbs).toContainText("Модель данных");
}

test("ER edits one diagram, changes a column in place and creates a foreign key by dragging", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const palette = await canvas.openPalette();
  await palette.getByRole("button", { name: "Модель данных", exact: true }).click();
  await expect(canvas.crumbs).toContainText("Модель данных");
  const overlay = overlayOf(page);
  // No «Колонка» on the bar (Enter on a picked table adds one); nothing
  // picked: no column to link from.
  await expect(canvas.toolbar.getByRole("button", { name: "Колонка", exact: true })).toHaveCount(0);
  await expect(canvas.diagramTool("Связь колонок")).toBeDisabled();
  await overlay.getByRole("button", { name: "Колонка table_1.id", exact: true }).dblclick();
  const name = overlay.getByRole("textbox", { name: "Имя колонки на схеме" });
  await expect(name).toBeFocused();
  await name.fill("customer_id");
  const type = overlay.getByRole("combobox", { name: "Тип колонки на схеме" });
  await type.fill("uuid");
  // Enter keeps it and opens the next column: typing goes on.
  await type.press("Enter");
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("column_2");
  await page.keyboard.type("email");
  await page.keyboard.press("Tab");
  await page.keyboard.type("text");
  await page.keyboard.press("Tab");
  await expect(overlay.getByRole("button", { name: "Колонка table_1.email" })).toBeVisible();
  const tableButton = canvas.toolbar.getByRole("button", { name: "Таблица", exact: true });
  await tableButton.focus();
  await tableButton.press("Enter");
  const from = overlay.getByRole("button", { name: "Связать table_1.customer_id", exact: true });
  const to = overlay.getByRole("button", { name: "Колонка table_2.id", exact: true });
  const header = overlay.getByRole("button", { name: "Выбрать таблицу table_2", exact: true });
  await header.focus();
  await header.press("Tab");
  await expect(to).toBeFocused();
  // Enter on a column renames it in place; Esc drops the fields.
  await to.press("Enter");
  await expect(name).toHaveValue("id");
  await name.press("Escape");
  await expect(name).toHaveCount(0);
  // Enter on a table's header: a new column.
  await header.focus();
  await header.press("Enter");
  await expect(name).toHaveValue("column_2");
  await name.press("Escape");
  await from.dragTo(to);
  await expect
    .poll(async () => {
      const nodes = (await api.storedNodes(project.id, project.pageId)) as ErNode[];
      const diagram = nodes.find((n) => n.type === "datamodel");
      const first = diagram?.er?.tables.find((t) => t.table.name === "table_1");
      const key = first?.table.columns.find((c) => c.name === "customer_id");
      return {
        diagrams: nodes.filter((n) => n.type === "datamodel").length,
        tables: diagram?.er?.tables.length,
        first: first?.table.columns.map((c) => [c.name, c.type]),
        added: diagram?.er?.tables.find((t) => t.table.name === "table_2")?.table.columns.length,
        fk: !!key?.fk,
        relations: diagram?.er?.relations.length,
      };
    }, STORED)
    .toEqual({
      diagrams: 1,
      tables: 2,
      first: [
        ["customer_id", "uuid"],
        ["email", "text"],
      ],
      added: 2,
      fk: true,
      relations: 1,
    });
  await page.keyboard.press("Escape");
  await expect(canvas.crumbs).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(overlay).toHaveCount(0);
  await expect(canvas.editDiagram).toBeVisible();
  await canvas.panel.getByRole("switch", { name: /^Типы колонок/ }).click();
  await expect.poll(async () => (await modelOf(api, project))?.er?.showTypes, STORED).toBe(false);
  await page.reload();
  await canvas.waitReady();
  await expect.poll(async () => (await modelOf(api, project))?.er?.tables.length).toBe(2);
});

test("ER DDL edits keep table identities, show parse errors and survive a cleared text", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  const palette = await canvas.openPalette();
  await palette.getByRole("button", { name: "Модель данных", exact: true }).click();
  await canvas.panel.getByRole("button", { name: "Открыть как DDL", exact: true }).click();
  const code = page.getByRole("textbox", { name: "Код диаграммы" });
  await expect(code).toHaveValue(/CREATE TABLE table_1/);
  await expect.poll(async () => (await modelOf(api, project))?.er?.tables.length, STORED).toBe(1);
  const original = (await modelOf(api, project))?.er?.tables[0]?.id;
  await code.fill("CREATE TABLE table_1 (");
  await expect(page.getByText(/Строка 1:.*не закрыт/i)).toBeVisible();
  expect((await modelOf(api, project))?.er?.tables[0]?.id).toBe(original);
  // Cleared to be retyped: the model waits for what reads next (were it
  // emptied, the next table would be a new one).
  await code.fill("");
  await code.fill("CREATE TABLE accounts (id bigint PRIMARY KEY, name varchar(80));");
  await expect
    .poll(async () => (await modelOf(api, project))?.er?.tables[0]?.table.name, STORED)
    .toBe("accounts");
  expect((await modelOf(api, project))?.er?.tables[0]?.id).toBe(original);
  await page.getByRole("button", { name: "Скрыть текст", exact: true }).first().click();
  await expect(
    overlayOf(page).getByRole("button", { name: "Колонка accounts.name", exact: true }),
  ).toBeVisible();
});

test("a dragged table is drawn as it moves and written once, where it was let go", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({ pages: [modelPage()] });
  const sockets = await CollabSockets.install(page);
  const opening = sockets.next(`page:${project.pageId}`);
  const canvas = await openPage(page, project.id, project.pageId);
  const socket = await opening;
  await editModel(page, canvas, { x: 120, y: 96 });
  const header = overlayOf(page).getByRole("button", { name: "Выбрать таблицу users" });
  await expect(header).toBeVisible();
  // Settled as loaded (a size fitted on opening is not the drag's).
  await expect
    .poll(async () => worldOf(await modelOf(api, project), "users"), STORED)
    .toEqual([80, 80]);
  const box = await header.boundingBox();
  if (!box) throw new Error("no header");
  const start = { x: box.x + 30, y: box.y + box.height / 2 };
  socket.holdUpdates();
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 192, start.y + 288, { steps: 12 });
  // Drawn there (the fields follow), nothing written yet.
  await expect.poll(async () => (await header.boundingBox())?.y).toBeCloseTo(box.y + 288, 0);
  expect(socket.heldUpdates).toBe(0);
  await page.mouse.up();
  await expect.poll(() => socket.heldUpdates).toBe(1);
  socket.releaseUpdates();
  await expect
    .poll(async () => {
      const node = await modelOf(api, project);
      return [worldOf(node, "users"), worldOf(node, "orders")];
    }, STORED)
    .toEqual([
      [272, 368],
      [80, 240],
    ]);
  // One undo step puts it back.
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(async () => {
      const node = await modelOf(api, project);
      return [node?.x, node?.y, worldOf(node, "users")];
    }, STORED)
    .toEqual([64, 64, [80, 80]]);
});

test("a table folds to its header and shows its other columns from «+ ещё N колонок»", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({ pages: [modelPage(8)] });
  const canvas = await openPage(page, project.id, project.pageId);
  await editModel(page, canvas, { x: 120, y: 96 });
  const overlay = overlayOf(page);
  const users = () => modelOf(api, project).then((node) => node?.er?.tables[0]?.table);
  // 9 columns, 6 shown: «+ ещё 3 колонки».
  await expect(canvas.panel.getByText("6 из 9", { exact: true })).toBeVisible();
  await overlay.getByRole("button", { name: "Показать все 9 колонок users" }).click();
  await expect.poll(async () => (await users())?.shown, STORED).toBe(9);
  await expect(canvas.panel.getByText("9 из 9", { exact: true })).toBeVisible();
  await canvas.panel.getByRole("switch", { name: "Свернуть до заголовка", exact: true }).click();
  await expect.poll(async () => (await users())?.collapsed, STORED).toBe(true);
  await expect(overlay.getByRole("button", { name: "Колонка users.c1" })).toHaveCount(0);
  await overlay.getByRole("button", { name: "Развернуть таблицу users" }).click();
  await expect.poll(async () => (await users())?.collapsed, STORED).toBeUndefined();
  await expect(overlay.getByRole("button", { name: "Колонка users.c8" })).toBeVisible();
});

test("a table's panel lists the columns it shows, keys first, schema and type from lists", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({ pages: [modelPage(8)] });
  const canvas = await openPage(page, project.id, project.pageId);
  await editModel(page, canvas, { x: 120, y: 96 });
  const overlay = overlayOf(page);
  const users = () => modelOf(api, project).then((node) => node?.er?.tables[0]?.table);

  // «Колонки 6 из 9»: the six the table shows, the key's badge before its
  // name; «ещё 3 колонки» lists the rest here.
  const list = canvas.panel.getByRole("button", { name: /^(PK|FK)?\s*(id|c\d)/ });
  await expect(list).toHaveCount(6);
  const id = canvas.panel.getByRole("button", { name: /id/ }).first();
  const badge = await id.getByText("PK", { exact: true }).boundingBox();
  const words = await id.getByText("id", { exact: true }).boundingBox();
  expect((badge?.x ?? 0) < (words?.x ?? 0)).toBe(true);
  await canvas.panel.getByRole("button", { name: "ещё 3 колонки", exact: true }).click();
  await expect(list).toHaveCount(9);
  await canvas.panel.getByRole("button", { name: "Только показанные", exact: true }).click();
  await expect(list).toHaveCount(6);

  // «Схема»: one of the model's or typed.
  const schema = canvas.panel.getByRole("combobox", { name: "Схема", exact: true });
  await schema.fill("dm");
  await schema.press("Enter");
  await expect.poll(async () => (await users())?.schema, STORED).toBe("dm");

  // «+ Колонка» under the list.
  await canvas.panel.getByRole("button", { name: "+ Колонка", exact: true }).click();
  await expect.poll(async () => (await users())?.columns.length, STORED).toBe(10);
  await overlay.getByRole("textbox", { name: "Имя колонки на схеме" }).press("Escape");

  // A column's type in place, picked from its list (kept at once).
  await overlay.getByRole("button", { name: "Колонка users.c1", exact: true }).dblclick();
  const type = overlay.getByRole("combobox", { name: "Тип колонки на схеме" });
  await expect(type).toHaveValue("text");
  await overlay.getByRole("button", { name: "Тип колонки на схеме: варианты" }).click();
  await page.getByRole("option", { name: "uuid", exact: true }).click();
  await expect
    .poll(async () => (await users())?.columns.find((c) => c.name === "c1")?.type, STORED)
    .toBe("uuid");
});

test("over a table being edited the wheel zooms and pans the canvas", async ({
  page,
  createProject,
}) => {
  const project = await createProject({ pages: [modelPage()] });
  const canvas = await openPage(page, project.id, project.pageId);
  await editModel(page, canvas, { x: 120, y: 96 });
  const row = overlayOf(page).getByRole("button", { name: "Колонка orders.user_id" });
  const zoom = page.locator("[data-toolbar-slot=zoom]");
  await expect(zoom).toHaveText("100%");
  const box = await row.boundingBox();
  if (!box) throw new Error("no row");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  // A pinch (⌘/Ctrl + wheel) zooms.
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -60);
  await page.keyboard.up("Control");
  await expect(zoom).not.toHaveText("100%");
  // The wheel pans: the row moves with the canvas.
  const zoomed = await row.boundingBox();
  await page.mouse.wheel(0, 120);
  await expect.poll(async () => (await row.boundingBox())?.y).toBeLessThan((zoomed?.y ?? 0) - 60);
  // Still in the model.
  await expect(canvas.crumbs).toContainText("Модель данных");
});

test("an erDiagram pasted on the canvas is one data model", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.click({ x: 0.5, y: 0.5 });
  await page.evaluate((value) => {
    const data = new DataTransfer();
    data.setData("text/plain", value);
    document.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, "erDiagram\n  customers {\n    bigint id PK\n    text email\n  }\n  orders {\n    bigint id PK\n    bigint customer_id FK\n  }\n  customers ||--o{ orders : places\n");
  await expect
    .poll(async () => {
      const nodes = (await api.storedNodes(project.id, project.pageId)) as ErNode[];
      const model = nodes.find((node) => node.type === "datamodel");
      const tables = model?.er?.tables ?? [];
      const customers = tables.find((t) => t.table.name === "customers");
      const orders = tables.find((t) => t.table.name === "orders");
      const key = orders?.table.columns.find((c) => c.name === "customer_id")?.fk;
      return {
        nodes: nodes.map((node) => node.type),
        tables: tables.map((t) => t.table.name).sort(),
        joined: key?.table === customers?.id,
        label: model?.er?.relations.find((r) => r.from.table === orders?.id)?.label,
      };
    }, STORED)
    .toEqual({
      nodes: ["datamodel"],
      tables: ["customers", "orders"],
      joined: true,
      label: "places",
    });
});

// Pages from before data models were one object: `table` nodes (the .scribble
// v1 file is converted on import, as the server converts stored pages).
test("old table nodes come as one data model, their line bound to it", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      {
        name: "Старая",
        nodes: [
          { id: "sheet", type: "frame", x: 0, y: 0, width: 1200, height: 800, text: "Витрина" },
          {
            id: "users",
            type: "table",
            x: 96,
            y: 96,
            width: 240,
            height: 58,
            parent: "sheet",
            text: "users",
            table: { name: "users", columns: [column("id", { pk: true })] },
          },
          {
            id: "orders",
            type: "table",
            x: 496,
            y: 96,
            width: 240,
            height: 82,
            parent: "sheet",
            text: "orders",
            table: {
              name: "orders",
              columns: [
                column("order_id", { pk: true }),
                column("user_id", { fk: { table: "users", column: "id" } }),
              ],
            },
          },
          {
            id: "api",
            type: "rect",
            x: 900,
            y: 400,
            width: 160,
            height: 96,
            parent: "sheet",
            text: "API",
          },
          {
            id: "reads",
            type: "line",
            x1: 980,
            y1: 448,
            x2: 616,
            y2: 137,
            startBinding: { nodeId: "api", side: null },
            endBinding: { nodeId: "orders", side: "right" },
            text: "reads",
          },
        ],
      },
    ],
  });
  await expect
    .poll(async () => {
      const nodes = (await api.storedNodes(project.id, project.pageId)) as ErNode[];
      const model = nodes.find((node) => node.type === "datamodel");
      const sheet = nodes.find((node) => node.type === "frame");
      const line = nodes.find((node) => node.type === "line");
      return {
        types: nodes.map((node) => node.type),
        inSheet: model?.parent === sheet?.id,
        tables: model?.er?.tables.map((t) => [t.table.name, worldOf(model, t.id)]),
        bound: (line?.endBinding as { nodeId?: string } | undefined)?.nodeId === model?.id,
        side: (line?.endBinding as { side?: unknown } | undefined)?.side ?? null,
      };
    }, STORED)
    .toEqual({
      types: ["frame", "datamodel", "rect", "line"],
      inSheet: true,
      tables: [
        ["users", [96, 96]],
        ["orders", [496, 96]],
      ],
      bound: true,
      side: null,
    });
  const canvas = await openPage(page, project.id, project.pageId);
  await editModel(page, canvas, { x: 520, y: 112 });
  await expect(
    overlayOf(page).getByRole("button", { name: "Колонка orders.user_id", exact: true }),
  ).toBeVisible();
});

test("«Связь колонок» links the picked column to the next one clicked in another table", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({ pages: [modelPage()] });
  const canvas = await openPage(page, project.id, project.pageId);
  await editModel(page, canvas, { x: 120, y: 96 });
  const overlay = overlayOf(page);
  const link = canvas.diagramTool("Связь колонок");
  const hint = overlay.getByText(/Щёлкните колонку другой таблицы/);
  // A table picked, no column: nothing to link from.
  await expect(link).toBeDisabled();
  await overlay.getByRole("button", { name: "Колонка users.id", exact: true }).click();
  await expect(link).toBeEnabled();
  // Armed, then dropped by Esc: still in the model, the column still picked.
  await link.click();
  await expect(link).toHaveAttribute("aria-pressed", "true");
  await expect(hint).toBeVisible();
  // Esc goes to the canvas (not to the button's tooltip).
  await link.blur();
  await page.keyboard.press("Escape");
  await expect(link).toHaveAttribute("aria-pressed", "false");
  await expect(hint).toHaveCount(0);
  await expect(canvas.crumbs).toBeVisible();
  await expect(link).toBeEnabled();
  // Armed again: the next column clicked in another table gets the key.
  await link.click();
  await overlay.getByRole("button", { name: "Колонка orders.order_id", exact: true }).click();
  await expect(link).toHaveAttribute("aria-pressed", "false");
  await expect
    .poll(
      async () =>
        (await modelOf(api, project))?.er?.tables
          .find((t) => t.id === "users")
          ?.table.columns.find((c) => c.id === "id")?.fk,
      STORED,
    )
    .toEqual({ table: "orders", column: "order_id" });
});

test("the data model's «Заметка» adds a note callout attached to it", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({ pages: [modelPage()] });
  const canvas = await openPage(page, project.id, project.pageId);
  await editModel(page, canvas, { x: 120, y: 96 });
  await canvas.diagramTool("Заметка").click();
  // Its words are typed straight away (the model's mode is left for them).
  await page.keyboard.type("Ключи по ГОСТ");
  await page.keyboard.press("Escape");
  await expect
    .poll(async () => {
      const nodes = (await api.storedNodes(project.id, project.pageId)) as (StoredNode & {
        callout?: { kind?: string; target?: string };
      })[];
      const note = nodes.find((node) => node.type === "callout");
      return note && { kind: note.callout?.kind, target: note.callout?.target, text: note.text };
    }, STORED)
    .toEqual({ kind: "note", target: "model", text: "Ключи по ГОСТ" });
});
