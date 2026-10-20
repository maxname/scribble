// The properties panel: number fields commit a typed 0 (audit C6), the
// frame section's switch rows with hints stay apart (D2), the panel rules
// (segments of three or more under their label, no grey paragraphs) and the
// selection chip «Тип · W × H».

import type { Locator } from "@playwright/test";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

test("the chip under a drawn rectangle names it: «Прямоугольник · W × H»", async ({
  page,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  await canvas.pickTool("r", "Прямоугольник");
  await canvas.dragWorld({ x: 0, y: 0 }, { x: 320, y: 64 });
  // The chip is drawn on the canvas; the canvas describes it as well.
  await expect(canvas.host).toHaveAttribute("aria-description", "Прямоугольник · 320 × 64");
  // Nothing selected (a click on an empty spot): no chip.
  const away = await canvas.world({ x: -32, y: 320 });
  await page.mouse.click(away.x, away.y);
  await expect(canvas.host).not.toHaveAttribute("aria-description", /×/);
});

test("the block panel: «Порядок» under its label across the panel, no grey paragraphs", {
  tag: "@layout",
}, async ({ page, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.drawRect();

  const label = canvas.panel.getByText("Порядок", { exact: true });
  const order = canvas.panel.getByRole("group", { name: "Порядок" });
  await expect(order).toBeVisible();
  const [labelBox, orderBox, panelBox] = [
    await label.boundingBox(),
    await order.boundingBox(),
    await canvas.panel.boundingBox(),
  ];
  if (!labelBox || !orderBox || !panelBox) throw new Error("The panel is not on screen");
  // Under its label, not beside it, and across the panel (12px in on each side).
  expect(orderBox.y).toBeGreaterThanOrEqual(labelBox.y + labelBox.height - 0.5);
  expect(orderBox.x).toBeLessThanOrEqual(labelBox.x + 0.5);
  expect(orderBox.width).toBeGreaterThan(panelBox.width - 2 * 12 - 4);
  // Its four buttons share it equally.
  const widths = await order
    .getByRole("button")
    .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().width));
  expect(widths).toHaveLength(4);
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);

  // Every segmented control with three options or more sits under its label
  // at the panel's width: «Шрифт», «Начертание», «Тип границы».
  for (const name of ["Шрифт", "Начертание", "Тип границы"]) {
    const group = canvas.panel.getByRole("group", { name, exact: true });
    await expect(group, `«${name}»`).toBeVisible();
    expect((await group.boundingBox())?.width ?? 0, `«${name}» across the panel`).toBeGreaterThan(
      panelBox.width - 2 * 12 - 4,
    );
  }

  // Grey text is labels, values and one-line hints — no paragraphs.
  await expect(canvas.panel.locator("p")).toHaveCount(0);
  const grey = await canvas.panel
    .locator(".text-muted-foreground")
    .evaluateAll((elements) =>
      elements
        .map((element) => element.textContent?.trim() ?? "")
        .filter((text) => text.length > 40),
    );
  expect(grey, "grey text longer than a hint").toEqual([]);
});

test("a typed 0 in «Между абзацами» is kept", async ({ page, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.drawRect();
  // Two paragraphs of text (Enter edits the selected block, Esc finishes).
  await page.keyboard.press("Enter");
  await page.keyboard.type("Заголовок");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Текст");
  await page.keyboard.press("Escape");
  await expect(canvas.layer("Заголовок")).toBeVisible();

  const spacing = canvas.panel.getByRole("textbox", { name: "Отступ между абзацами" });
  await spacing.fill("8");
  await spacing.press("Enter");
  await expect(spacing).toHaveValue("8");

  await spacing.fill("0");
  await spacing.press("Enter");
  await expect(spacing).toHaveValue("0");

  // Selected again, the block still has 0.
  await canvas.click({ x: 0.1, y: 0.1 });
  await expect(canvas.layer("Заголовок")).toHaveAttribute("aria-pressed", "false");
  await expect(spacing).toBeHidden();
  await canvas.layer("Заголовок").click();
  await expect(spacing).toHaveValue("0");
});

test("«Обрезать содержимое» and «Обложка проекта» keep apart, their hints on one line", {
  tag: "@layout",
}, async ({ page, api, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.drawFrame();
  // Once the page's thumbnail has the frame, the project counts it as its
  // cover by default — the longer hint; a fresh load shows it.
  await expect
    .poll(async () => (await api.getProject(project.id)).pages[0]?.preview?.frames?.length, {
      timeout: 20_000,
    })
    .toBe(1);
  await page.reload();
  await canvas.waitReady();
  await canvas.showSidebar();
  await canvas.layer("Фрейм 1").click();

  // A switch row: the innermost element holding its label and its switch.
  const row = (label: string) =>
    canvas.panel
      .locator("div")
      .filter({ has: page.getByText(label, { exact: true }) })
      .filter({ has: page.getByRole("switch") })
      .last();
  const clip = row("Обрезать содержимое");
  const cover = row("Обложка проекта");
  await expect(clip.getByText("Скрывать всё, что за краем")).toBeVisible();
  const hint = cover.getByText("Первый фрейм по умолчанию");
  await expect(hint).toBeVisible();
  // A hint under an item is concise and fully readable on one line.
  expect((await hint.boundingBox())?.height, "the cover hint is one line").toBeLessThan(20);
  expect(await hint.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

  // The rows do not overlap, and neither does their text…
  const [clipBox, coverBox] = [await clip.boundingBox(), await cover.boundingBox()];
  if (!clipBox || !coverBox) throw new Error("A switch row is not on screen");
  expect(clipBox.y + clipBox.height, "the clip row ends above the cover row").toBeLessThanOrEqual(
    coverBox.y + 0.5,
  );
  const [clipText, coverText] = [await textBox(clip), await textBox(cover)];
  expect(clipText.bottom, "the clip row's text ends above the cover row's").toBeLessThanOrEqual(
    coverText.top,
  );
  // …because each row is as tall as its text: nothing runs out of it.
  for (const [box, text] of [
    [clipBox, clipText],
    [coverBox, coverText],
  ] as const) {
    expect(text.top).toBeGreaterThanOrEqual(box.y - 0.5);
    expect(text.bottom).toBeLessThanOrEqual(box.y + box.height + 0.5);
  }
});

// Where the text in an element is drawn, overflow included.
function textBox(locator: Locator): Promise<{ top: number; bottom: number }> {
  return locator.evaluate((element) => {
    let top = Number.POSITIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      top = Math.min(top, rect.top);
      bottom = Math.max(bottom, rect.bottom);
    }
    return { top, bottom };
  });
}
