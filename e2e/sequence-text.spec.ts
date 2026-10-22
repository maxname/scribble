// The sequence diagram's text panel (audit C5): a PlantUML import that fails
// can be fixed and retried — typing drops the old error and «Заменить
// сценарий» stays — and then replaces the scenario.

import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

test("a failed PlantUML import can be fixed and retried", async ({ page, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  // A new diagram starts empty and opens for editing.
  await canvas.insert("Последовательность");
  await expect(canvas.crumbs).toBeVisible();
  await expect(canvas.layer("Последовательность")).toBeVisible();

  // Its text beside it (the empty diagram's card gives way to it).
  await canvas.panel.getByRole("button", { name: "Открыть как Mermaid" }).click();
  const code = page.getByRole("textbox", { name: "Код диаграммы" });
  await expect(code).toHaveValue(/^sequenceDiagram/);
  await expect(page.getByRole("region", { name: "Пустая последовательность" })).toBeHidden();

  await page.getByRole("button", { name: "PlantUML", exact: true }).click();
  await expect(page.getByText("Импорт PlantUML", { exact: true })).toBeVisible();
  const replace = page.getByRole("button", { name: "Заменить сценарий", exact: true });

  // An «end» with no fragment to close.
  await code.fill("@startuml\nКасса -> Банк: Оплата\nend\n@enduml");
  await replace.click();
  const error = page.getByText(/^Строка \d+: Лишний end/);
  await expect(error).toBeVisible();
  await expect(replace).toBeVisible();

  // Fixing the text drops the error; the button is still there.
  await code.fill("@startuml\nКасса -> Банк: Оплата\nБанк --> Касса: Готово\n@enduml");
  await expect(error).toBeHidden();
  await expect(replace).toBeEnabled();
  await replace.click();

  // The scenario is replaced: back to its Mermaid, now with the imported calls.
  await expect(page.getByText("Импорт PlantUML", { exact: true })).toBeHidden();
  await expect(replace).toBeHidden();
  await expect(code).toHaveValue(/Касса/);
  await expect(code).toHaveValue(/Оплата/);
  await expect(code).toHaveValue(/Готово/);
});
