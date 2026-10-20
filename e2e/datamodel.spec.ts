import type { StoredNode } from "./support/api.ts";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

type ErNode = StoredNode & {
  er?: {
    notation: string;
    showTypes: boolean;
    tables: {
      id: string;
      table: {
        name: string;
        columns: {
          id: string;
          name: string;
          type: string;
          fk?: { table: string; column: string };
        }[];
      };
    }[];
    relations: unknown[];
  };
};

test("ER edits one diagram, changes a column in place and creates a foreign key by dragging", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const palette = await canvas.openPalette();
  await palette.getByRole("button", { name: "Модель данных", exact: true }).click();
  await expect(canvas.crumbs).toContainText("Модель данных");
  const overlay = page.getByRole("region", { name: "Редактирование модели данных" });
  await expect(
    overlay.getByRole("button", { name: "Колонка table_1.id", exact: true }),
  ).toBeVisible();
  await overlay.getByRole("button", { name: "Колонка table_1.id", exact: true }).dblclick();
  const name = overlay.getByRole("textbox", { name: "Имя колонки на схеме" });
  await name.fill("customer_id");
  await overlay.getByRole("textbox", { name: "Тип колонки на схеме" }).fill("uuid");
  await overlay.getByRole("textbox", { name: "Тип колонки на схеме" }).press("Enter");
  const tableButton = canvas.toolbar.getByRole("button", { name: "Таблица", exact: true });
  await tableButton.focus();
  await tableButton.press("Enter");
  const from = overlay.getByRole("button", { name: "Связать table_1.customer_id", exact: true });
  const to = overlay.getByRole("button", { name: "Колонка table_2.id", exact: true });
  const header = overlay.getByRole("button", { name: "Выбрать таблицу table_2", exact: true });
  await header.focus();
  await header.press("Tab");
  await expect(to).toBeFocused();
  await to.press("Enter");
  await from.dragTo(to);
  await expect
    .poll(
      async () => {
        const nodes = (await api.storedNodes(project.id, project.pageId)) as ErNode[];
        const diagram = nodes.find((n) => n.type === "datamodel");
        const column = diagram?.er?.tables
          .find((t) => t.table.name === "table_1")
          ?.table.columns.find((c) => c.name === "customer_id");
        return {
          diagrams: nodes.filter((n) => n.type === "datamodel").length,
          tables: diagram?.er?.tables.length,
          addedByEnter: diagram?.er?.tables.find((t) => t.table.name === "table_2")?.table.columns
            .length,
          type: column?.type,
          fk: !!column?.fk,
          relations: diagram?.er?.relations.length,
        };
      },
      { timeout: 15000 },
    )
    .toEqual({ diagrams: 1, tables: 2, addedByEnter: 2, type: "uuid", fk: true, relations: 1 });
  await page.screenshot({ path: test.info().outputPath("er.png") });
  await page.keyboard.press("Escape");
  await expect(canvas.crumbs).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(overlay).toHaveCount(0);
  await expect(canvas.editDiagram).toBeVisible();
  await canvas.panel.getByRole("switch", { name: "Показывать типы", exact: true }).click();
  await expect
    .poll(
      async () =>
        ((await api.storedNodes(project.id, project.pageId)) as ErNode[]).find(
          (n) => n.type === "datamodel",
        )?.er?.showTypes,
      { timeout: 15000 },
    )
    .toBe(false);
  await page.reload();
  await canvas.waitReady();
  await expect
    .poll(
      async () =>
        ((await api.storedNodes(project.id, project.pageId)) as ErNode[]).find(
          (n) => n.type === "datamodel",
        )?.er?.tables.length,
    )
    .toBe(2);
});

test("ER DDL edits preserve table identities and show parse errors without destroying the diagram", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.showSidebar();
  const palette = await canvas.openPalette();
  await palette.getByRole("button", { name: "Модель данных", exact: true }).click();
  await canvas.panel.getByRole("button", { name: "Открыть как DDL", exact: true }).click();
  const code = page.getByRole("textbox", { name: "Код диаграммы" });
  await expect(code).toHaveValue(/CREATE TABLE table_1/);
  const read = async () =>
    ((await api.storedNodes(project.id, project.pageId)) as ErNode[]).find(
      (n) => n.type === "datamodel",
    );
  await expect.poll(async () => (await read())?.er?.tables.length, { timeout: 15000 }).toBe(1);
  const original = (await read())?.er?.tables[0]?.id;
  await code.fill("CREATE TABLE table_1 (");
  await expect(page.getByText(/Строка 1:.*не закрыт/i)).toBeVisible();
  expect((await read())?.er?.tables[0]?.id).toBe(original);
  await code.fill("CREATE TABLE accounts (id bigint PRIMARY KEY, name varchar(80));");
  await expect
    .poll(async () => (await read())?.er?.tables[0]?.table.name, { timeout: 15000 })
    .toBe("accounts");
  expect((await read())?.er?.tables[0]?.id).toBe(original);
  await page.getByRole("button", { name: "Скрыть текст", exact: true }).first().click();
  const overlay = page.getByRole("region", { name: "Редактирование модели данных" });
  await expect(
    overlay.getByRole("button", { name: "Колонка accounts.name", exact: true }),
  ).toBeVisible();
});
