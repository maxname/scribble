// The route «Кривая» (a line drawn as a smooth curve, square out of its
// blocks' sides) and a used port's number on its line (spec 5.5).

import type { Page } from "@playwright/test";
import { curvedPath } from "../src/canvas/curve.ts";
import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { expect, type ProjectOptions, type TestProject, test } from "./support/fixtures.ts";

// Server copies are written a moment after the edit.
const STORED = { timeout: 15_000 };

// Borderless blocks of 160 × 96: a line's attached end sits 1px off their
// box (connectors.ts ATTACH_GAP).
const BLOCK = { width: 160, height: 96, strokeStyle: "none", fillStyle: "solid", shadow: false };
const A = { x: 0, y: 0 };
const B = { x: 320, y: 256 };

// The room between a block and a port number's patch (block-ports.ts
// PORT_TAG_CLEAR; that module is not loaded here: it reads geometry.ts).
const PORT_TAG_CLEAR = 6;

// What the canvas draws: ink lines on the light paper.
const ink = ([r, g, b]: [number, number, number]) => r + g + b < 3 * 150;
const paper = ([r, g, b]: [number, number, number]) => Math.min(r, g, b) > 200;

async function open(
  page: Page,
  createProject: (options?: ProjectOptions) => Promise<TestProject>,
  nodes: StoredNode[],
) {
  const project = await createProject({ pages: [{ name: "Схема", nodes }] });
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  return { project, canvas };
}

// The pixel at a world point (the page's view is still its default).
async function pixelAt(canvas: CanvasPage, at: { x: number; y: number }) {
  return canvas.pixel(await canvas.world(at));
}

test("«Кривая» stores the curved route and draws the line off its straight chord", async ({
  page,
  api,
  createProject,
}) => {
  // From A's right side to B's top: out to the right, then down into B.
  const { project, canvas } = await open(page, createProject, [
    { id: "a", type: "rect", ...A, ...BLOCK, fillColor: "#dbeafe", text: "A" },
    { id: "b", type: "rect", ...B, ...BLOCK, fillColor: "#dcfce7", text: "B" },
    {
      id: "link",
      type: "line",
      x1: A.x + 80,
      y1: A.y + 48,
      x2: B.x + 80,
      y2: B.y + 48,
      startBinding: { nodeId: "a", side: "right" },
      endBinding: { nodeId: "b", side: "top" },
      routing: "straight",
      text: "",
    },
  ]);
  const start = { x: A.x + 160 + 1, y: A.y + 48 };
  const end = { x: B.x + 80, y: B.y - 1 };
  const chord = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  // Straight, the line runs through its chord's middle.
  await expect.poll(async () => ink(await pixelAt(canvas, chord))).toBe(true);

  const point = await canvas.world(chord);
  await page.mouse.click(point.x, point.y);
  await expect(canvas.panel.getByRole("heading", { name: "Линия", level: 2 })).toBeVisible();
  await canvas.panel.getByRole("button", { name: "Кривая", exact: true }).click();
  await expect
    .poll(
      async () =>
        (await api.storedNodes(project.id, project.pageId)).find((node) => node.id === "link")
          ?.routing,
      STORED,
    )
    .toBe("curved");

  // Unselected (a click on an empty spot) and not hovered: what is drawn is
  // the line itself.
  const away = await canvas.world({ x: -32, y: 320 });
  await page.mouse.click(away.x, away.y);
  await expect(canvas.panel.getByRole("heading", { name: "Линия", level: 2 })).toBeHidden();
  // The curve bows away from the chord: its middle is drawn, the chord's is
  // paper.
  const middle = curvedPath(start, "right", [], end, "top").mids[0] as { x: number; y: number };
  await expect.poll(async () => ink(await pixelAt(canvas, middle))).toBe(true);
  expect(paper(await pixelAt(canvas, chord)), "nothing on the straight chord").toBe(true);
});

test("a used port's number sits on its line, just out from the block", async ({
  page,
  createProject,
}) => {
  // A line from A to B's port on its left side, level with it.
  const portY = B.y + 48;
  const { canvas } = await open(page, createProject, [
    { id: "a", type: "rect", x: 0, y: B.y, ...BLOCK, fillColor: "#dbeafe", text: "A" },
    {
      id: "b",
      type: "rect",
      ...B,
      ...BLOCK,
      fillColor: "#dcfce7",
      text: "Postgres",
      ports: [{ id: "p", side: "left", t: 0.5, number: "5432", protocol: "SQL" }],
    },
    {
      id: "link",
      type: "line",
      x1: 80,
      y1: portY,
      x2: B.x,
      y2: portY,
      startBinding: { nodeId: "a", side: "right" },
      endBinding: { nodeId: "b", side: "left", port: "p" },
      routing: "straight",
      text: "SQL",
    },
  ]);
  // The line ends 1px off B (x 319). Away from the block it is ink; right by
  // the block too (the patch keeps PORT_TAG_CLEAR off it); just beyond that
  // it is under the number's white patch (its padding, clear of the words).
  const end = B.x - 1;
  await expect.poll(async () => ink(await pixelAt(canvas, { x: 200, y: portY }))).toBe(true);
  expect(ink(await pixelAt(canvas, { x: end - 3, y: portY })), "the line by the block").toBe(true);
  const [r, g, b] = await pixelAt(canvas, { x: end - PORT_TAG_CLEAR - 3, y: portY });
  expect(Math.min(r, g, b), "the patch under the number is white").toBeGreaterThan(245);
});
