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
import type { Locator } from "@playwright/test";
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
