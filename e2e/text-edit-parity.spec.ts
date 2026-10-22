// Starting to edit a label without typing, and leaving it, moves nothing on
// screen: the field typing the words takes their place exactly — a block's
// text (plain, translucent, bold, inline code, lists, a ticked task with a
// highlight, a long word), a line's label, a frame's name, a mind map's
// centre and short branches on both sides — at 50, 100 and 200 % (editor.ts
// positionTextarea, MindEditInput.tsx, label-layout.ts). The canvas draws
// the words with Pixi, out of the DOM, so they are compared on screen: the
// words as drawn
// («view»), the field over them («field»), and the field with its words made
// clear («blank»: what is left). Each one's ink — where it differs from the
// blank — must take the same box within a pixel (two below 100 %) and weigh
// about the same, the field itself paints nothing and takes the label's
// metrics (checked on it), and after leaving the canvas draws what it did.
// Then: translucent words keep their colour through typing and formatting,
// words in a clear colour stay hidden, a ticked task keeps its highlight and
// box while edited, a frame's name longer than its frame is renamed within
// it, and an editor taken down mid-edit goes cleanly.

import type { Locator, Page, WebSocketRoute } from "@playwright/test";
import { DOCUMENT_TOO_LARGE } from "../shared/collab-limits.ts";
import { layoutMindmap, parseMindmap } from "../src/canvas/mindmap.ts";
import type { StoredNode } from "./support/api.ts";
import { openPage } from "./support/canvas.ts";
import { isCollabSocket } from "./support/collab.ts";
import { expect, test } from "./support/fixtures.ts";

interface Point {
  x: number;
  y: number;
}

interface Box extends Point {
  width: number;
  height: number;
}

// The canvas' view: a world point p shows at p × zoom + (x, y) in the
// canvas host (screen px). A new page's view (editor.ts).
interface View extends Point {
  zoom: number;
}
const START: View = { x: 64, y: 64, zoom: 1 };

const ZOOMS = [1, 0.5, 2];
// A pixel is ink where a channel differs from the blank by more than this:
// the cores of letters, not their soft edges, the faint canvas dots or the
// edge of a code patch (their middle weighs in from a third of it).
const INK = 96;
// How far the words' middle may move (screen px), and their edges: both put
// the words on the same baseline, but the browser then draws each line on
// whole pixels (its box rounded, the baseline in it rounded down: up to a
// pixel higher), and the canvas from a texture that may sit between pixels
// (a pixel softer), so an edge may come out a pixel further either way.
const CENTRE = 1.25;
const EDGES = 2;
// How much darker or lighter the field's words may be than the canvas' (their
// ink's mass, field / view): the browser and the canvas smooth letters a
// little differently (0.95–1.15); words opaque in the field and translucent
// on the canvas weigh about three times as much.
const WEIGHT = [0.8, 1.25] as const;

// What the field's words are hidden with for «chrome» (their decorations,
// list markers and task boxes too; patches behind code stay): what is left is
// the field itself — a mind map node's white ringed field (2.8).
const CLEAR_WORDS = `
  .rich-editor, .rich-editor *, .rich-editor *::before,
  textarea, input[aria-label="Текст узла"] {
    color: transparent !important;
    -webkit-text-fill-color: transparent !important;
    text-decoration-color: transparent !important;
  }`;
// And with the field itself for «blank»: the canvas as it is under it.
const CLEAR_FIELD = `${CLEAR_WORDS}
  textarea, input[aria-label="Текст узла"] {
    border-color: transparent !important;
    background: transparent !important;
    box-shadow: none !important;
  }`;

interface Case {
  title: string;
  // The page's nodes; built in the browser when they depend on its fonts.
  nodes: StoredNode[] | ((page: Page) => Promise<StoredNode[]>);
  // What the view zooms about (world px): it stays put on screen.
  focus: Point;
  // The part of the screen compared (screen px) for a view of the nodes.
  region(view: View, nodes: StoredNode[]): Box;
  // Where a press reaches it (world px).
  at: Point;
  // A block is edited from unselected (a double-click); a line, a frame and
  // a mind map node are picked first (inside the map: its edit mode), then a
  // key starts editing.
  start: "dblclick" | "Enter" | "F2";
  // Picked inside a diagram: its edit mode is entered first (Enter on the
  // diagram, picked whole by the first press).
  diagram?: boolean;
  // Leaving: Escape; a mind map node is kept with Enter (unchanged).
  leave: "Escape" | "Enter";
  // The field's own checks at a zoom.
  check?(field: Locator, view: View): Promise<void>;
  // How much a pixel must differ to be ink: faint (translucent) words are
  // told from the blank by less (INK × their alpha).
  ink?: number;
  // How far the words' edges may move here (default EDGES).
  edges?: number;
}

const screen = (view: View, p: Point): Point => ({
  x: p.x * view.zoom + view.x,
  y: p.y * view.zoom + view.y,
});

const screenBox = (view: View, box: Box, inset = 0): Box => {
  const at = screen(view, box);
  return {
    x: at.x + inset,
    y: at.y + inset,
    width: box.width * view.zoom - 2 * inset,
    height: box.height * view.zoom - 2 * inset,
  };
};

// A block: its words wrap in it 8 px in from its edges (text.ts).
const BLOCK = { x: 64, y: 96 };
function blockCase(
  title: string,
  size: { width: number; height: number },
  fields: Omit<StoredNode, "id" | "type">,
  check?: Case["check"],
): Case {
  const box = { ...BLOCK, ...size };
  return {
    title,
    nodes: [{ id: "block", type: "rect", ...box, ...fields }],
    focus: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    // Inside its outline (the editing ring is outside).
    region: (view, nodes) => screenBox(view, nodes[0] as Box, 3),
    at: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    start: "dblclick",
    leave: "Escape",
    check,
  };
}

// A horizontal line; its label sits on its middle.
function lineCase(title: string, fields: Omit<StoredNode, "id" | "type">, lines: number): Case {
  const [x1, x2, y] = [64, 448, 160];
  const middle = { x: (x1 + x2) / 2, y };
  return {
    title,
    nodes: [{ id: "line", type: "line", x1, y1: y, x2, y2: y, ...fields }],
    focus: middle,
    // Narrower than the 200 px the label wraps at, not reaching the ends.
    region: (view) =>
      screenBox(view, { x: middle.x - 70, y: middle.y - 40, width: 140, height: 80 }),
    at: { x: x1 + (x2 - x1) / 4, y },
    start: "Enter",
    leave: "Escape",
    async check(field, view) {
      // As tall as its lines (1.25 or the label's own line height), not two
      // rows of the browser's default.
      const fontSize = 14;
      const lineHeight = (fields.lineHeight as number | undefined) ?? 1.25;
      const box = await field.boundingBox();
      expect(box?.height).toBeCloseTo(lines * fontSize * lineHeight * view.zoom, 0);
      expect(await field.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
        "rgba(0, 0, 0, 0)",
      );
    },
  };
}

const FRAME = { x: 64, y: 128, width: 320, height: 160 };

// A text element: words alone from its box's corner, no padding
// (text-element.ts); its editing ring is out of the box.
function textCase(
  title: string,
  fields: { width: number; height: number; textAlign: string },
  autoWidth = false,
): Case {
  const box = { ...BLOCK, width: fields.width, height: fields.height };
  return {
    title,
    nodes: [
      {
        id: "text",
        type: "text",
        ...BLOCK,
        ...fields,
        ...(autoWidth && { autoWidth: true }),
        text: autoWidth ? "Заголовок\nВторая строка" : "Сервис отвечает за приём платежей",
        verticalAlign: "top",
        fillStyle: "none",
        strokeStyle: "none",
      },
    ],
    focus: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    region: (view) => screenBox(view, box),
    at: { x: box.x + 24, y: box.y + 8 },
    start: "dblclick",
    leave: "Escape",
    async check(field) {
      expect(await field.evaluate((el) => getComputedStyle(el).whiteSpace)).toBe(
        autoWidth ? "pre" : "pre-wrap",
      );
    },
  };
}

// A mind map: the centre, a pill to each side, short words under each.
const MIND_ROOT = {
  id: "root",
  text: "Тема",
  children: [
    {
      id: "goals",
      text: "Цели",
      children: [
        { id: "goal", text: "Цели", children: [{ id: "aim", text: "Срок", children: [] }] },
      ],
    },
    { id: "risks", text: "Риски", children: [{ id: "risk", text: "Цели", children: [] }] },
  ],
};
const MIND_AT = { x: 96, y: 96 };
const mindLayout = layoutMindmap(parseMindmap({ root: MIND_ROOT }), MIND_AT);
const mindNodes: StoredNode[] = [
  {
    id: "frame",
    type: "frame",
    text: "Карта",
    x: MIND_AT.x - 32,
    y: MIND_AT.y - 32,
    width: mindLayout.width + 64,
    height: mindLayout.height + 64,
  },
  {
    id: "map",
    type: "mindmap",
    parent: "frame",
    ...MIND_AT,
    width: mindLayout.width,
    height: mindLayout.height,
    mindmap: { root: MIND_ROOT },
  },
];

// `weight`: the words' weight on the canvas (render-mindmap.ts).
function mindCase(title: string, item: string, weight: string, side?: 1 | -1): Case {
  const laid = mindLayout.nodes.find(
    (node) => node.node.id === item && (side === undefined || node.side === side),
  );
  if (!laid) throw new Error(`No ${item} in the mind map`);
  const { box } = laid;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  return {
    title,
    nodes: mindNodes,
    focus: centre,
    // The node's box (its selection ring is outside).
    region: (view) => screenBox(view, box),
    at: centre,
    start: "F2",
    diagram: true,
    leave: "Enter",
    async check(field, view) {
      // White with the selection ring (the design's 2.8), in the canvas'
      // weight; its words no wider than the node (short words are not
      // widened: the field is their width and its padding round them).
      const style = await field.evaluate((el) => {
        const css = getComputedStyle(el);
        return {
          background: css.backgroundColor,
          ringed: Number.parseFloat(css.borderTopWidth) > 0,
          weight: css.fontWeight,
          frame:
            Number.parseFloat(css.paddingLeft) +
            Number.parseFloat(css.paddingRight) +
            Number.parseFloat(css.borderLeftWidth) +
            Number.parseFloat(css.borderRightWidth),
        };
      });
      expect({ ...style, frame: undefined }).toEqual({
        background: "rgb(255, 255, 255)",
        ringed: true,
        weight,
        frame: undefined,
      });
      const width = (await field.boundingBox())?.width ?? 0;
      expect(width - style.frame).toBeLessThanOrEqual(box.width * view.zoom);
    },
  };
}

// The words' width in a font, as the canvas measures them: unhinted
// (render.ts unhintCanvasText), with the faces for their letters loaded.
async function measure(page: Page, font: string, words: string[]): Promise<number[]> {
  return page.evaluate(
    async ({ font, words }) => {
      await document.fonts.load(font, words.join(""));
      // A face just loaded may reach a canvas a frame later: measured before,
      // the words come out in the fallback font.
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const context = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
      context.textRendering = "geometricPrecision";
      context.font = font;
      return words.map((text) => context.measureText(text).width);
    },
    { font, words },
  );
}

const SANS = '"IBM Plex Sans Variable", sans-serif';

const CASES: Case[] = [
  blockCase(
    "a block's two lines",
    { width: 192, height: 96 },
    {
      text: "Текст блока\nВторая строка",
    },
  ),
  {
    // Words in a translucent colour (alpha 64/255): the field takes it with
    // its alpha, so they are as faint while edited as on the canvas.
    ...blockCase(
      "translucent words",
      { width: 320, height: 120 },
      { text: "Полупрозрачный текст", fontSize: 24, textColor: "#28211d40" },
      async (field) => {
        expect(await field.evaluate((el) => getComputedStyle(el).color)).toBe(
          "rgba(40, 33, 29, 0.25)",
        );
      },
    ),
    ink: INK * (64 / 255),
    // Clear of the editing ring's faint halo round the block's corners
    // (faint ink is told from the blank by as little).
    region: (view, nodes) => screenBox(view, nodes[0] as Box, 16 * view.zoom),
  },
  {
    // As wide as bold words are at 600 (the canvas' weight) and narrower
    // than at 700: they stay on one line only if the field is semibold too.
    ...blockCase("bold words at the wrap boundary", { width: 0, height: 64 }, {}, async (field) => {
      expect(
        await field
          .locator("b")
          .first()
          .evaluate((el) => getComputedStyle(el).fontWeight),
      ).toBe("600");
    }),
    async nodes(page) {
      const words = "Жирный текст";
      // Measured again until the face has reached the canvas (until then
      // both weights measure alike, in the fallback font).
      let fits = 0;
      let bold = 0;
      await expect
        .poll(
          async () => {
            const [semibold = 0, ...pieces] = await measure(page, `600 14px ${SANS}`, [
              words,
              "Жирный",
              " ",
              "текст",
            ]);
            [bold = 0] = await measure(page, `700 14px ${SANS}`, [words]);
            fits = Math.max(
              semibold,
              pieces.reduce((sum, w) => sum + w, 0),
            );
            return bold - fits;
          },
          { message: "bold must be wider than semibold" },
        )
        .toBeGreaterThan(0.6);
      const width = 16 + fits + (bold - fits) / 2;
      return [
        {
          id: "block",
          type: "rect",
          ...BLOCK,
          width,
          height: 64,
          text: words,
          rich: [{ runs: [{ text: words, b: true }] }],
        },
      ];
    },
    // About 115 px wide.
    focus: { x: BLOCK.x + 56, y: BLOCK.y + 32 },
    at: { x: BLOCK.x + 56, y: BLOCK.y + 32 },
  },
  {
    // The second line starts with «j» in the mono face, its tail a hairline
    // 3 px long: the field draws it in full ink, the canvas from a texture
    // between pixels a shade softer, under INK (at 100 %: on Linux all of
    // it, on macOS 2 px), so the edge goes that far though every letter
    // takes the same columns.
    ...blockCase(
      "inline code",
      { width: 192, height: 96 },
      {
        text: "Сначала fetch(), затем json() и render() в конце",
        rich: [
          {
            runs: [
              { text: "Сначала " },
              { text: "fetch()", code: true },
              { text: ", затем " },
              { text: "json()", code: true },
              { text: " и " },
              { text: "render()", code: true },
              { text: " в конце" },
            ],
          },
        ],
      },
      async (field, view) => {
        // The patch reaches past the words without taking room.
        const code = await field
          .locator("code")
          .first()
          .evaluate((el) => {
            const css = getComputedStyle(el);
            return [css.paddingLeft, css.marginLeft].map((value) => Number.parseFloat(value));
          });
        expect(code[0]).toBeCloseTo(2 * view.zoom, 3);
        expect((code[0] ?? 0) + (code[1] ?? 0)).toBeCloseTo(0, 3);
      },
    ),
    edges: 3,
  },
  blockCase(
    "bullet and numbered lists",
    { width: 192, height: 112 },
    {
      textAlign: "left",
      text: "Первый пункт\nВторой\nШаг один\nШаг два",
      rich: [
        { list: "bullet", runs: [{ text: "Первый пункт" }] },
        { list: "bullet", runs: [{ text: "Второй" }] },
        { list: "number", runs: [{ text: "Шаг один" }] },
        { list: "number", runs: [{ text: "Шаг два" }] },
      ],
    },
  ),
  // A ticked task with a highlight and code, one to do under it: the field
  // fades the ticked words and their strike as the canvas does, not their
  // highlight, code patch or box (these stay in «blank», so a fainter one
  // in the field would weigh in the view's ink).
  blockCase(
    "a ticked task with a highlight",
    { width: 192, height: 96 },
    {
      textAlign: "left",
      text: "Задача и код\nСледующая",
      rich: [
        {
          list: "check",
          done: true,
          runs: [{ text: "Задача", bg: "#fcf3d2" }, { text: " и " }, { text: "код", code: true }],
        },
        { list: "check", runs: [{ text: "Следующая" }] },
      ],
    },
  ),
  blockCase(
    "a word longer than the block",
    { width: 128, height: 96 },
    {
      text: "Сверхдлиннаяаббревиатурабезпробелов",
    },
  ),
  lineCase("a line's label", { text: "Метка" }, 1),
  lineCase("a line's two-line label, line height 2", { text: "Первая\nВторая", lineHeight: 2 }, 2),
  {
    title: "a frame's name",
    nodes: [{ id: "frame", type: "frame", text: "Фрейм параметров", ...FRAME }],
    focus: { x: FRAME.x, y: FRAME.y },
    // The name above the frame, screen-sized, from its left edge, 4 px over
    // the frame's edge.
    region: (view) => {
      const corner = screen(view, FRAME);
      return { x: corner.x - 2, y: corner.y - 24, width: 200, height: 21 };
    },
    at: { x: FRAME.x + 4, y: FRAME.y - 4 },
    start: "Enter",
    leave: "Escape",
    async check(field, view) {
      const corner = screen(view, FRAME);
      const host = await field
        .page()
        .getByRole("application", { name: "Холст страницы" })
        .boundingBox();
      const box = await field.boundingBox();
      // At the frame's left edge, as wide as the words, painting nothing.
      expect((box?.x ?? 0) - (host?.x ?? 0) - corner.x).toBeCloseTo(0, 1);
      expect(box?.width).toBeLessThan(140);
      expect(await field.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
        "rgba(0, 0, 0, 0)",
      );
    },
  },
  textCase("a text's wrapped words", { width: 160, height: 54, textAlign: "left" }),
  textCase("an auto-width text, centred", { width: 240, height: 36, textAlign: "center" }, true),
  mindCase("a mind map's centre", "root", "600"),
  mindCase("short words on a right branch", "goal", "500", 1),
  mindCase("short words on a left branch", "risk", "500", -1),
  mindCase("small words a level further", "aim", "400", 1),
];

// Zooms the view by `factor` about `anchor` (screen px in the canvas), as a
// ⌘/Ctrl+wheel does (editor.ts wheelZoomFactor: e^(−deltaY / 100)).
async function zoomBy(page: Page, host: Box, view: View, anchor: Point, factor: number) {
  await page.mouse.move(host.x + anchor.x, host.y + anchor.y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -100 * Math.log(factor));
  await page.keyboard.up("Control");
  const zoom = view.zoom * factor;
  const world = { x: (anchor.x - view.x) / view.zoom, y: (anchor.y - view.y) / view.zoom };
  const next = { zoom, x: anchor.x - world.x * zoom, y: anchor.y - world.y * zoom };
  // The toolbar's zoom button shows it.
  await expect(page.locator("[data-toolbar-slot=zoom]")).toHaveText(`${Math.round(zoom * 100)}%`);
  return next;
}

// A screenshot of a part of the canvas (screen px in it), as base64 PNG.
async function shot(page: Page, host: Box, region: Box): Promise<string> {
  const x = Math.floor(host.x + region.x);
  const y = Math.floor(host.y + region.y);
  const clip = {
    x,
    y,
    width: Math.ceil(host.x + region.x + region.width) - x,
    height: Math.ceil(host.y + region.y + region.height) - y,
  };
  return (await page.screenshot({ clip, caret: "hide", animations: "disabled" })).toString(
    "base64",
  );
}

// Where some words' ink is (px in the region): its box, and its middle
// weighted by how dark it is (blur moves the box's edges, not the middle);
// and how much of it there is (how dark, over how many pixels).
interface Ink extends Box {
  centre: Point;
  mass: number;
}

interface Inks {
  view: Ink | null;
  field: Ink | null;
  // How many pixels changed after leaving editing.
  changed: number;
}

// The inks of the shots (decoded in the browser: no PNG reader here).
// `threshold`: how much a pixel must differ to be ink (see INK).
function inks(
  page: Page,
  shots: { view: string; field: string; chrome: string; blank: string; after: string },
  threshold = INK,
) {
  return page.evaluate(
    async ({ shots, threshold }) => {
      const pixels = async (data: string) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d") as CanvasRenderingContext2D;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      };
      const [view, field, chrome, blank, after] = await Promise.all([
        pixels(shots.view),
        pixels(shots.field),
        pixels(shots.chrome),
        pixels(shots.blank),
        pixels(shots.after),
      ]);
      const difference = (a: ImageData, b: ImageData, i: number) =>
        Math.max(
          Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0)),
          Math.abs((a.data[i + 1] ?? 0) - (b.data[i + 1] ?? 0)),
          Math.abs((a.data[i + 2] ?? 0) - (b.data[i + 2] ?? 0)),
        );
      const ink = (a: ImageData, b: ImageData) => {
        let [left, top, right, bottom] = [Infinity, Infinity, -1, -1];
        let [sum, sumX, sumY] = [0, 0, 0];
        for (let y = 0; y < a.height; y++) {
          for (let x = 0; x < a.width; x++) {
            const d = difference(a, b, (y * a.width + x) * 4);
            if (d > threshold / 3) {
              sum += d;
              sumX += d * (x + 0.5);
              sumY += d * (y + 0.5);
            }
            if (d > threshold) {
              left = Math.min(left, x);
              top = Math.min(top, y);
              right = Math.max(right, x + 1);
              bottom = Math.max(bottom, y + 1);
            }
          }
        }
        return right < 0
          ? null
          : {
              x: left,
              y: top,
              width: right - left,
              height: bottom - top,
              centre: { x: sumX / sum, y: sumY / sum },
              mass: sum,
            };
      };
      let changed = 0;
      for (let i = 0; i < view.data.length; i += 4) {
        if (difference(after, view, i) > threshold) changed++;
      }
      return { view: ink(view, blank), field: ink(field, chrome), changed };
    },
    { shots, threshold },
  ) as Promise<Inks>;
}

const edges = (box: Box): [number, number, number, number] => [
  box.x,
  box.y,
  box.x + box.width,
  box.y + box.height,
];

const inkText = (ink: Ink | null) =>
  ink
    ? `[${edges(ink).join(", ")}] middle (${ink.centre.x.toFixed(2)}, ${ink.centre.y.toFixed(2)})`
    : "none";

for (const item of CASES) {
  test(`entering and leaving editing moves nothing: ${item.title}`, async ({ page, api }) => {
    test.setTimeout(90_000);
    await page.goto("/");
    const nodes = typeof item.nodes === "function" ? await item.nodes(page) : item.nodes;
    const projectId = await api.importPages(`e2e text parity: ${item.title}`, [
      { name: "Текст", nodes },
    ]);
    try {
      const [first] = await api.listPages(projectId);
      const canvas = await openPage(page, projectId, first?.id);
      await page.evaluate(() => document.fonts.ready);
      const host = (await canvas.host.boundingBox()) as Box;
      // An empty spot of the canvas: the pointer rests there (no hover
      // outline, no «+» round a block), a click there selects nothing.
      const empty = { x: host.x + 12, y: host.y + host.height - 12 };
      const field = page.locator(
        ".rich-editor, textarea[aria-label='Текст фигуры'], input[aria-label='Текст узла']",
      );
      let view = START;
      for (const zoom of ZOOMS) {
        // Live: a reconnect makes the page read-only for a moment.
        await canvas.waitReady();
        if (zoom !== view.zoom) {
          view = await zoomBy(page, host, view, screen(view, item.focus), zoom / view.zoom);
        }
        const region = item.region(view, nodes);
        const at = screen(view, item.at);
        const press = { x: host.x + at.x, y: host.y + at.y };
        // The view: a block unselected, the rest picked (in a diagram, its
        // edit mode entered first: the first press picks the diagram whole).
        if (item.start !== "dblclick") await page.mouse.click(press.x, press.y);
        const crumbs = page.getByRole("button", { name: /Esc — выйти/ });
        if (item.diagram && !(await crumbs.isVisible())) {
          await page.keyboard.press("Enter");
          await expect(crumbs).toBeVisible();
          await page.mouse.click(press.x, press.y);
        }
        await page.mouse.move(empty.x, empty.y);
        // Labels are drawn sharp again a moment after a zoom.
        await page.waitForTimeout(400);
        const viewShot = await shot(page, host, region);
        if (item.start === "dblclick") {
          await page.mouse.dblclick(press.x, press.y);
          await page.mouse.move(empty.x, empty.y);
        } else {
          await page.keyboard.press(item.start);
        }
        await expect(field).toBeFocused();
        await item.check?.(field, view);
        const fieldShot = await shot(page, host, region);
        // The words are compared with the field's own look under them, the
        // canvas' words with the canvas under the field.
        const words = await page.addStyleTag({ content: CLEAR_WORDS });
        const chromeShot = await shot(page, host, region);
        await words.evaluate((style) => (style as Element).remove());
        const clear = await page.addStyleTag({ content: CLEAR_FIELD });
        const blankShot = await shot(page, host, region);
        await clear.evaluate((style) => (style as Element).remove());
        await page.keyboard.press(item.leave);
        await expect(field).toHaveCount(0);
        // A block unselected again, as it was.
        if (item.start === "dblclick") await page.mouse.click(empty.x, empty.y);
        await page.waitForTimeout(100);
        const afterShot = await shot(page, host, region);

        const found = await inks(
          page,
          {
            view: viewShot,
            field: fieldShot,
            chrome: chromeShot,
            blank: blankShot,
            after: afterShot,
          },
          item.ink,
        );
        const { view: drawn, field: typed } = found;
        const weight = drawn && typed ? typed.mass / drawn.mass : Number.NaN;
        const where = `${item.title} at ${zoom * 100}%: view ${inkText(drawn)}, field ${inkText(typed)}, weight ${weight.toFixed(2)}, changed after ${found.changed}`;
        test.info().annotations.push({ type: "parity", description: where });
        expect(drawn, `the canvas draws the words (${where})`).not.toBeNull();
        expect(typed, `the field shows them (${where})`).not.toBeNull();
        if (!drawn || !typed) continue;
        const typedEdges = edges(typed);
        const moved = Math.max(
          ...edges(drawn).map((edge, i) => Math.abs(edge - (typedEdges[i] ?? edge))),
        );
        const shifted = Math.max(
          Math.abs(drawn.centre.x - typed.centre.x),
          Math.abs(drawn.centre.y - typed.centre.y),
        );
        const allowed = item.edges ?? EDGES;
        if (moved > allowed || shifted > CENTRE) {
          // What was compared, to look at.
          for (const [name, data] of Object.entries({
            viewShot,
            fieldShot,
            chromeShot,
            blankShot,
          })) {
            await test.info().attach(`${zoom * 100}% ${name}.png`, {
              body: Buffer.from(data, "base64"),
              contentType: "image/png",
            });
          }
        }
        expect.soft(shifted, `the words' middle (${where})`).toBeLessThanOrEqual(CENTRE);
        expect.soft(moved, `the words' edges (${where})`).toBeLessThanOrEqual(allowed);
        expect.soft(weight, `the words' weight (${where})`).toBeGreaterThanOrEqual(WEIGHT[0]);
        expect.soft(weight, `the words' weight (${where})`).toBeLessThanOrEqual(WEIGHT[1]);
        expect.soft(found.changed, `leaving editing draws the same (${where})`).toBe(0);
      }
    } finally {
      await api.deleteProject(projectId);
    }
  });
}

// A block whose words are translucent (#28211d40): while they are edited the
// field shows them faint and pieces with a colour of their own opaque, the
// toolbar shows the label's colour as it is; typing, a new paragraph and bold
// keep the pieces as they are, the label's colour stays the block's own (not
// a mark on its words) and the words with their own colour keep it.
test("translucent words keep their colour through typing and formatting", async ({ page, api }) => {
  const block = { x: 0, y: 0, width: 320, height: 160 };
  const projectId = await api.importPages("e2e text parity: translucent words", [
    {
      name: "Текст",
      nodes: [
        {
          id: "block",
          type: "rect",
          ...block,
          textColor: "#28211d40",
          text: "Синий и полупрозрачный",
          rich: [{ runs: [{ text: "Синий", color: "#1d4ed8" }, { text: " и полупрозрачный" }] }],
        },
      ],
    },
  ]);
  try {
    const [first] = await api.listPages(projectId);
    const canvas = await openPage(page, projectId, first?.id);
    const centre = await canvas.world({ x: block.width / 2, y: block.height / 2 });
    await page.mouse.dblclick(centre.x, centre.y);
    const field = page.getByRole("textbox", { name: "Текст блока" });
    await expect(field).toBeFocused();
    const colour = (target: Locator) =>
      target.evaluate((el) => getComputedStyle(el).color as string);
    await expect.poll(() => colour(field)).toBe("rgba(40, 33, 29, 0.25)");
    expect(await colour(field.locator("span").first())).toBe("rgb(29, 78, 216)");
    // The toolbar's colour bar: the label's own colour where the caret is.
    const bar = page
      .getByRole("button", { name: "Цвет текста", exact: true })
      .locator("span[style]");
    await expect
      .poll(() => bar.evaluate((el) => getComputedStyle(el).backgroundColor))
      .toBe("rgba(40, 33, 29, 0.25)");

    // The caret is at the end: more words, a new paragraph, a bold word.
    await page.keyboard.type(" текст");
    await page.keyboard.press("Enter");
    await page.keyboard.type("строка");
    for (const _ of "строка") await page.keyboard.press("Shift+ArrowLeft");
    await page.keyboard.press("ControlOrMeta+B");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.type(" ещё");
    await page.keyboard.press("Escape");
    await expect(field).toHaveCount(0);

    await expect
      .poll(async () => {
        const stored = await api.storedNodes(projectId, first?.id as string);
        const node = stored.find((candidate) => candidate.id === "block");
        return { textColor: node?.textColor, text: node?.text, rich: node?.rich };
      })
      .toEqual({
        textColor: "#28211d40",
        text: "Синий и полупрозрачный текст\nстрока ещё",
        rich: [
          { runs: [{ text: "Синий", color: "#1d4ed8" }, { text: " и полупрозрачный текст" }] },
          { runs: [{ text: "строка ещё", b: true }] },
        ],
      });
  } finally {
    await api.deleteProject(projectId);
  }
});

// The darkest channel of any pixel on screen in a box (page px): 255 where
// nothing but white paper shows.
async function darkest(page: Page, box: Box): Promise<number> {
  const shot = await page.screenshot({ clip: box, caret: "hide", animations: "disabled" });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d") as CanvasRenderingContext2D;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    let min = 255;
    for (let i = 0; i < pixels.length; i += 4) {
      min = Math.min(min, pixels[i] ?? 255, pixels[i + 1] ?? 255, pixels[i + 2] ?? 255);
    }
    return min;
  }, shot.toString("base64"));
}

// Words given a clear colour on purpose (#dc262600, alpha 0) stay hidden:
// typing and formatting elsewhere in the block keep the colour on them (the
// browser reads it back as rgba(…, 0), no colour it is not), so do undo and
// redo, and after a reload the canvas still draws nothing there. A highlight
// is still taken off with «Нет», and where there is none «Нет» is the one
// shown picked.
test("words in a clear colour stay hidden through typing, formatting, undo and reload", async ({
  page,
  api,
}) => {
  // On white paper (no canvas dots behind the words).
  const block = { x: 0, y: 0, width: 320, height: 96 };
  const marked = { x: 0, y: 160, width: 320, height: 96 };
  const hidden = { text: "Скрыто", color: "#dc262600" };
  const projectId = await api.importPages("e2e text parity: clear words", [
    {
      name: "Текст",
      nodes: [
        {
          id: "block",
          type: "rect",
          ...block,
          fillStyle: "solid",
          text: "Скрыто и видно",
          rich: [{ runs: [hidden, { text: " и видно" }] }],
        },
        {
          id: "marked",
          type: "rect",
          ...marked,
          fillStyle: "solid",
          text: "Жёлтый фон",
          rich: [{ runs: [{ text: "Жёлтый", bg: "#facc15" }, { text: " фон" }] }],
        },
      ],
    },
  ]);
  try {
    const [first] = await api.listPages(projectId);
    const pageId = first?.id as string;
    const stored = async (id: string) => {
      const node = (await api.storedNodes(projectId, pageId)).find((n) => n.id === id);
      return { text: node?.text, rich: node?.rich };
    };
    const canvas = await openPage(page, projectId, pageId);
    const field = page.getByRole("textbox", { name: "Текст блока" });
    const edit = async (box: Box) => {
      const centre = await canvas.world({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
      await page.mouse.dblclick(centre.x, centre.y);
      await expect(field).toBeFocused();
    };
    const leave = async () => {
      await page.keyboard.press("Escape");
      await expect(field).toHaveCount(0);
    };
    // An empty spot of the canvas (a click there selects nothing).
    const host = (await canvas.host.boundingBox()) as Box;
    const empty = { x: host.x + 12, y: host.y + host.height - 12 };

    await edit(block);
    expect(
      await field
        .locator("span")
        .first()
        .evaluate((el) => getComputedStyle(el).color),
    ).toBe("rgba(220, 38, 38, 0)");
    // The caret is at the end: «!» typed there, then those words made bold.
    await page.keyboard.type("!");
    for (const _ of "видно!") await page.keyboard.press("Shift+ArrowLeft");
    await page.keyboard.press("ControlOrMeta+B");
    await leave();
    const typed = {
      text: "Скрыто и видно!",
      rich: [{ runs: [hidden, { text: " и " }, { text: "видно!", b: true }] }],
    };
    await expect.poll(() => stored("block")).toEqual(typed);
    // The whole edit is one step back, and forward again.
    await page.keyboard.press("ControlOrMeta+Z");
    await expect
      .poll(() => stored("block"))
      .toEqual({ text: "Скрыто и видно", rich: [{ runs: [hidden, { text: " и видно" }] }] });
    await page.keyboard.press("ControlOrMeta+Shift+Z");
    await expect.poll(() => stored("block")).toEqual(typed);

    // Reloaded: still hidden while edited, and on the canvas where the field
    // showed the word (the bold words beside it are drawn).
    await page.reload();
    await canvas.waitReady();
    await edit(block);
    const word = (selector: string) =>
      field.locator(selector).first().boundingBox() as Promise<Box>;
    const [hiddenBox, boldBox] = [await word("span"), await word("b")];
    expect(
      await field
        .locator("span")
        .first()
        .evaluate((el) => getComputedStyle(el).color),
    ).toBe("rgba(220, 38, 38, 0)");
    await leave();
    await page.mouse.click(empty.x, empty.y);
    await expect.poll(() => darkest(page, boldBox)).toBeLessThan(128);
    expect(await darkest(page, hiddenBox)).toBeGreaterThan(240);
    expect(await stored("block")).toEqual(typed);

    // A highlight: picked where the caret is in it, «Нет» takes it off.
    await edit(marked);
    await page.keyboard.press("Home");
    for (const _ of "Жёлтый") await page.keyboard.press("Shift+ArrowRight");
    const toolbar = page.getByRole("toolbar", { name: "Форматирование текста" });
    await toolbar.getByRole("button", { name: "Выделение текста" }).click();
    const none = page.getByRole("button", { name: "Нет", exact: true });
    await expect(none).toHaveAttribute("aria-pressed", "false");
    await none.click();
    await expect.poll(() => stored("marked")).toEqual({ text: "Жёлтый фон", rich: undefined });
    await toolbar.getByRole("button", { name: "Выделение текста" }).click();
    await expect(none).toHaveAttribute("aria-pressed", "true");
    await leave();
    expect(await stored("marked")).toEqual({ text: "Жёлтый фон", rich: undefined });
  } finally {
    await api.deleteProject(projectId);
  }
});

// Spots of screenshots of one part of the screen compared: for each box
// (px in the shots), its average colour in the first shot and how far the
// others' pixels are from the first's there (the largest channel difference).
function spots(page: Page, shots: string[], boxes: Record<string, Box>) {
  return page.evaluate(
    async ({ shots, boxes }) => {
      const images = await Promise.all(
        shots.map(async (data) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext("2d") as CanvasRenderingContext2D;
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        }),
      );
      const [first, ...others] = images as [ImageData, ...ImageData[]];
      const result: Record<string, { colour: number[]; apart: number }> = {};
      for (const [name, box] of Object.entries(boxes)) {
        const sum = [0, 0, 0];
        let count = 0;
        let apart = 0;
        for (let y = Math.round(box.y); y < Math.round(box.y + box.height); y++) {
          for (let x = Math.round(box.x); x < Math.round(box.x + box.width); x++) {
            const i = (y * first.width + x) * 4;
            for (let c = 0; c < 3; c++) {
              const value = first.data[i + c] ?? 0;
              sum[c] = (sum[c] ?? 0) + value;
              for (const other of others) {
                apart = Math.max(apart, Math.abs((other.data[i + c] ?? 0) - value));
              }
            }
            count++;
          }
        }
        result[name] = { colour: sum.map((value) => Math.round(value / count)), apart };
      }
      return result;
    },
    { shots, boxes },
  );
}

// A ticked task (here with a strong highlight) while it is edited: its words
// and their strike fade as on the canvas, its highlight and its box do not —
// they stay as they are drawn, before and after (the field faded the whole
// item). Compared where no letters are: the highlight above the words (in
// small letters with no ascenders), the box's middle.
test("a ticked task keeps its highlight and box while edited", async ({ page, api }) => {
  const block = { x: 0, y: 64, width: 256, height: 96 };
  const fontSize = 14;
  const projectId = await api.importPages("e2e text parity: ticked task", [
    {
      name: "Текст",
      nodes: [
        {
          id: "block",
          type: "rect",
          ...block,
          fillStyle: "solid",
          textAlign: "left",
          text: "задача и код",
          rich: [
            {
              list: "check",
              done: true,
              runs: [
                { text: "задача", bg: "#facc15" },
                { text: " и " },
                { text: "код", code: true },
              ],
            },
          ],
        },
      ],
    },
  ]);
  try {
    const [first] = await api.listPages(projectId);
    const canvas = await openPage(page, projectId, first?.id);
    await page.evaluate(() => document.fonts.ready);
    const host = (await canvas.host.boundingBox()) as Box;
    const empty = { x: host.x + 12, y: host.y + host.height - 12 };
    const corner = await canvas.world({ x: block.x, y: block.y });
    const area = { ...corner, width: block.width, height: block.height };
    const take = async () =>
      (await page.screenshot({ clip: area, caret: "hide", animations: "disabled" })).toString(
        "base64",
      );
    await page.mouse.move(empty.x, empty.y);
    await page.waitForTimeout(400);
    const view = await take();

    const centre = await canvas.world({
      x: block.x + block.width / 2,
      y: block.y + block.height / 2,
    });
    await page.mouse.dblclick(centre.x, centre.y);
    await page.mouse.move(empty.x, empty.y);
    const field = page.getByRole("textbox", { name: "Текст блока" });
    await expect(field).toBeFocused();
    const mark = (await field.locator("span").first().boundingBox()) as Box;
    const item = (await field.locator("li").first().boundingBox()) as Box;
    const edited = await take();
    await page.keyboard.press("Escape");
    await expect(field).toHaveCount(0);
    await page.mouse.click(empty.x, empty.y);
    await page.waitForTimeout(100);
    const after = await take();

    // The box: 0.95 em, 1.4 em left of the words, centred on the line.
    const box = 0.95 * fontSize;
    const found = await spots(page, [view, edited, after], {
      highlight: {
        x: mark.x - area.x + 2,
        y: mark.y - area.y + 2,
        width: mark.width - 4,
        height: 3,
      },
      box: {
        x: item.x - area.x - 1.4 * fontSize + box / 2 - 2,
        y: item.y - area.y + (fontSize * 1.25) / 2 - 2,
        width: 4,
        height: 4,
      },
    });
    // What is compared: the highlight's yellow, the box's ink (#28211d).
    expect(found.highlight?.colour).toEqual([250, 204, 21]);
    expect(Math.max(...(found.box?.colour ?? [255]))).toBeLessThan(48);
    expect(found.highlight?.apart, "the highlight while edited").toBeLessThanOrEqual(2);
    expect(found.box?.apart, "the box while edited").toBeLessThanOrEqual(8);
  } finally {
    await api.deleteProject(projectId);
  }
});

// A frame's name far longer than the frame: drawn cut with an ellipsis to the
// frame's width, it is renamed in a field no wider than
// that, which scrolls to keep the caret in view (editor.ts positionFrameName,
// label-layout.ts frameNameFieldWidth) — so the next frame's name stays
// clear — and holds the whole name, not the ellipsis.
test("a long frame name is renamed within its frame's width, scrolling", async ({ page, api }) => {
  test.setTimeout(90_000);
  const name = "Очень длинное название фрейма для общей схемы";
  const narrow = { x: 64, y: 128, width: 120, height: 160 };
  const next = { x: 208, y: 128, width: 224, height: 160 };
  const nodes: StoredNode[] = [
    { id: "narrow", type: "frame", text: name, ...narrow },
    { id: "next", type: "frame", text: "Соседний фрейм", ...next },
  ];
  await page.goto("/");
  const projectId = await api.importPages("e2e text parity: long frame name", [
    { name: "Текст", nodes },
  ]);
  try {
    const [first] = await api.listPages(projectId);
    const canvas = await openPage(page, projectId, first?.id);
    await page.evaluate(() => document.fonts.ready);
    const host = (await canvas.host.boundingBox()) as Box;
    const empty = { x: host.x + 12, y: host.y + host.height - 12 };
    const field = page.locator("textarea[aria-label='Текст фигуры']");
    // The name's line over a frame's top-left corner (screen px in the canvas).
    const nameRegion = (corner: Point, width: number): Box => ({
      x: corner.x - 2,
      y: corner.y - 24,
      width: width + 4,
      height: 21,
    });
    const scroll = () =>
      field.evaluate((el) => {
        const area = el as HTMLTextAreaElement;
        return {
          left: area.scrollLeft,
          max: area.scrollWidth - area.clientWidth,
          caret: area.selectionStart,
          length: area.value.length,
        };
      });
    let view = START;
    for (const zoom of ZOOMS) {
      await canvas.waitReady();
      if (zoom !== view.zoom) {
        view = await zoomBy(page, host, view, screen(view, narrow), zoom / view.zoom);
      }
      const corner = screen(view, narrow);
      const width = narrow.width * view.zoom;
      const own = nameRegion(corner, width);
      const theirs = nameRegion(screen(view, next), 200);
      // Picked by its name, then renamed.
      await page.mouse.click(host.x + corner.x + 4, host.y + corner.y - 10);
      await page.mouse.move(empty.x, empty.y);
      await page.waitForTimeout(400);
      const viewShot = await shot(page, host, own);
      const theirView = await shot(page, host, theirs);
      await page.keyboard.press("Enter");
      await expect(field).toBeFocused();
      await expect(field).toHaveValue(name);

      // Within the room the drawn name has: from the frame's left edge to its
      // right edge (the next frame's name starts further on).
      const box = (await field.boundingBox()) as Box;
      const where = `at ${zoom * 100}%: field [${box.x - host.x}, ${box.x - host.x + box.width}], frame [${corner.x}, ${corner.x + width}]`;
      expect(box.x - host.x, where).toBeCloseTo(corner.x, 0);
      expect(box.x - host.x + box.width, where).toBeLessThanOrEqual(corner.x + width + 0.5);
      // The caret at the end, in view; Home and End scroll to either end.
      const start = await scroll();
      test.info().annotations.push({
        type: "rename",
        description: `${where}, scrolled ${start.left} of ${start.max}`,
      });
      expect(start.max, where).toBeGreaterThan(0);
      expect(start.caret).toBe(start.length);
      expect(start.left, where).toBeGreaterThanOrEqual(start.max - 1);
      await page.keyboard.press("Home");
      await expect.poll(scroll).toMatchObject({ left: 0, caret: 0 });
      await page.keyboard.press("End");
      await expect.poll(async () => (await scroll()).left).toBeGreaterThanOrEqual(start.max - 1);
      // The next frame's name is not covered.
      const theirEdit = await shot(page, host, theirs);

      await page.keyboard.press("Escape");
      await expect(field).toHaveCount(0);
      await page.waitForTimeout(100);
      const afterShot = await shot(page, host, own);
      const covered = await inks(page, {
        view: theirView,
        field: theirEdit,
        chrome: theirEdit,
        blank: theirEdit,
        after: theirEdit,
      });
      expect(covered.changed, `the next frame's name while renaming ${where}`).toBe(0);
      const restored = await inks(page, {
        view: viewShot,
        field: afterShot,
        chrome: afterShot,
        blank: afterShot,
        after: afterShot,
      });
      expect(restored.changed, `leaving renaming draws the same ${where}`).toBe(0);
    }

    // Typing past the room keeps the caret in view; the whole name is kept.
    await page.keyboard.press("Enter");
    await expect(field).toBeFocused();
    const before = await scroll();
    await page.keyboard.type(" и ещё");
    await expect
      .poll(async () => {
        const after = await scroll();
        return after.left > before.left && after.left >= after.max - 1;
      })
      .toBe(true);
    await page.keyboard.press("Escape");
    await expect
      .poll(async () => {
        const stored = await api.storedNodes(projectId, first?.id as string);
        return stored.find((node) => node.id === "narrow")?.text;
      })
      .toBe(`${name} и ещё`);
  } finally {
    await api.deleteProject(projectId);
  }
});

// The page loaded anew while a block's text is being edited (the server
// refused a change: the canvas drops its copy of the document and its
// editor): the editor goes down cleanly — the field's blur, fired by its
// removal, finds nothing left to finish (it finished editing a second time
// mid-removal and threw, so the rest of the editor was never freed).
test("an editor taken down while its text is edited goes cleanly", async ({ page, api }) => {
  const projectId = await api.importPages("e2e text parity: down while editing", [
    {
      name: "Текст",
      nodes: [{ id: "block", type: "rect", x: 0, y: 0, width: 192, height: 96, text: "Блок" }],
    },
  ]);
  try {
    const [first] = await api.listPages(projectId);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const sockets: WebSocketRoute[] = [];
    await page.routeWebSocket(isCollabSocket, (route) => {
      route.connectToServer();
      sockets.push(route);
    });
    const canvas = await openPage(page, projectId, first?.id);
    const centre = await canvas.world({ x: 96, y: 48 });
    await page.mouse.dblclick(centre.x, centre.y);
    const field = page.getByRole("textbox", { name: "Текст блока" });
    await expect(field).toBeFocused();

    for (const socket of sockets.splice(0)) {
      await socket.close(DOCUMENT_TOO_LARGE);
    }
    await expect(field).toHaveCount(0);
    await canvas.waitReady();
    expect(errors).toEqual([]);
    // The new editor works.
    await page.mouse.dblclick(centre.x, centre.y);
    await expect(field).toBeFocused();
    await expect(field).toHaveText("Блок");
  } finally {
    await api.deleteProject(projectId);
  }
});
