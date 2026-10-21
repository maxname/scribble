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

for (const mode of ["tree", "metro"]) {
  test(`${mode} trunk grip moves only the route, persists, and undoes as one step`, async ({
    page,
    api,
    createProject,
  }) => {
    const original = fixture(mode);
    const project = await createProject({ pages: [{ name: "Магистраль", nodes: original }] });
    let canvas = await openPage(page, project.id, project.pageId);
    const click = await canvas.world({ x: 290, y: mode === "metro" ? 243 : 248 });
    await page.mouse.click(click.x, click.y);
    const grip = page.getByRole("button", { name: "Переместить ствол пучка", exact: true });
    await expect(grip).toBeVisible();
    const box = await grip.boundingBox();
    if (!box) throw new Error("missing trunk grip");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 64, box.y + box.height / 2 + 48, { steps: 8 });
    await page.mouse.up();
    const stored = () => api.storedNodes(project.id, project.pageId);
    const offset = async () =>
      (await stored()).find((node) => node.id === "source")?.bundle as {
        offset?: { x: number; y: number };
      };
    await expect.poll(async () => (await offset())?.offset).toEqual({ x: 64, y: 48 });
    for (const node of original) {
      const { bundle: _bundle, ...unchanged } = node;
      await expect
        .poll(async () => (await stored()).find((candidate) => candidate.id === node.id))
        .toMatchObject(unchanged);
    }
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await offset())?.offset).toBeUndefined();
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect.poll(async () => (await offset())?.offset).toEqual({ x: 64, y: 48 });
    canvas = await openPage(page, project.id, project.pageId);
    await canvas.showSidebar();
    await canvas.layer("Источник").click();
    await expect(grip).toBeVisible();
    // The middle lane/spine moved down to y296. Clear selection to inspect
    // the actual strokes rather than the violet selection overlay.
    await page.keyboard.press("Escape");
    const moved = await canvas.world({ x: 340, y: 296 });
    await expect.poll(async () => (await canvas.pixel(moved))[0]).toBeLessThan(180);
    await canvas.toolbar.getByRole("button", { name: "Экспорт", exact: true }).click();
    await page.getByRole("menuitem", { name: "Картинка PNG…" }).click();
    const png = page.getByRole("dialog").filter({ hasText: "Сохранить в PNG" });
    await png.getByRole("button", { name: "1×", exact: true }).click();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      png.getByRole("button", { name: /^Сохранить/ }).click(),
    ]);
    const bytes = await readFile(await download.path());
    const shiftedInk = await page.evaluate(async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      ctx.drawImage(image, 0, 0);
      // This box surrounds the moved stem (world 340,296), away from nodes.
      const pixels = ctx.getImageData(235, 228, 12, 12).data;
      let ink = 0;
      for (let i = 3; i < pixels.length; i += 4) if ((pixels[i] ?? 0) > 100) ink++;
      return ink;
    }, bytes.toString("base64"));
    expect(shiftedInk).toBeGreaterThan(10);
    await canvas.layer("Источник").click();
    await canvas.panel.getByRole("button", { name: "Разобрать пучок", exact: true }).click();
    await expect
      .poll(async () => (await stored()).find((node) => node.id === "source")?.bundle ?? null)
      .toBeNull();
    for (const id of ["a", "b", "c"]) {
      await expect
        .poll(async () => (await stored()).find((node) => node.id === id))
        .toMatchObject(original.find((node) => node.id === id) as StoredNode);
    }
  });
}

test("read-only viewers cannot move a bundle trunk", async ({ api, createProject, asUser }) => {
  const project = await createProject({
    members: { viewer: "viewer" },
    pages: [{ name: "Шина", nodes: fixture("tree") }],
  });
  const viewer = await asUser("viewer");
  const canvas = await openPage(viewer, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.layer("Источник").click();
  await expect(
    viewer.getByRole("button", { name: "Переместить ствол пучка", exact: true }),
  ).toBeHidden();
  const before = await api.storedNodes(project.id, project.pageId);
  await canvas.dragWorld({ x: 324, y: 224 }, { x: 388, y: 272 });
  expect(await api.storedNodes(project.id, project.pageId)).toEqual(before);
});

test("a visible source still offers bundling when an earlier candidate is offscreen", async ({
  page,
  api,
  createProject,
}, testInfo) => {
  const crossing = (id: string, name: string, x: number): StoredNode[] => [
    { id, type: "rect", text: name, x, y: 200, width: 100, height: 96 },
    ...[64, 224, 384].map((y, i) => ({
      id: `${id}-target${i}`,
      type: "rect",
      text: "Цель",
      x: x + 500,
      y,
      width: 96,
      height: 64,
    })),
    ...[0, 1, 2].map((i) => ({
      id: `${id}-line${i}`,
      type: "line",
      x1: x + 100,
      y1: 248,
      x2: x + 500,
      y2: 96 + i * 160,
      startBinding: { nodeId: id, side: "right" },
      endBinding: { nodeId: `${id}-target${i}`, side: "left" },
      style: { routing: "curved" },
      points:
        i < 2
          ? [
              { x: x + 150, y: i === 0 ? 400 : 100 },
              { x: x + 350, y: i === 0 ? 100 : 400 },
            ]
          : [],
    })),
  ];
  const project = await createProject({
    pages: [
      {
        name: "Подсказки",
        nodes: [...crossing("hidden", "Скрытый", -1800), ...crossing("visible", "Видимый", 100)],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  const suggestion = page.getByRole("status").filter({ hasText: "Видимый" });
  await expect(suggestion).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("visible-bundle-suggestion.png") });
  await suggestion.getByRole("button", { name: "Больше не предлагать для этого блока" }).click();
  await expect(suggestion).toBeHidden();
  await expect
    .poll(
      async () =>
        (await api.storedNodes(project.id, project.pageId)).find((node) => node.id === "visible")
          ?.bundleSuggestionDismissed,
    )
    .toBe(true);
  await canvas.waitReady();
});
