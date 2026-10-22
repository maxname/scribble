// Project components (stage 12): a block saved as a component becomes its
// first instance and its master is stored with the component; the palette's
// «Компоненты» puts in more instances; editing one instance's words edits
// the master, which every instance shows; the smart block makes a new block
// an instance by Enter; deleting the component leaves its instances showing
// the copy they keep.

import type { Page } from "@playwright/test";
import type { ApiClient, StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

// Pages and masters are stored a moment after the edit.
const STORED = { timeout: 20_000 };

// The selected block → the mini bar's ⋯ → «Сохранить как компонент».
async function saveAsComponent(page: Page): Promise<void> {
  const bar = page.getByRole("toolbar", { name: "Действия с блоком" });
  await bar.getByRole("button", { name: "Ещё", exact: true }).click();
  await page.getByRole("menuitem", { name: "Сохранить как компонент" }).click();
}

// A rectangle named `name` saved as a component: its id, once its master is
// stored.
async function newComponent(
  page: Page,
  canvas: CanvasPage,
  api: ApiClient,
  projectId: string,
  name: string,
): Promise<string> {
  await canvas.drawRect();
  await canvas.writeLabel(name);
  await saveAsComponent(page);
  await expect
    .poll(
      async () => (await api.listComponents(projectId)).map((c) => [c.name, c.master?.text]),
      STORED,
    )
    .toEqual([[name, name]]);
  return (await api.listComponents(projectId))[0]?.id as string;
}

const instances = (nodes: StoredNode[], component: string) =>
  nodes.filter((node) => node.componentRef === component);

test("a block saved as a component is its instance; an edit through another instance changes the master", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const stored = () => api.storedNodes(project.id, project.pageId);
  const component = await newComponent(page, canvas, api, project.id, "Postgres");
  // The block itself became the first instance, its words cached in it.
  await expect
    .poll(async () => instances(await stored(), component).map((node) => node.text), STORED)
    .toEqual(["Postgres"]);
  expect((await api.listComponents(project.id))[0]?.master).toMatchObject({ type: "rect" });

  // The palette's «Компоненты» lists it; choosing it puts in an instance.
  const palette = await canvas.openPalette();
  await palette.getByRole("tab", { name: "Компоненты" }).click();
  await palette.getByRole("button", { name: /^Postgres/ }).click();
  await expect(palette).toBeHidden();
  await expect.poll(async () => instances(await stored(), component).length, STORED).toBe(2);

  // The new instance is selected: its words typed over edit the master
  // (Enter reaches the canvas, not the toolbar's button).
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Enter");
  const field = page.getByRole("textbox", { name: "Текст блока" });
  await expect(field).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Orders DB");
  await page.keyboard.press("Escape");
  await expect(page.getByText("Изменён компонент «Postgres» — во всех экземплярах")).toBeVisible();
  await expect
    .poll(async () => (await api.listComponents(project.id))[0]?.master?.text, STORED)
    .toBe("Orders DB");
  // Both instances show it (the first one's own copy is still the old words).
  await canvas.showSidebar();
  await expect(canvas.layer("Orders DB")).toHaveCount(2);
  await expect(canvas.layer("Postgres")).toHaveCount(0);
  await expect
    .poll(
      async () =>
        instances(await stored(), component)
          .map((node) => node.text)
          .sort(),
      STORED,
    )
    .toEqual(["Orders DB", "Postgres"]);
});

test("the smart block offers a matching component first; Enter makes the block its instance", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const component = await newComponent(page, canvas, api, project.id, "Kafka cluster");

  await canvas.drawRect({ x: 0.15, y: 0.6 }, { x: 0.3, y: 0.75 });
  await page.keyboard.press("Enter");
  await page.keyboard.type("Kafka");
  const list = page.getByRole("listbox", { name: "Тип блока по имени" });
  await expect(list.getByRole("option").first()).toContainText("Kafka cluster");
  await expect(list.getByRole("option").first()).toContainText("компонент проекта");
  await page.keyboard.press("Enter");
  await expect(list).toBeHidden();
  await expect
    .poll(
      async () =>
        instances(await api.storedNodes(project.id, project.pageId), component).map(
          (node) => node.text,
        ),
      STORED,
    )
    .toEqual(["Kafka cluster", "Kafka cluster"]);
});

test("deleting a component leaves its instances with the fields they keep", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const component = await newComponent(page, canvas, api, project.id, "Billing");

  // The instance is selected: the panel's «Компонент».
  const section = canvas.panel.getByRole("button", { name: "Компонент", exact: true });
  await expect(section).toBeVisible();
  await expect(canvas.panel.getByText("1 экземпляр", { exact: true })).toBeVisible();
  await canvas.panel.getByRole("button", { name: "Удалить", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Удалить компонент «Billing»?");
  await dialog.getByRole("button", { name: "Удалить компонент" }).click();
  await expect.poll(async () => api.listComponents(project.id), STORED).toEqual([]);
  await expect(canvas.panel.getByText("Компонент удалён", { exact: true })).toBeVisible();

  // Still on the page, as it was: its words and form are its own copy.
  await canvas.showSidebar();
  await expect(canvas.layer("Billing")).toHaveCount(1);
  await expect
    .poll(async () => {
      const [node] = instances(await api.storedNodes(project.id, project.pageId), component);
      return node && { type: node.type, text: node.text };
    }, STORED)
    .toEqual({ type: "rect", text: "Billing" });
});
