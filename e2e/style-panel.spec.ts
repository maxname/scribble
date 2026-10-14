// The properties panel: number fields commit a typed 0 (audit C6), and the
// frame section's switch rows with hints stay apart when a hint wraps (D2).

import type { Locator } from "@playwright/test";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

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

test("«Обрезать содержимое» and «Обложка проекта» keep apart when a hint wraps", {
  tag: "@layout",
}, async ({ page, api, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.drawFrame();
  // Once the page's thumbnail has the frame, the project counts it as its
  // cover by default — the longer hint, on two lines; a fresh load shows it.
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
  const hint = cover.getByText("Первый фрейм — обложка по умолчанию");
  await expect(hint).toBeVisible();
  // The case under test: the hint takes two lines (14px each).
  expect((await hint.boundingBox())?.height, "the cover hint wraps").toBeGreaterThan(20);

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
