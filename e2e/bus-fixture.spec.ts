// A bus on the sheet it once went wrong on (src/canvas/bus-fixture.ts): six
// links from «Источник» to blocks in three rectangles stacked on its left,
// selected through the outline's folder of lines and gathered with «Собрать
// в пучок». The routes themselves are checked by bus-fixture.test.ts; here
// the gathering through the UI and how it looks. With BUS_SHOTS=<dir> the
// sheet is saved before and after as bus-before.png, bus-after.png,
// bus-after-zoom.png, bus-fork-zoom.png, bus-selected.png, bus-sharp.png and
// bus-metro.png.
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { BUS_FRAME, BUS_SOURCE, busFixture } from "../src/canvas/bus-fixture.ts";
import type { StoredNode } from "./support/api.ts";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

const STORED = { timeout: 15_000 };
const SHOTS = process.env.BUS_SHOTS ? resolve(process.env.BUS_SHOTS) : null;

async function shot(target: Locator, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  // Let the canvas draw its last frame first.
  await target.page().waitForTimeout(300);
  await target.screenshot({ path: resolve(SHOTS, `bus-${name}.png`) });
}

test("six links selected in the outline gather into one bus, its elbows rounded or sharp", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [{ name: "Смежные системы", nodes: busFixture() as unknown as StoredNode[] }],
  });
  // The sheet fitted to the view.
  const canvas = await openPage(page, project.id, `${project.pageId}?frame=${BUS_FRAME}`);
  await expect(page).not.toHaveURL(/frame=/);
  await shot(canvas.host, "before");

  await canvas.showSidebar();
  await canvas.unfoldLayer("Смежные системы");
  // The sheet's lines are one block's links: their folder is «Связи», and a
  // click on it selects them all.
  await canvas.layer("Связи").click();
  await expect(canvas.panel.getByText(/Выбрано 6/)).toBeVisible();
  await canvas.panel.getByRole("button", { name: /Собрать в пучок/ }).click();

  const stored = () => api.storedNodes(project.id, project.pageId);
  await expect
    .poll(async () => (await stored()).filter((node) => node.bundle === BUS_SOURCE).length, STORED)
    .toBe(6);
  const source = (await stored()).find((node) => node.id === BUS_SOURCE);
  expect((source?.bundle as { mode?: string } | undefined)?.mode).toBe("bus");
  // Still the whole bundle selected, named on its chip.
  await expect(canvas.host).toHaveAttribute("aria-description", "пучок · 6 связей · шина");
  await shot(canvas.host, "selected");

  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Escape");
  await expect(canvas.host).not.toHaveAttribute("aria-description", /пучок/);
  await shot(canvas.host, "after");
  // Closer: the trunk as wide as its links, each branch curving off it.
  const zoomIn = page
    .getByRole("toolbar", { name: "Панель холста" })
    .getByRole("button", { name: "Приблизить" });
  await zoomIn.click();
  await zoomIn.click();
  await shot(canvas.host, "after-zoom");
  // Closer still, the fork where the trunk meets the spine: two arcs off its
  // end, the spine cut there (the design's 6.3), no «)».
  if (SHOTS) {
    await zoomIn.click();
    await zoomIn.click();
    await shot(canvas.host, "fork-zoom");
  }

  const bundleOf = async () =>
    (await stored()).find((node) => node.id === BUS_SOURCE)?.bundle as
      | { mode?: string; elbow?: string }
      | undefined;
  // Sharp elbows: square T-junctions.
  await canvas.layer("Пучок · Источник").click();
  await canvas.panel.getByRole("button", { name: "Острые отводы" }).click();
  await expect.poll(async () => (await bundleOf())?.elbow, STORED).toBe("sharp");
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Escape");
  await shot(canvas.host, "sharp");

  // The same as a metro.
  await canvas.layer("Пучок · Источник").click();
  await canvas.panel
    .getByRole("button", { name: "Каждая связь своей линией, параллельно" })
    .click();
  await expect
    .poll(
      async () =>
        ((await stored()).find((node) => node.id === BUS_SOURCE)?.bundle as { mode?: string })
          ?.mode,
      STORED,
    )
    .toBe("metro");
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Escape");
  await shot(canvas.host, "metro");
});

// The sheet already gathered, moved so the bus lies in the default view
// (the origin 64 px in, 100 %: canvas.world), and a grey line across its
// trunk at x 780 — over the bundle in the z-order, or (`below`) under it.
const DX = -300;
const DY = -560;
const GREY = {
  id: "grey",
  type: "line",
  x1: 780 + DX,
  y1: 700 + DY,
  x2: 780 + DX,
  y2: 1000 + DY,
  strokeColor: "#5f5f5f",
  strokeWidth: 2,
  strokeStyle: "solid",
  routing: "straight",
  startArrow: "none",
  endArrow: "none",
  text: "",
};
function gathered(grey?: "over" | "below"): StoredNode[] {
  const nodes = busFixture(true).map((node) => {
    const out: Record<string, unknown> = { ...node };
    for (const key of ["x", "x1", "x2"] as const) {
      if (typeof out[key] === "number") out[key] = (out[key] as number) + DX;
    }
    for (const key of ["y", "y1", "y2"] as const) {
      if (typeof out[key] === "number") out[key] = (out[key] as number) + DY;
    }
    return out;
  });
  if (grey === "over") nodes.push(GREY);
  if (grey === "below") nodes.splice(1, 0, GREY);
  return nodes as unknown as StoredNode[];
}
// The fixture's world point as it lies on this page.
const at = (x: number, y: number) => ({ x: x + DX, y: y + DY });

// How many pixels of a page box are dark (words in ink, not the olive
// links nor the light sheet and contours).
async function darkPixels(
  page: Page,
  box: { x: number; y: number; width: number; height: number },
) {
  const shot = await page.screenshot({ clip: box });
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
    let dark = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const lum =
        0.2126 * (pixels[i] ?? 0) + 0.7152 * (pixels[i + 1] ?? 0) + 0.0722 * (pixels[i + 2] ?? 0);
      if (lum < 120) dark++;
    }
    return dark;
  }, shot.toString("base64"));
}
const around = (p: { x: number; y: number }, width: number, height: number) => ({
  x: Math.round(p.x - width / 2),
  y: Math.round(p.y - height / 2),
  width,
  height,
});
// A pixel's lightness (0 black … 255 white).
const lightness = ([r, g, b]: [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

test("a bundled link keeps its words on its own run and has them typed in place", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [{ name: "Смежные системы", nodes: gathered() }],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await page.evaluate(() => document.fonts.ready);
  const stored = () => api.storedNodes(project.id, project.pageId);
  // «JDBC» drawn in the middle of db4's last run (544–628 at y 936).
  const jdbc = await canvas.world(at(586, 936));
  await expect.poll(() => darkPixels(page, around(jdbc, 44, 16))).toBeGreaterThan(20);

  // A double-click on db3's branch: its words typed in place, Enter keeps them.
  const branch = await canvas.world(at(590, 824));
  await page.mouse.dblclick(branch.x, branch.y);
  const field = page.locator("textarea[aria-label='Текст фигуры']");
  await expect(field).toBeVisible();
  await page.keyboard.type("SQL");
  await page.keyboard.press("Enter");
  await expect(field).toHaveCount(0);
  await expect
    .poll(async () => (await stored()).find((node) => node.id === "link-db3")?.text, STORED)
    .toBe("SQL");
  // Drawn on its branch, the bus still gathered.
  await expect.poll(() => darkPixels(page, around(branch, 44, 16))).toBeGreaterThan(15);
  expect((await stored()).filter((node) => node.bundle === BUS_SOURCE)).toHaveLength(6);
  // Its panel: the bundled link's own «Подпись» (the words' font).
  await expect(canvas.panel.getByText("Связь в пучке")).toBeVisible();
  await expect(canvas.panel.getByText("Подпись", { exact: true })).toBeVisible();
  await page.mouse.move(0, 0);
  await page.keyboard.press("Escape");
  await shot(canvas.host, "label");
  // The fork up close, «Плавные»: every branch unbroken from the spine.
  if (SHOTS) {
    const fork = await canvas.world(at(648, 840));
    await page.screenshot({
      path: resolve(SHOTS, "bus-fork.png"),
      clip: around(fork, 320, 280),
    });
  }
});

test("a bundle's own words: typed on its trunk, in the panel, one undo step each", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [{ name: "Смежные системы", nodes: gathered() }],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await page.evaluate(() => document.fonts.ready);
  const stored = () => api.storedNodes(project.id, project.pageId);
  const label = async () =>
    ((await stored()).find((node) => node.id === BUS_SOURCE)?.bundle as { label?: string })?.label;
  // The bundle selected (a press on its trunk), then a double-click there.
  const trunk = await canvas.world(at(800, 840));
  await page.mouse.click(trunk.x, trunk.y);
  await expect(canvas.host).toHaveAttribute("aria-description", "пучок · 6 связей · шина");
  await page.mouse.dblclick(trunk.x, trunk.y);
  const field = page.locator("textarea[aria-label='Подпись пучка']");
  await expect(field).toBeVisible();
  await page.keyboard.type("JDBC-шина");
  await page.keyboard.press("Enter");
  await expect(field).toHaveCount(0);
  await expect.poll(label, STORED).toBe("JDBC-шина");
  // Drawn once on the trunk between the block and the spine (y 840) — seen
  // with nothing selected (the selection's ring is dark too).
  const deselect = async () => {
    await page.mouse.move(0, 0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Escape");
    await expect(canvas.host).not.toHaveAttribute("aria-description", /пучок/);
  };
  const from = await canvas.world(at(660, 830));
  const to = await canvas.world(at(910, 850));
  const band = { x: from.x, y: from.y, width: to.x - from.x, height: to.y - from.y };
  await deselect();
  await expect.poll(() => darkPixels(page, band)).toBeGreaterThan(15);
  await shot(canvas.host, "bundle-label");
  // One undo step takes the words away.
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect.poll(label, STORED).toBeUndefined();
  await deselect();
  await expect.poll(() => darkPixels(page, band)).toBeLessThan(3);

  // The panel's «Подпись» (the bundle selected by a press on its trunk).
  await page.mouse.click(trunk.x, trunk.y);
  await expect(canvas.host).toHaveAttribute("aria-description", "пучок · 6 связей · шина");
  const panelField = canvas.panel.getByRole("textbox", { name: "Подпись пучка" });
  await panelField.fill("Шина данных");
  await panelField.press("Enter");
  await expect.poll(label, STORED).toBe("Шина данных");
  await deselect();
  await expect.poll(() => darkPixels(page, band)).toBeGreaterThan(15);
  // Enter with the bundle selected whole types them in place.
  await page.mouse.click(trunk.x, trunk.y);
  await expect(canvas.host).toHaveAttribute("aria-description", "пучок · 6 связей · шина");
  await page.keyboard.press("Enter");
  await expect(field).toBeVisible();
  await expect(field).toHaveValue("Шина данных");
  await page.keyboard.press("Escape");
});

for (const grey of ["over", "below"] as const) {
  test(`a bus crossing a line fades as lines do (the line ${grey} it)`, async ({
    page,
    createProject,
  }) => {
    const project = await createProject({
      pages: [{ name: "Смежные системы", nodes: gathered(grey) }],
    });
    const canvas = await openPage(page, project.id, project.pageId);
    await page.mouse.move(0, 0);
    // Beside the crossing (3 px off the grey line's middle, 2 px wide), and
    // well clear of it.
    if (grey === "over") {
      // The trunk (olive) fades under the grey line.
      const near = lightness(await canvas.pixel(await canvas.world(at(783, 840))));
      const clear = lightness(await canvas.pixel(await canvas.world(at(830, 840))));
      expect(near).toBeGreaterThan(clear + 40);
    } else {
      // The grey line fades under the trunk.
      const near = lightness(await canvas.pixel(await canvas.world(at(780, 843))));
      const clear = lightness(await canvas.pixel(await canvas.world(at(780, 900))));
      expect(near).toBeGreaterThan(clear + 40);
    }
    if (SHOTS && grey === "over") {
      const crossing = await canvas.world(at(780, 840));
      await page.screenshot({
        path: resolve(SHOTS, "bus-crossing.png"),
        clip: around(crossing, 200, 160),
      });
    }
  });
}

test("labels in a bus are dragged: a link's along its own run, the bundle's along its trunk", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [{ name: "Смежные системы", nodes: gathered() }],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await page.evaluate(() => document.fonts.ready);
  const stored = () => api.storedNodes(project.id, project.pageId);
  const link = async () => (await stored()).find((node) => node.id === "link-db4");
  const bundle = async () =>
    (await stored()).find((node) => node.id === BUS_SOURCE)?.bundle as
      | { label?: string; labelAt?: { x: number; y: number; offset: number }; offset?: unknown }
      | undefined;
  const cursor = () => canvas.surface.evaluate((el) => el.style.cursor);
  const deselect = async () => {
    await page.mouse.move(0, 0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Escape");
    await expect(canvas.host).not.toHaveAttribute("aria-description", /пучок/);
  };
  // Dark pixels in a band 16 px tall round y between x0 and x1 (fixture px).
  const ink = async (x0: number, x1: number, y: number) => {
    const a = await canvas.world(at(x0, y - 8));
    const b = await canvas.world(at(x1, y + 8));
    return darkPixels(page, { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y });
  };

  // «JDBC» in the middle of db4's last run (544–628 at y 936): a press picks
  // that link, not the bundle, and a drag moves the words along the run.
  const jdbc = await canvas.world(at(586, 936));
  await page.mouse.move(jdbc.x, jdbc.y);
  await expect.poll(cursor).toBe("move");
  await page.mouse.down();
  const left = await canvas.world(at(556, 936));
  await page.mouse.move(left.x + 2, left.y + 1, { steps: 6 });
  await page.mouse.up();
  await expect(canvas.panel.getByText("Связь в пучке")).toBeVisible();
  await expect
    .poll(async () => (await link())?.bundleLabel as { t: number } | undefined, STORED)
    .toBeDefined();
  // Kept apart from the free line's place, the bus still gathered.
  expect((await link())?.labelT).toBeUndefined();
  expect((await link())?.bundleLabel).toMatchObject({ offset: 0 });
  expect((await stored()).filter((node) => node.bundle === BUS_SOURCE)).toHaveLength(6);
  await deselect();
  // Drawn there: the run's right end clear, its left end inked.
  await expect.poll(() => ink(592, 612, 936)).toBeLessThan(3);
  await expect.poll(() => ink(542, 566, 936)).toBeGreaterThan(15);

  // The bundle's words on its trunk (y 840; given in its panel — the v1
  // file the page comes from predates them), moved along it: a press picks
  // the bundle whole, a drag moves the words, not the trunk.
  const trunk = await canvas.world(at(840, 840));
  await page.mouse.click(trunk.x, trunk.y);
  await expect(canvas.host).toHaveAttribute("aria-description", "пучок · 6 связей · шина");
  const panelField = canvas.panel.getByRole("textbox", { name: "Подпись пучка" });
  await panelField.fill("JDBC-шина");
  await panelField.press("Enter");
  await expect.poll(async () => (await bundle())?.label, STORED).toBe("JDBC-шина");
  await deselect();
  await expect.poll(() => ink(770, 810, 840)).toBeGreaterThan(15);
  const words = await canvas.world(at(785, 840));
  await page.mouse.move(words.x, words.y);
  await expect.poll(cursor).toBe("move");
  await page.mouse.down();
  await expect(canvas.host).toHaveAttribute("aria-description", "пучок · 6 связей · шина");
  const along = await canvas.world(at(716, 840));
  await page.mouse.move(along.x + 3, along.y + 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await bundle())?.labelAt, STORED).toBeDefined();
  expect((await bundle())?.labelAt?.offset).toBe(0);
  // The trunk stays where it was (its grip moves it).
  expect((await bundle())?.offset).toBeUndefined();
  await deselect();
  await expect.poll(() => ink(700, 732, 840)).toBeGreaterThan(15);
  await expect.poll(() => ink(796, 830, 840)).toBeLessThan(3);
  await shot(canvas.host, "labels-dragged");
  if (process.env.BUS_LABEL_SHOT) {
    await page.waitForTimeout(300);
    const centre = await canvas.world(at(700, 880));
    await page.screenshot({ path: process.env.BUS_LABEL_SHOT, clip: around(centre, 560, 280) });
  }

  // One undo step each: the bundle's words back to their place (still
  // there), then (past the words typed) the link's.
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect.poll(async () => (await bundle())?.labelAt, STORED).toBeUndefined();
  expect((await bundle())?.label).toBe("JDBC-шина");
  await deselect();
  await expect.poll(() => ink(770, 810, 840)).toBeGreaterThan(15);
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect.poll(async () => (await bundle())?.label, STORED).toBeUndefined();
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect.poll(async () => (await link())?.bundleLabel, STORED).toBeUndefined();
  await deselect();
  await expect.poll(() => ink(592, 612, 936)).toBeGreaterThan(5);
});
