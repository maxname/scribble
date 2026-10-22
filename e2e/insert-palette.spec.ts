// The «+ Вставить» palette (the spec's «Вставка», screens 1.2–1.5) and the
// smart block («Умный блок», 3.2): «/» and the toolbar's button open the
// palette, Tab goes through its sections, «Всё» shows the blocks as cards and
// «Контейнер» as its own section, a search lists the project's components,
// catalog blocks (the library's forms — no technologies), icons and templates
// in that order with what matched highlighted, Enter puts the first one in
// (its form and name, typed over), nothing found offers a plain block with
// that name, a diagram opens for editing, the project's diagrams are put in
// as copies («Шаблоны проекта»), a tile can be dragged onto the canvas; the
// name typed into a new block lists the catalog blocks it may be and Tab
// turns it into one.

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
  await expect(palette.getByText("Блок-схема", { exact: true })).toBeVisible();
  await expect(palette.getByRole("button", { name: "Решение", exact: true })).toBeVisible();
  // No technologies among them.
  await expect(palette.getByRole("button", { name: /PostgreSQL|Greenplum|Kafka/ })).toHaveCount(0);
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

test("«база» lists «База данных» first; Enter puts it in, its name typed over", async ({
  page,
  api,
  createProject,
}) => {
  await mockIconify(page);
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const palette = await canvas.openPalette();
  await page.keyboard.type("база");
  // Results come grouped, blocks first.
  await expect(palette.getByRole("group", { name: "Блоки" })).toBeVisible();
  // The first row is highlighted.
  await expect(palette.locator("[data-active]")).toContainText("База данных");
  // Its kind word gives way to ↵ while it is highlighted.
  await expect(palette.locator("[data-active]")).toContainText("↵");
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  // Named by its form: typed over straight away.
  const field = page.getByRole("textbox", { name: "Текст блока" });
  await expect(field).toBeFocused();
  await page.keyboard.press("Escape");
  await expect
    .poll(
      async () => blockNamed(await api.storedNodes(project.id, project.pageId), "База данных"),
      STORED,
    )
    .toEqual({ type: "shape", kind: "database", icons: 0 });
});

test("«postgres» finds no technology block: only icons", async ({ page, createProject }) => {
  await mockIconify(page, { postgres: ["logos:postgresql", "devicon:postgresql"] });
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const palette = await canvas.openPalette();
  await page.keyboard.type("postgres");
  const groups = palette.getByRole("group");
  await expect
    .poll(async () => groups.evaluateAll((all) => all.map((g) => g.getAttribute("aria-label"))))
    .toEqual(["Иконки"]);
  await expect(palette.getByRole("group", { name: "Блоки" })).toHaveCount(0);
  await expect(palette.getByRole("button", { name: /PostgreSQL/ })).toHaveCount(0);
  // Iconify's icon, one per name, highlighted.
  await expect(palette.getByRole("group", { name: "Иконки" }).getByRole("button")).toHaveCount(1);
  await expect(palette.locator("[data-active]")).toContainText("postgresql");
  // «Блоки» narrows it to nothing.
  await palette.getByRole("tab", { name: "Блоки", exact: true }).click();
  await expect(palette.getByText("Ничего не нашлось по «postgres»", { exact: true })).toBeVisible();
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
  // The spec's example.
  await page.keyboard.type("vault");
  await expect(palette.getByText("Ничего не нашлось по «vault»", { exact: true })).toBeVisible();
  await expect(palette.getByText("Можно так", { exact: true })).toBeVisible();
  await expect(palette.locator("[data-active]")).toContainText("Блок «vault»");
  await expect(palette.getByRole("button", { name: /^Загрузить иконку/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  // Its words can be typed on straight away.
  await expect(page.getByRole("textbox", { name: "Текст блока" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect
    .poll(
      async () => blockNamed(await api.storedNodes(project.id, project.pageId), "vault"),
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
  await page.keyboard.type("База");
  const list = page.getByRole("listbox", { name: "Тип блока по имени" });
  await expect(list).toBeVisible();
  await expect(list.getByRole("option").first()).toContainText("База данных");
  await expect(list.getByRole("option").first()).toContainText("форма блока");
  await expect(list.getByRole("option", { name: /«База» — просто текст/ })).toBeVisible();
  await expect(canvas.panel.getByText("Новый блок · тип по имени")).toBeVisible();

  await page.keyboard.press("Tab");
  await expect(list).toBeHidden();
  // Typing goes on, after the catalog's name.
  const field = page.getByRole("textbox", { name: "Текст блока" });
  await expect(field).toBeFocused();
  await expect(field).toHaveText("База данных");
  await page.keyboard.press("Escape");
  await expect
    .poll(
      async () => blockNamed(await api.storedNodes(project.id, project.pageId), "База данных"),
      STORED,
    )
    .toEqual({ type: "shape", kind: "database", icons: 0 });

  // Its label edited later lists nothing.
  await page.keyboard.press("Enter");
  await page.keyboard.type(" заказов");
  await expect(field).toHaveText("База данных заказов");
  await expect(list).toBeHidden();
  await page.keyboard.press("Escape");
});

test("Esc leaves a new block's name without a type", async ({ page, api, createProject }) => {
  await mockIconify(page);
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.drawRect();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Очередь");
  const list = page.getByRole("listbox", { name: "Тип блока по имени" });
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect
    .poll(
      async () => blockNamed(await api.storedNodes(project.id, project.pageId), "Очередь"),
      STORED,
    )
    .toEqual({ type: "rect", kind: undefined, icons: 0 });
});

test("«Всё»: blocks as cards, «Контейнер» its own section; the search grouped and highlighted", async ({
  page,
  createProject,
}) => {
  await mockIconify(page, { server: ["logos:server", "devicon:server", "mdi:server-network"] });
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const palette = await canvas.openPalette();
  const titles = palette.locator("span.font-semibold");
  await expect(titles).toContainText(["Блоки", "Диаграммы", "Контейнер"]);
  await expect(palette.getByRole("button", { name: "Контейнер", exact: true })).toContainText(
    "для блоков; зона, шифрование, ряды и тримап — в свойствах",
  );
  // Eight blocks, the container not among them.
  await expect(palette.getByRole("button", { name: "Внешняя система", exact: true })).toBeVisible();

  // The search: groups in the spec's order, what matched highlighted, the
  // kind word on the right and ↵ on the highlighted row only.
  await page.keyboard.type("server");
  const groups = palette.getByRole("group");
  await expect
    .poll(async () => groups.evaluateAll((all) => all.map((g) => g.getAttribute("aria-label"))))
    .toEqual(["Блоки", "Иконки"]);
  // «Сервер», found by its alias.
  await expect(palette.locator("[data-active]")).toContainText("Сервер");
  await expect(palette.locator("[data-active]")).toContainText("«server»");
  await expect(palette.locator("[data-active]")).toContainText("↵");
  // Iconify: a couple beside the catalog, one per name, what matched marked.
  const icons = palette.getByRole("group", { name: "Иконки" }).getByRole("button");
  await expect(icons).toHaveCount(2);
  await expect(icons.first().locator("mark")).toHaveText(/^server$/i);
});

// A page holding a sequence in the frame «Оплата заказа»; its participant
// stands for the page's block «db».
const SCENARIOS = {
  name: "Сценарии",
  nodes: [
    {
      id: "sheet",
      type: "frame",
      x: 0,
      y: 0,
      width: 900,
      height: 600,
      text: "Оплата заказа",
    },
    {
      id: "db",
      type: "shape",
      kind: "database",
      x: 32,
      y: 32,
      width: 96,
      height: 80,
      text: "Postgres",
      parent: "sheet",
    },
    {
      id: "seq",
      type: "sequence",
      x: 160,
      y: 64,
      width: 600,
      height: 300,
      parent: "sheet",
      text: "Последовательность",
      sequence: {
        participants: [
          { id: "a", name: "Клиент", kind: "actor", tone: "blue" },
          { id: "b", name: "Postgres", kind: "database", tone: "green", ref: "db" },
        ],
        items: [{ type: "message", id: "m1", from: "a", to: "b", text: "INSERT", kind: "sync" }],
      },
    },
  ],
};

test("«Шаблоны проекта»: another page's diagram is put in as a copy", async ({
  page,
  api,
  createProject,
}) => {
  await mockIconify(page);
  const project = await createProject({ pages: [{ name: "Схема", nodes: [] }, SCENARIOS] });
  const scenarios = (await api.listPages(project.id))[1]?.id ?? "";
  const canvas = await openPage(page, project.id, project.pageId);
  const palette = await canvas.openPalette();
  await palette.getByRole("tab", { name: "Диаграммы", exact: true }).click();
  await expect(palette.getByText("Шаблоны проекта", { exact: true })).toBeVisible();
  const template = palette.getByRole("button", { name: "Оплата заказа", exact: true });
  await expect(template).toContainText("последовательность");
  await template.click();
  await expect(palette).toBeHidden();
  // A copy: a new id, the scenario as it was, its participant still the
  // other page's block.
  await expect
    .poll(async () => {
      const nodes = await api.storedNodes(project.id, project.pageId);
      const copy = nodes.find((node) => node.type === "sequence");
      const sequence = copy?.sequence as
        | { participants: { name: string; ref?: string; refPage?: string }[] }
        | undefined;
      return copy && { fresh: copy.id !== "seq", participants: sequence?.participants };
    }, STORED)
    .toEqual({
      fresh: true,
      participants: [
        expect.objectContaining({ name: "Клиент" }),
        expect.objectContaining({ name: "Postgres", ref: "db", refPage: scenarios }),
      ],
    });
  // The search finds it under «Шаблоны», with what it holds.
  await canvas.openPalette();
  await page.keyboard.type("оплата");
  const found = palette.getByRole("group", { name: "Шаблоны" });
  await expect(found).toContainText("Оплата заказа");
  await expect(found).toContainText("последовательность · 2 участника");
  await expect(found.locator("[data-active]")).toContainText("↵");
});

test("«Экспорт» opens the export dialog, no menu in between", async ({ page, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const exportButton = canvas.toolbar.getByRole("button", { name: "Экспорт", exact: true });
  await exportButton.click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Экспорт «" });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  // Shown pressed while its dialog is open.
  await expect(page.locator("[data-toolbar-slot=export]")).toHaveAttribute("data-active", "true");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});
