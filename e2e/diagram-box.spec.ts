// A diagram's corner handles change only its box (the user's decision: the
// content stays where it is and is not stretched, the diagram just grows):
// the stored box grows, the content's pixels stay at the same place and
// size, and the box can't be pulled smaller than its content. Pages of the
// version that scaled diagrams come converted: the content at its natural
// size, the box as big as it was.

import type { Page } from "@playwright/test";
import { layoutMindmap, parseMindmap } from "../src/canvas/mindmap.ts";
import { layoutSequence, parseSequence } from "../src/canvas/sequence.ts";
import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

// Server copies are written a moment after the edit.
const STORED = { timeout: 15_000 };

const AT = { x: 96, y: 96 };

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
const seqLaid = layoutSequence(parseSequence(SEQUENCE), AT);

const MIND = {
  root: {
    id: "theme",
    text: "Тема",
    children: [
      { id: "a", text: "Рост", children: [] },
      { id: "b", text: "Качество", children: [] },
    ],
  },
};
const mindLaid = layoutMindmap(parseMindmap(MIND), AT);

const ER = {
  tables: [
    {
      id: "users",
      x: 0,
      y: 0,
      width: 240,
      table: { name: "users", columns: [{ id: "id", name: "id", type: "bigint", pk: true }] },
    },
  ],
  relations: [],
};

type Kind = "sequence" | "mindmap" | "datamodel";
const DIAGRAMS: Record<Kind, { node: StoredNode; chip: string }> = {
  sequence: {
    node: {
      id: "diagram",
      type: "sequence",
      ...AT,
      width: seqLaid.width,
      height: seqLaid.height,
      sequence: SEQUENCE,
      text: "Последовательность",
    },
    chip: "Последовательность",
  },
  mindmap: {
    node: {
      id: "diagram",
      type: "mindmap",
      ...AT,
      width: mindLaid.width,
      height: mindLaid.height,
      mindmap: MIND,
      text: "Карта мыслей",
    },
    chip: "Карта мыслей",
  },
  // Its size is the editor's to work out: it fits it on open.
  datamodel: {
    node: { id: "diagram", type: "datamodel", ...AT, width: 16, height: 16, er: ER },
    chip: "Модель данных",
  },
};

type Stored = StoredNode & {
  room?: { x: number; y: number; width: number; height: number };
  scale?: number;
};
type Box = { x: number; y: number; width: number; height: number };

const stored = async (
  api: { storedNodes(projectId: string, pageId: string): Promise<StoredNode[]> },
  project: { id: string; pageId: string },
) =>
  (await api.storedNodes(project.id, project.pageId)).find((node) => node.id === "diagram") as
    | Stored
    | undefined;

const boxOf = (node: Stored | undefined): Box => ({
  x: node?.x ?? 0,
  y: node?.y ?? 0,
  width: node?.width ?? 0,
  height: node?.height ?? 0,
});

// The stored box once it stops changing (the editor fits a model on open).
async function settledBox(
  api: { storedNodes(projectId: string, pageId: string): Promise<StoredNode[]> },
  project: { id: string; pageId: string },
): Promise<Box> {
  let last = "";
  await expect
    .poll(async () => {
      const box = JSON.stringify(boxOf(await stored(api, project)));
      const same = box === last && boxOf(JSON.parse(box)).width > 16;
      last = box;
      return same;
    }, STORED)
    .toBe(true);
  return JSON.parse(last) as Box;
}

// A screen shot of a world box (inset `inset` px, clear of the selection
// ring and handles), decoded to RGBA.
async function shot(page: Page, canvas: CanvasPage, box: Box, inset = 12) {
  const from = await canvas.world({ x: box.x, y: box.y });
  const clip = {
    x: Math.round(from.x + inset),
    y: Math.round(from.y + inset),
    width: Math.round(box.width - 2 * inset),
    height: Math.round(box.height - 2 * inset),
  };
  return (await page.screenshot({ clip })).toString("base64");
}

// The share of pixels that differ visibly between two shots of one size.
async function difference(page: Page, a: string, b: string): Promise<number> {
  return page.evaluate(
    async ([first, second]) => {
      const pixels = async (data: string) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d") as CanvasRenderingContext2D;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const [p, q] = [await pixels(first as string), await pixels(second as string)];
      if (p.length !== q.length) return 1;
      let differ = 0;
      for (let i = 0; i < p.length; i += 4) {
        const delta = Math.max(
          Math.abs((p[i] ?? 0) - (q[i] ?? 0)),
          Math.abs((p[i + 1] ?? 0) - (q[i + 1] ?? 0)),
          Math.abs((p[i + 2] ?? 0) - (q[i + 2] ?? 0)),
        );
        if (delta > 24) differ += 1;
      }
      return differ / (p.length / 4);
    },
    [a, b],
  );
}

async function selectDiagram(page: Page, canvas: CanvasPage, content: Box) {
  const point = await canvas.world({
    x: content.x + content.width / 2,
    y: content.y + content.height / 2,
  });
  await page.mouse.click(point.x, point.y);
  // The pointer out of the way: nothing hovered.
  const away = await canvas.world({ x: content.x + content.width + 400, y: content.y - 64 });
  await page.mouse.move(away.x, away.y);
}

for (const kind of ["sequence", "mindmap", "datamodel"] as const) {
  test(`${kind}: a corner pulls the box, the content stays as it is`, async ({
    page,
    api,
    createProject,
  }) => {
    const { node, chip } = DIAGRAMS[kind];
    const project = await createProject({ pages: [{ name: "Диаграмма", nodes: [node] }] });
    const canvas = await openPage(page, project.id, project.pageId);
    // Its bottom-right corner pulled in to the content: the box becomes the
    // content's own (a model's, stored as 16 × 16, is fitted so).
    await selectDiagram(page, canvas, { ...AT, width: 16, height: 16 });
    await canvas.dragWorld(
      { x: AT.x + (node.width ?? 16), y: AT.y + (node.height ?? 16) },
      { x: AT.x + 8, y: AT.y + 8 },
    );
    const content = await settledBox(api, project);
    expect({ x: content.x, y: content.y }).toEqual(AT);
    await selectDiagram(page, canvas, content);
    // The size chip (drawn; the canvas host says it too).
    const chipOf = (box: Box) => `${chip} · ${Math.round(box.width)} × ${Math.round(box.height)}`;
    await expect(canvas.host).toHaveAttribute("aria-description", chipOf(content));
    const before = await shot(page, canvas, content);

    // The bottom-right corner pulled out: the box grows on the grid.
    const corner = { x: content.x + content.width, y: content.y + content.height };
    const out = { x: corner.x + 200, y: corner.y + 160 };
    await canvas.dragWorld(corner, out);
    await expect
      .poll(async () => boxOf(await stored(api, project)).width, STORED)
      .toBeGreaterThan(content.width + 150);
    const grown = boxOf(await stored(api, project));
    expect(grown.x).toBe(content.x);
    expect(grown.y).toBe(content.y);
    expect(grown.height).toBeGreaterThan(content.height + 100);
    expect((grown.x + grown.width) % 16).toBe(0);
    expect((await stored(api, project))?.scale).toBeUndefined();
    await expect(canvas.host).toHaveAttribute("aria-description", chipOf(grown));
    // The content is drawn at the same place and size.
    expect(await difference(page, before, await shot(page, canvas, content))).toBeLessThan(0.01);

    // The top-left corner pulled out too: the box's corner moves, the
    // content does not.
    await canvas.dragWorld({ x: grown.x, y: grown.y }, { x: grown.x - 64, y: grown.y - 64 });
    await expect
      .poll(async () => boxOf(await stored(api, project)).x, STORED)
      .toBeLessThan(grown.x);
    const wider = boxOf(await stored(api, project));
    expect(wider.x + wider.width).toBe(grown.x + grown.width);
    expect(await difference(page, before, await shot(page, canvas, content))).toBeLessThan(0.01);

    // Pulled far in, it stops at the content; nothing shrinks or moves in it.
    await canvas.dragWorld(
      { x: wider.x + wider.width, y: wider.y + wider.height },
      { x: content.x + 8, y: content.y + 8 },
    );
    await canvas.dragWorld({ x: wider.x, y: wider.y }, { x: content.x + 40, y: content.y + 40 });
    await expect
      .poll(async () => JSON.stringify(boxOf(await stored(api, project))), STORED)
      .toBe(JSON.stringify(content));
    expect((await stored(api, project))?.room).toBeUndefined();
    expect(await difference(page, before, await shot(page, canvas, content))).toBeLessThan(0.01);
  });
}

test("a page of the version that scaled diagrams opens with its content at 1×, the box kept", async ({
  page,
  api,
  createProject,
}) => {
  // One and a half times the layout's size, as that version stored it (a
  // .scribble v1 page: converted on import).
  const node = {
    ...DIAGRAMS.sequence.node,
    width: seqLaid.width * 1.5,
    height: seqLaid.height * 1.5,
    scale: 1.5,
  };
  const project = await createProject({ pages: [{ name: "Старая", nodes: [node] }] });
  const after = await stored(api, project);
  expect(after?.scale).toBeUndefined();
  expect(after?.room).toEqual({ x: 0, y: 0, width: node.width, height: node.height });
  expect(boxOf(after)).toEqual({ ...AT, width: node.width, height: node.height });
  const canvas = await openPage(page, project.id, project.pageId);
  // The first participant's head where the 1× layout has it.
  const head = seqLaid.participants[0]?.head ?? { x: 0, y: 0, width: 0, height: 0 };
  await selectDiagram(page, canvas, { ...AT, width: seqLaid.width, height: seqLaid.height });
  await expect(canvas.host).toHaveAttribute(
    "aria-description",
    `Последовательность · ${Math.round(node.width)} × ${Math.round(node.height)}`,
  );
  await page.keyboard.press("Enter");
  await expect(canvas.crumbs).toBeVisible();
  const at = await canvas.world({ x: head.x + head.width / 2, y: head.y + head.height / 2 });
  await page.mouse.click(at.x, at.y);
  await expect(
    canvas.panel.getByRole("heading", { name: "Участник", exact: true, level: 2 }),
  ).toBeVisible();
});
