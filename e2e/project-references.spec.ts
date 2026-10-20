import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

const SOURCE = {
  id: "api",
  type: "shape",
  kind: "service",
  x: 32,
  y: 32,
  width: 160,
  height: 80,
  text: "Shared API",
};
const STORED = { timeout: 15_000 };

test("project source picker, remote deletion, undo and registry refresh", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      { name: "Architecture", nodes: [SOURCE] },
      { name: "Scenario", nodes: [] },
    ],
  });
  const pages = await api.listPages(project.id);
  const scenario = pages.find((item) => item.name === "Scenario");
  if (!scenario) throw new Error("missing scenario");
  let canvas = await openPage(page, project.id, scenario.id);
  await canvas.insert("Последовательность");
  await page.getByRole("button", { name: "Взять блоки со схемы", exact: true }).click();
  // The visible label includes the block kind and source page to distinguish
  // equally named blocks from different diagrams.
  await page.getByRole("checkbox", { name: /^Shared API\b/ }).check();
  await page.getByRole("button", { name: /^Добавить · 1$/ }).click();
  const participants = async () => {
    const nodes = await api.storedNodes(project.id, scenario.id);
    const seq = nodes.find((node) => node.type === "sequence")?.sequence as
      | { participants: { name: string; ref?: string; refPage?: string }[] }
      | undefined;
    return seq?.participants;
  };
  await expect
    .poll(participants, STORED)
    .toMatchObject([{ name: "Shared API", ref: "api", refPage: project.pageId }]);
  canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.layer("Shared API").click();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Scenario");
  await expect(dialog.getByRole("radio", { name: /Удалить только этот блок/ })).toBeChecked();
  await dialog.getByRole("button", { name: "Удалить", exact: true }).click();
  await expect.poll(participants, STORED).toMatchObject([{ name: "Shared API" }]);
  await expect.poll(async () => (await participants())?.[0]?.ref, STORED).toBeUndefined();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(participants, STORED).toMatchObject([{ ref: "api" }]);
  // A registry update must not replace the Yjs docs held by multi-page undo.
  await canvas.layer("Shared API").click();
  await page
    .getByRole("toolbar", { name: "Действия с блоком" })
    .getByRole("button", { name: "Ещё", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Сохранить как компонент" }).click();
  await expect(
    page.getByText("«Shared API» добавлен в компоненты проекта", { exact: true }),
  ).toBeVisible();
  const palette = await canvas.openPalette();
  await palette.getByRole("tab", { name: "Компоненты", exact: true }).click();
  await expect(palette.getByRole("button", { name: /Shared API/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
  const redo = canvas.toolbar.getByRole("button", { name: "Повторить", exact: true });
  await expect(redo).toBeEnabled();
  await redo.focus();
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(async () => (await participants())?.[0]?.ref, STORED).toBeUndefined();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(participants, STORED).toMatchObject([{ ref: "api" }]);
});

test("a saved component can be inserted as a live reference and survives reload", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({ pages: [{ name: "Components", nodes: [SOURCE] }] });
  let canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await canvas.layer("Shared API").click();
  await page
    .getByRole("toolbar", { name: "Действия с блоком" })
    .getByRole("button", { name: "Ещё", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Сохранить как компонент" }).click();
  await expect(
    page.getByText("«Shared API» добавлен в компоненты проекта", { exact: true }),
  ).toBeVisible();
  const palette = await canvas.openPalette();
  await palette.getByRole("textbox", { name: "Что вставить" }).fill("Shared API");
  await expect(palette.locator("[data-active]")).toContainText("компонент");
  await page.keyboard.press("Enter");
  await expect
    .poll(
      async () =>
        (await api.storedNodes(project.id, project.pageId)).filter((node) => node.componentRef)
          .length,
      STORED,
    )
    .toBe(1);
  canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  await expect(canvas.layers.getByText("Shared API", { exact: true })).toHaveCount(2);
});
