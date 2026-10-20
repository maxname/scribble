// Several selected blocks get their own mini bar (the spec's screens 1.6 and
// 4.2): «3 блока», «Превратить» — a sequence whose participants stand for the
// blocks, put beside them, the blocks kept; «Модель данных» waits for table
// blocks. Diagram text pasted on the canvas (the spec's «Вставка»): a
// sequenceDiagram becomes a sequence object, DDL tables joined by their key,
// Mermaid that does not read a text block and a notice of its line, plain
// words a text block.

import type { Page } from "@playwright/test";
import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

// Server copies are written a moment after the edit.
const STORED = { timeout: 15_000 };

// Three blocks on the page: A and B side by side, C under them; A → B → C.
const SIZE = { width: 128, height: 64 };
const BLOCK = { strokeStyle: "solid", fillStyle: "solid", fillColor: "#dbeafe" };
const AT = { a: { x: 0, y: 0 }, b: { x: 256, y: 0 }, c: { x: 128, y: 160 } };
const centre = (at: { x: number; y: number }) => ({
  x: at.x + SIZE.width / 2,
  y: at.y + SIZE.height / 2,
});
const link = (id: string, from: keyof typeof AT, to: keyof typeof AT): StoredNode => ({
  id,
  type: "line",
  x1: centre(AT[from]).x,
  y1: centre(AT[from]).y,
  x2: centre(AT[to]).x,
  y2: centre(AT[to]).y,
  startBinding: { nodeId: from, side: null },
  endBinding: { nodeId: to, side: null },
  routing: "orthogonal",
  endArrow: "arrow",
  text: from === "a" ? "pay()" : "",
});
const NODES: StoredNode[] = [
  { id: "a", type: "rect", ...AT.a, ...SIZE, ...BLOCK, text: "Клиент" },
  { id: "b", type: "rect", ...AT.b, ...SIZE, ...BLOCK, text: "Order API" },
  { id: "c", type: "rect", ...AT.c, ...SIZE, ...BLOCK, text: "Postgres" },
  link("ab", "a", "b"),
  link("bc", "b", "c"),
];

type Participant = { name: string; ref?: string };
type SequenceNode = StoredNode & {
  sequence?: { participants: Participant[]; items: { type: string; text?: string }[] };
};
type TableNode = StoredNode & {
  table?: {
    name: string;
    columns: { id: string; name: string; fk?: { table: string; column: string } }[];
  };
};

// Text on the clipboard pasted onto the canvas (⌘V as the page sees it).
async function paste(page: Page, text: string) {
  await page.evaluate((value) => {
    const data = new DataTransfer();
    data.setData("text/plain", value);
    document.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, text);
}

// An empty page, the pointer over the middle of its canvas (where pastes go).
async function emptyCanvas(
  page: Page,
  createProject: () => Promise<{ id: string; pageId: string }>,
): Promise<{ project: { id: string; pageId: string }; canvas: CanvasPage }> {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.click({ x: 0.5, y: 0.5 });
  return { project, canvas };
}

const storedOf = async (
  api: { storedNodes(projectId: string, pageId: string): Promise<StoredNode[]> },
  project: { id: string; pageId: string },
) => api.storedNodes(project.id, project.pageId);

test("three selected blocks become a sequence beside them, the blocks kept", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({ pages: [{ name: "Схема", nodes: NODES }] });
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();

  // A marquee round the three blocks (and their lines).
  await canvas.dragWorld({ x: -32, y: -32 }, { x: 416, y: 256 });
  const bar = page.getByRole("toolbar", { name: "Действия с выделением" });
  await expect(bar).toBeVisible();
  await expect(bar.getByText("3 блока", { exact: true })).toBeVisible();

  const convert = bar.getByRole("button", { name: "Превратить" });
  await convert.click();
  await expect(convert).toHaveAttribute("aria-expanded", "true");
  // No table blocks yet: a data model can't be made, and the item says why.
  const model = page.getByRole("menuitem", { name: /^Модель данных/ });
  await expect(model).toBeDisabled();
  await expect(model).toContainText("нужны блоки-таблицы");
  await page.getByRole("menuitem", { name: /^Последовательность/ }).click();

  // Selected as an object, not opened.
  await expect(canvas.editDiagram).toBeVisible();
  await expect(canvas.crumbs).toHaveCount(0);

  await expect
    .poll(async () => {
      const nodes = (await storedOf(api, project)) as SequenceNode[];
      const diagram = nodes.find((node) => node.type === "sequence");
      return {
        blocks: nodes.filter((node) => node.type === "rect").map((node) => node.id),
        refs: diagram?.sequence?.participants.map((participant) => participant.ref),
        messages: diagram?.sequence?.items
          .filter((item) => item.type === "message")
          .map((item) => item.text),
        // Right of the blocks (B ends at 384).
        beside: (diagram?.x ?? 0) >= 384 + 64,
      };
    }, STORED)
    .toEqual({
      blocks: ["a", "b", "c"],
      refs: ["a", "c", "b"],
      messages: ["pay()", "вызов"],
      beside: true,
    });
});

test("a pasted sequenceDiagram becomes a sequence object", async ({ page, api, createProject }) => {
  const { project, canvas } = await emptyCanvas(page, createProject);
  await paste(
    page,
    "sequenceDiagram\n  participant client as Клиент\n  client->>api: pay()\n  api-->>client: ok",
  );
  await expect(canvas.editDiagram).toBeVisible();
  await expect
    .poll(async () => {
      const diagram = ((await storedOf(api, project)) as SequenceNode[]).find(
        (node) => node.type === "sequence",
      );
      return {
        participants: diagram?.sequence?.participants.map((participant) => participant.name),
        items: diagram?.sequence?.items.length,
      };
    }, STORED)
    .toEqual({ participants: ["Клиент", "api"], items: 2 });
});

test("pasted DDL becomes one diagram with internal tables joined by their foreign key", async ({
  page,
  api,
  createProject,
}) => {
  const { project } = await emptyCanvas(page, createProject);
  await paste(
    page,
    [
      "CREATE TABLE customers (",
      "  id bigint PRIMARY KEY,",
      "  email text NOT NULL",
      ");",
      "CREATE TABLE orders (",
      "  id bigint PRIMARY KEY,",
      "  customer_id bigint REFERENCES customers (id)",
      ");",
    ].join("\n"),
  );
  await expect
    .poll(async () => {
      const nodes = await storedOf(api, project);
      const diagram = nodes.find((node) => node.type === "datamodel") as
        | (StoredNode & { er?: { tables: TableNode[] } })
        | undefined;
      const tables = diagram?.er?.tables ?? [];
      const customers = tables.find((node) => node.table?.name === "customers");
      const orders = tables.find((node) => node.table?.name === "orders");
      const key = orders?.table?.columns.find((column) => column.name === "customer_id")?.fk;
      const id = customers?.table?.columns.find((column) => column.name === "id")?.id;
      return {
        diagrams: nodes.filter((node) => node.type === "datamodel").length,
        tables: tables.length,
        joined: !!key && key.table === customers?.id && key.column === id,
      };
    }, STORED)
    .toEqual({ diagrams: 1, tables: 2, joined: true });
});

test("Mermaid that does not read is pasted as text, with the line it stopped at", async ({
  page,
  api,
  createProject,
}) => {
  const { project } = await emptyCanvas(page, createProject);
  const broken = "sequenceDiagram\n  A->>B: ok\n  это не сообщение";
  await paste(page, broken);
  await expect(page.getByText("Не удалось разобрать, строка 3")).toBeVisible();
  await expect
    .poll(async () => {
      const nodes = await storedOf(api, project);
      return nodes.map((node) => [node.type, node.text, node.strokeStyle]);
    }, STORED)
    .toEqual([["rect", broken, "none"]]);
});

test("plain words are pasted as a text block", async ({ page, api, createProject }) => {
  const { project } = await emptyCanvas(page, createProject);
  await paste(page, "Позвонить в банк до пятницы");
  await expect
    .poll(async () => {
      const nodes = await storedOf(api, project);
      return nodes.map((node) => [node.type, node.text, node.strokeStyle, node.fillStyle]);
    }, STORED)
    .toEqual([["rect", "Позвонить в банк до пятницы", "none", "none"]]);
  await expect(page.getByText(/Не удалось разобрать/)).toHaveCount(0);
});
