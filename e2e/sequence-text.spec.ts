// The sequence diagram's text panel (audit C5): a PlantUML import that fails
// can be fixed and retried — typing drops the old error and «Заменить
// сценарий» stays — and then replaces the scenario.

import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

test("a failed PlantUML import can be fixed and retried", async ({ page, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.drawTypedFrame("Последовательность", { x: 0.15, y: 0.15 }, { x: 0.75, y: 0.8 });
  await expect(canvas.layer("Последовательность 1")).toBeVisible();

  // The diagram a new sequence frame starts with, and its text beside it.
  await canvas.unfoldLayer("Последовательность 1");
  await canvas.layer("Последовательность").click();
  await canvas.panel.getByRole("button", { name: "Схема + текст (Mermaid)" }).click();
  const code = page.getByRole("textbox", { name: "Код диаграммы" });
  await expect(code).toHaveValue(/sequenceDiagram/);
  await expect(code).toHaveValue(/запрос\(\)/);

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
  await expect(code).not.toHaveValue(/запрос\(\)/);
});
