// Importing a diagram onto the open page while its connection is down (audit
// C7): the targets on this page are disabled with the reason and nothing
// claims success; once the connection is back the import goes through.

import { openPage } from "./support/canvas.ts";
import { CollabNetwork } from "./support/collab.ts";
import { expect, test } from "./support/fixtures.ts";

const OFFLINE = "Нет связи с холстом — на эту страницу пока не вставить";

// One page with one block.
const DRAWIO = `<mxfile><diagram name="Схема"><mxGraphModel><root>
<mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="2" value="Сервис" style="rounded=1;" vertex="1" parent="1">
<mxGeometry x="40" y="40" width="120" height="60" as="geometry"/></mxCell>
</root></mxGraphModel></diagram></mxfile>`;

test("with the connection down, the targets on this page are disabled with the reason", async ({
  page,
  createProject,
}) => {
  const project = await createProject();
  const network = await CollabNetwork.install(page);
  const canvas = await openPage(page, project.id, project.pageId);
  network.offline();
  await expect(canvas.tool("Прямоугольник")).toBeDisabled();

  await page.getByRole("button", { name: "Действия с проектом" }).click();
  await page.getByRole("menuitem", { name: /^Импорт диаграммы/ }).click();
  const dialog = page.getByRole("dialog", { name: "Импорт диаграммы" });
  const importButton = dialog.getByRole("button", { name: "Импортировать", exact: true });

  // Mermaid / PlantUML: «Новый фрейм на этой странице».
  await dialog
    .getByRole("textbox", { name: "Код диаграммы" })
    .fill("flowchart LR\n  A[Заказ] --> B[Оплата]");
  const newFrame = dialog.getByRole("button", { name: "Новый фрейм на этой странице" });
  await expect(newFrame).toBeDisabled();
  await expect(newFrame).toHaveAttribute("title", OFFLINE);
  await expect(dialog.getByText(OFFLINE, { exact: true })).toBeVisible();
  await expect(importButton).toBeDisabled();
  // Only the targets on this page are refused.
  await expect(dialog.getByRole("button", { name: "Новая страница" })).toBeEnabled();

  // draw.io: «Всё в текущую».
  await dialog.getByRole("button", { name: "draw.io", exact: true }).click();
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "схема.drawio",
    mimeType: "application/xml",
    buffer: Buffer.from(DRAWIO),
  });
  const current = dialog.getByRole("button", { name: "Всё в текущую" });
  await expect(current).toBeDisabled();
  await expect(current).toHaveAttribute("title", OFFLINE);
  await expect(dialog.getByRole("button", { name: "Каждую в новую страницу" })).toBeEnabled();

  // Nothing was reported as imported; the dialog is still open.
  await expect(page.getByText("Диаграмма импортирована")).toHaveCount(0);
  await expect(dialog).toBeVisible();

  // Back online: the targets come back and the page takes the diagram.
  network.online();
  await expect(current).toBeEnabled({ timeout: 20_000 });
  await dialog.getByRole("button", { name: "Mermaid", exact: true }).click();
  await expect(newFrame).toBeEnabled();
  await expect(dialog.getByText(OFFLINE, { exact: true })).toBeHidden();
  await expect(newFrame).toHaveAttribute("aria-pressed", "true");
  await importButton.click();
  await expect(page.getByText("Диаграмма импортирована")).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(canvas.layer("Mermaid")).toBeVisible();
});
