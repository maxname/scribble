// Board 3 «Хелперы на канвасе»: a dragged block is lifted off the page (3.4),
// flowchart forms are flat and a link between two of them lying diagonally
// takes one bend (3.6).
import type { StoredNode } from "./support/api.ts";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

const brightness = (rgb: [number, number, number]) => rgb[0] + rgb[1] + rgb[2];

test("a dragged block is lifted by a soft shadow, gone when it is dropped", async ({
  page,
  createProject,
}) => {
  const nodes: StoredNode[] = [
    { id: "a", type: "rect", text: "ClickHouse", x: 0, y: 0, width: 192, height: 64 },
  ];
  const project = await createProject({ pages: [{ name: "Тень", nodes }] });
  const canvas = await openPage(page, project.id, project.pageId);
  // 8 px under the block's bottom edge, near its left end (clear of the size
  // chip under the middle of a selected block).
  const below = await canvas.world({ x: 14, y: 72 });
  const before = brightness(await canvas.pixel(below));
  const grab = await canvas.world({ x: 48, y: 32 });
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  // Away and back: the block where it was, still held.
  await page.mouse.move(grab.x + 40, grab.y + 4, { steps: 6 });
  await page.mouse.move(grab.x + 1, grab.y + 1, { steps: 6 });
  await expect.poll(async () => brightness(await canvas.pixel(below))).toBeLessThan(before - 6);
  await page.mouse.up();
  await expect.poll(async () => brightness(await canvas.pixel(below))).toBe(before);
});

test("flowchart forms are flat; a link between diagonal steps takes one bend", async ({
  page,
  createProject,
}) => {
  const tone = { strokeColor: "#7fa0da", fillColor: "#e6eefb", textColor: "#1e3a6e" };
  const nodes: StoredNode[] = [
    {
      id: "start",
      type: "shape",
      kind: "terminator",
      text: "Заявка",
      x: 0,
      y: 0,
      width: 128,
      height: 48,
      ...tone,
    },
    {
      id: "step",
      type: "shape",
      kind: "process",
      text: "Проверить",
      x: 112,
      y: 192,
      width: 144,
      height: 48,
      ...tone,
    },
    {
      id: "link",
      type: "line",
      text: "",
      x1: 64,
      y1: 48,
      x2: 184,
      y2: 192,
      routing: "orthogonal",
      startBinding: { nodeId: "start", side: null },
      endBinding: { nodeId: "step", side: null },
    },
  ];
  const project = await createProject({ pages: [{ name: "Блок-схема", nodes }] });
  const canvas = await openPage(page, project.id, project.pageId);
  // The darkest of three pixels across (a 1.5 px line may fall between two).
  const ink = async (x: number, y: number) => {
    const at = await canvas.world({ x, y });
    const values = await Promise.all(
      [-1, 0, 1].map(async (d) => brightness(await canvas.pixel({ x: at.x + d, y: at.y + d }))),
    );
    return Math.min(...values);
  };
  // Out of «Заявка»'s right side, along its middle, then down into the step's
  // top at its middle: the line passes the corner (184, 24)…
  await expect.poll(() => ink(160, 24)).toBeLessThan(400);
  await expect.poll(() => ink(184, 120)).toBeLessThan(400);
  // …and not straight down out of «Заявка»'s bottom: the bare canvas there,
  // as under the step (no ground shadow).
  const paper = await ink(600, 300);
  expect(await ink(64, 100)).toBeGreaterThanOrEqual(paper - 12);
  expect(await ink(184, 245)).toBeGreaterThanOrEqual(paper - 12);
});
