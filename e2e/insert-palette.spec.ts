// The «+ Вставить» palette (the spec's «Вставка», screens 1.2–1.5) and the
// smart block («Умный блок», 3.2): «/» and the toolbar's button open the
// palette, Tab goes through its sections, a search lists catalog blocks
// first and Enter puts the first one in (its form, name and icon), nothing
// found offers a plain block with that name, a diagram opens for editing, a
// tile can be dragged onto the canvas; the name typed into a new block lists
// the catalog blocks it may be and Tab turns it into one. «Экспорт» is a menu
// too: «Картинка PNG…» and «Проект целиком…».

import type { Page } from "@playwright/test";
import type { StoredNode } from "./support/api.ts";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

// Server copies are written a moment after the edit.
const STORED = { timeout: 15_000 };

const ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="1em" height="1em"><rect x="2" y="2" width="20" height="20" rx="4" fill="#336791"/></svg>';

// Iconify answered by the test: a search finds `found[query]` (nothing for
// anything else), every icon is a plain square.
async function mockIconify(page: Page, found: Record<string, string[]> = {}) {
  await page.route(
    (url) => url.hostname.includes("iconify"),
    (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/search")) {
        const icons = found[url.searchParams.get("query") ?? ""] ?? [];
        return route.fulfill({ json: { icons, total: icons.length, collections: {} } });
      }
      return route.fulfill({ contentType: "image/svg+xml", body: ICON_SVG });
    },
  );
}

const blockNamed = (nodes: StoredNode[], text: string) => {
  const node = nodes.find((candidate) => candidate.text === text);
  return node
    ? {
        type: node.type,
        kind: node.kind,
        icons: Array.isArray(node.icons) ? node.icons.length : 0,
      }
    : null;
};

test("«/» and «Вставить» open the palette; Tab goes through its sections", async ({
  page,
  createProject,
}) => {
  await mockIconify(page);
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const palette = canvas.palette;
  const tab = (name: string) => palette.getByRole("tab", { name, exact: true });

  await page.keyboard.press("/");
  await expect(palette.getByRole("textbox", { name: "Что вставить" })).toBeFocused();
  await expect(tab("Всё")).toHaveAttribute("aria-selected", "true");
  await expect(palette.getByRole("button", { name: "База данных", exact: true })).toBeVisible();
  await expect(
    palette.getByRole("button", { name: "Последовательность", exact: true }),
  ).toBeVisible();

  await page.keyboard.press("Tab");
  await expect(tab("Блоки")).toHaveAttribute("aria-selected", "true");
  await expect(palette.getByRole("button", { name: "PostgreSQL", exact: true })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(tab("Диаграммы")).toHaveAttribute("aria-selected", "true");
  await expect(palette.getByText("Ещё способы", { exact: true })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(tab("Компоненты")).toHaveAttribute("aria-selected", "true");
  await expect(palette.getByText("В проекте пока нет компонентов")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(tab("Иконки")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Shift+Tab");
  await expect(tab("Компоненты")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();

  // The toolbar's button (pressed while it is open), and ⇧A on «Блоки».
  await canvas.openPalette();
  await expect(
    canvas.toolbar.getByRole("button", { name: "Вставить", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(tab("Всё")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
  await page.keyboard.press("Shift+A");
  await expect(tab("Блоки")).toHaveAttribute("aria-selected", "true");
});

test("«postgres» lists PostgreSQL first; Enter puts in a database block with its icon", async ({
  page,
  api,
  createProject,
}) => {
  await mockIconify(page, { postgres: ["logos:postgresql", "devicon:postgresql"] });
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const palette = await canvas.openPalette();
  await page.keyboard.type("postgres");
  // Results come grouped, blocks first.
  await expect(palette.getByRole("group", { name: "Блоки" })).toBeVisible();
  // The first row is highlighted.
  await expect(palette.locator("[data-active]")).toContainText("PostgreSQL");
  await expect(palette.locator("[data-active]")).toContainText("блок");
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  // Its form, name and the catalog's icon (saved to the project's library).
  await expect
    .poll(
      async () => blockNamed(await api.storedNodes(project.id, project.pageId), "PostgreSQL"),
      STORED,
    )
    .toEqual({ type: "shape", kind: "database", icons: 1 });
  // A named technology is not typed into.
  await expect(page.getByRole("textbox", { name: "Текст блока" })).toHaveCount(0);
});

test("nothing found: Enter makes a plain block with that name", async ({
  page,
  api,
  createProject,
}) => {
  await mockIconify(page);
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const palette = await canvas.openPalette();
  // (The spec's example, «vault», is in the catalog: HashiCorp Vault.)
  await page.keyboard.type("zephyr");
  await expect(palette.getByText("Ничего не нашлось по «zephyr»", { exact: true })).toBeVisible();
  await expect(palette.getByText("Можно так", { exact: true })).toBeVisible();
  await expect(palette.locator("[data-active]")).toContainText("Блок «zephyr»");
  await expect(palette.getByRole("button", { name: /^Загрузить иконку/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  // Its words can be typed on straight away.
  await expect(page.getByRole("textbox", { name: "Текст блока" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect
    .poll(
      async () => blockNamed(await api.storedNodes(project.id, project.pageId), "zephyr"),
      STORED,
    )
    .toEqual({ type: "shape", kind: "service", icons: 0 });
});

test("«Последовательность» from «Диаграммы» opens its edit mode", async ({
  page,
  createProject,
}) => {
  await mockIconify(page);
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.insert("Последовательность");
  await expect(canvas.crumbs).toBeVisible();
  await expect(canvas.diagramTool("Участник")).toBeVisible();
  // Inside a diagram there is no palette.
  await expect(canvas.toolbar.getByRole("button", { name: "Вставить", exact: true })).toHaveCount(
    0,
  );
  await page.keyboard.press("/");
  await expect(canvas.palette).toBeHidden();
});

test("a tile dragged onto the canvas goes where it was dropped", async ({
  page,
  api,
  createProject,
}) => {
  await mockIconify(page);
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const palette = await canvas.openPalette();
  await palette
    .getByRole("button", { name: "Очередь", exact: true })
    .dragTo(canvas.host, { targetPosition: { x: 260, y: 200 } });
  await expect(palette).toBeHidden();
  await expect
    .poll(async () => {
      const nodes = await api.storedNodes(project.id, project.pageId);
      return nodes.filter((node) => node.type === "shape" && node.kind === "queue").length;
    }, STORED)
    .toBe(1);
});

test("the name typed into a new block lists catalog blocks; Tab makes it one", async ({
  page,
  api,
  createProject,
}) => {
  await mockIconify(page);
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.drawRect();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Postgr");
  const list = page.getByRole("listbox", { name: "Тип блока по имени" });
  await expect(list).toBeVisible();
  await expect(list.getByRole("option").first()).toContainText("PostgreSQL");
  await expect(list.getByRole("option", { name: /«Postgr» — просто текст/ })).toBeVisible();
  await expect(canvas.panel.getByText("Новый блок · тип по имени")).toBeVisible();

  await page.keyboard.press("Tab");
  await expect(list).toBeHidden();
  // Typing goes on, after the catalog's name.
  const field = page.getByRole("textbox", { name: "Текст блока" });
  await expect(field).toBeFocused();
  await expect(field).toHaveText("PostgreSQL");
  await page.keyboard.press("Escape");
  await expect
    .poll(
      async () => blockNamed(await api.storedNodes(project.id, project.pageId), "PostgreSQL"),
      STORED,
    )
    .toEqual({ type: "shape", kind: "database", icons: 1 });

  // Its label edited later lists nothing.
  await page.keyboard.press("Enter");
  await page.keyboard.type(" Pro");
  await expect(field).toHaveText("PostgreSQL Pro");
  await expect(list).toBeHidden();
  await page.keyboard.press("Escape");
});

test("Esc leaves a new block's name without a type", async ({ page, api, createProject }) => {
  await mockIconify(page);
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.drawRect();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Kafka");
  const list = page.getByRole("listbox", { name: "Тип блока по имени" });
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect
    .poll(
      async () => blockNamed(await api.storedNodes(project.id, project.pageId), "Kafka"),
      STORED,
    )
    .toEqual({ type: "rect", kind: undefined, icons: 0 });
});

test("«Экспорт» → «Картинка PNG…» shows the PNG popover", async ({ page, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.drawRect();
  await page.keyboard.press("Escape");
  const exportButton = canvas.toolbar.getByRole("button", { name: "Экспорт", exact: true });

  await exportButton.click();
  await expect(page.getByRole("menuitem", { name: "Проект целиком…" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Картинка PNG…" }).click();
  const popover = page.getByRole("dialog").filter({ hasText: "Сохранить в PNG" });
  await expect(popover).toBeVisible();
  await expect(popover.getByTestId("png-size")).toHaveText(/\d+ × \d+ px/);
  await page.keyboard.press("Escape");
  await expect(popover).toBeHidden();

  // «Проект целиком…»: the project's export dialog.
  await exportButton.click();
  await page.getByRole("menuitem", { name: "Проект целиком…" }).click();
  await expect(page.getByRole("dialog").filter({ hasText: "Экспорт «" })).toBeVisible();
});
