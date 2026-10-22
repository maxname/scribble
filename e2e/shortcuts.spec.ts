// Tool keys work whatever the keyboard layout (audit C9): on a Russian layout
// the R key types «к», and it must still pick the rectangle, as the tooltip's
// «R» promises. Playwright cannot switch the OS layout, so the key events are
// dispatched as that layout reports them (key «к», code KeyR).

import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

test("R picks the rectangle on a Russian layout («к») as on a Latin one", async ({
  page,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const rect = canvas.tool("Прямоугольник");
  const select = canvas.tool("Выделение");
  await expect(select).toHaveAttribute("aria-pressed", "true");

  await canvas.pressOnLayout("к", "KeyR");
  await expect(rect).toHaveAttribute("aria-pressed", "true");

  await canvas.pressOnLayout("м", "KeyV");
  await expect(select).toHaveAttribute("aria-pressed", "true");
  await expect(rect).toHaveAttribute("aria-pressed", "false");

  await canvas.pressOnLayout("r", "KeyR");
  await expect(rect).toHaveAttribute("aria-pressed", "true");
});

test("other tools, Ctrl+Z and «/» follow the key, not the letter it types", async ({
  page,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);

  for (const [key, code, label] of [
    ["а", "KeyF", "Фрейм"],
    ["щ", "KeyO", "Эллипс"],
    ["д", "KeyL", "Линия"],
    ["ы", "KeyS", "Стикер"],
  ] as const) {
    await canvas.pressOnLayout(key, code);
    await expect(canvas.tool(label)).toHaveAttribute("aria-pressed", "true");
  }

  // Ctrl+Z (⌘Z) is Ctrl+«я» on a Russian layout.
  await canvas.drawRect();
  await expect(canvas.layer("Прямоугольник")).toHaveCount(1);
  await canvas.pressOnLayout("я", "KeyZ", { ctrlKey: true });
  await expect(canvas.layer("Прямоугольник")).toHaveCount(0);
  await expect(canvas.emptyNote).toBeVisible();

  // «/» (the «+ Вставить» palette) is «.» on the same key there.
  await canvas.pressOnLayout(".", "Slash");
  await expect(page.getByRole("textbox", { name: "Что вставить" })).toBeFocused();
});
