// Bundle lanes remain independently selectable, detachable and exportable.
import { readFile } from "node:fs/promises";
import type { StoredNode } from "./support/api.ts";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

function fixture(mode = "metro"): StoredNode[] {
  return [
    {
      id: "source",
      type: "rect",
      text: "Источник",
      x: 100,
      y: 200,
      width: 160,
      height: 96,
      bundle: { mode, groupBy: "contour", edgeIds: ["a", "b", "c"], elbow: "rounded", radius: 10 },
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
    })),
  ];
}
const memberIds = (nodes: StoredNode[]) =>
  (nodes.find((node) => node.id === "source")?.bundle as { edgeIds?: string[] } | null)?.edgeIds ??
  [];

test("second click selects the nearest 5px metro lane rather than its neighbour", async ({
  page,
  createProject,
}) => {
  const project = await createProject({ pages: [{ name: "Метро", nodes: fixture() }] });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  const at = await canvas.world({ x: 290, y: 243 });
  await page.mouse.click(at.x, at.y);
  for (const id of ["a", "b", "c"])
    await expect(canvas.layer(`Связь ${id}`)).toHaveAttribute("aria-pressed", "true");
  await page.mouse.click(at.x, at.y);
  await expect(canvas.layer("Связь a")).toHaveAttribute("aria-pressed", "true");
  await expect(canvas.layer("Связь b")).toHaveAttribute("aria-pressed", "false");
  await expect(canvas.layer("Связь c")).toHaveAttribute("aria-pressed", "false");
  await expect(
    canvas.panel.getByRole("button", { name: "Вынуть из пучка", exact: true }),
  ).toBeVisible();
});

test("pulling an endpoint extracts its route; dragging it onto the trunk restores both bindings and undo", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({ pages: [{ name: "Метро", nodes: fixture() }] });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.layer("Связь a").click();
  await canvas.dragWorld({ x: 600, y: 112 }, { x: 480, y: 40 });
  const stored = () => api.storedNodes(project.id, project.pageId);
  await expect.poll(async () => memberIds(await stored())).toEqual(["b", "c"]);
  await expect
    .poll(async () => (await stored()).find((node) => node.id === "a"))
    .toMatchObject({
      startBinding: { nodeId: "source" },
      endBinding: { nodeId: "t0" },
      x1: 260,
      y1: 248,
      x2: 600,
      y2: 112,
    });
  // The extracted link's original floating binding meets the target's left
  // edge above its centre. Select it again, then drag that actual endpoint.
  await canvas.layer("Связь a").click();
  await canvas.dragWorld({ x: 600, y: 133.6 }, { x: 290, y: 248 });
  await expect.poll(async () => memberIds(await stored()).sort()).toEqual(["a", "b", "c"]);
  await expect
    .poll(async () => (await stored()).find((node) => node.id === "a"))
    .toMatchObject({
      startBinding: { nodeId: "source" },
      endBinding: { nodeId: "t0" },
    });
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => memberIds(await stored())).toEqual(["b", "c"]);
});

test("a bus trunk exports to PNG together with its taps", async ({ page, createProject }) => {
  const project = await createProject({ pages: [{ name: "Шина", nodes: fixture("tree") }] });
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.toolbar.getByRole("button", { name: "Экспорт", exact: true }).click();
  await page.getByRole("menuitem", { name: "Картинка PNG…" }).click();
  const popover = page.getByRole("dialog").filter({ hasText: "Сохранить в PNG" });
  await popover.getByRole("button", { name: "1×", exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    popover.getByRole("button", { name: /^Сохранить/ }).click(),
  ]);
  const bytes = await readFile(await download.path());
  const ink = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(image, 0, 0);
    // This strip lies strictly between the source and every target/tap.
    const pixels = ctx.getImageData(185, 0, 10, image.height).data;
    let ink = 0;
    for (let i = 3; i < pixels.length; i += 4) if ((pixels[i] ?? 0) > 100) ink++;
    return ink;
  }, bytes.toString("base64"));
  expect(ink).toBeGreaterThan(10);
});
