// The properties panel: the design's grid (3.1: «Порядок» in the label
// column, paired fields, no grey paragraphs), several blocks (1.6: «Смешано»,
// «По ширине» / «По высоте»), a picked port (5.5), number fields commit a
// typed 0 (audit C6), the frame section's switch rows with hints stay apart
// (D2) and the selection chip «Тип · W × H».

import type { Locator } from "@playwright/test";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

test("the chip under a drawn rectangle names it: «Прямоугольник · W × H»", async ({
  page,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  await canvas.pickTool("r", "Прямоугольник");
  await canvas.dragWorld({ x: 0, y: 0 }, { x: 320, y: 64 });
  // The chip is drawn on the canvas; the canvas describes it as well.
  await expect(canvas.host).toHaveAttribute("aria-description", "Прямоугольник · 320 × 64");
  // Nothing selected (a click on an empty spot): no chip.
  const away = await canvas.world({ x: -32, y: 320 });
  await page.mouse.click(away.x, away.y);
  await expect(canvas.host).not.toHaveAttribute("aria-description", /×/);
});

test("the block panel follows the design's grid: «Порядок» in the label column, paired fields", {
  tag: "@layout",
}, async ({ page, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.drawRect();

  const box = async (locator: Locator) => {
    const found = await locator.boundingBox();
    if (!found) throw new Error("Not on screen");
    return found;
  };
  const panelBox = await box(canvas.panel);
  const label = await box(canvas.panel.getByText("Порядок", { exact: true }));
  const order = canvas.panel.getByRole("group", { name: "Порядок" });
  const orderBox = await box(order);
  // Beside its label, after the 72px label column, to the panel's edge.
  expect(Math.abs(orderBox.y + orderBox.height / 2 - (label.y + label.height / 2))).toBeLessThan(2);
  expect(orderBox.x).toBeGreaterThanOrEqual(label.x + 72);
  expect(orderBox.x + orderBox.width).toBeGreaterThan(panelBox.x + panelBox.width - 12 - 2);
  // Its four buttons (to the front, forward, backward, to the back) share it.
  const widths = await order
    .getByRole("button")
    .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().width));
  expect(widths).toHaveLength(4);
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);

  // Pairs on one line: fill colour | fill type, border colour | border,
  // font | size, emphasis | text colour, line height | paragraph spacing.
  const sameRow = async (a: Locator, b: Locator) => {
    const [first, second] = [await box(a), await box(b)];
    expect(Math.abs(first.y - second.y), "on one line").toBeLessThan(2);
    expect(first.x + first.width).toBeLessThanOrEqual(second.x + 0.5);
  };
  await sameRow(
    canvas.panel.getByRole("button", { name: /^Цвет заливки:/ }),
    canvas.panel.getByRole("combobox", { name: "Тип заливки" }),
  );
  await sameRow(
    canvas.panel.getByRole("button", { name: /^Цвет границы:/ }),
    canvas.panel.getByRole("button", { name: /^Граница:/ }),
  );
  await sameRow(
    canvas.panel.getByRole("group", { name: "Шрифт", exact: true }),
    canvas.panel.getByRole("textbox", { name: "Размер шрифта" }),
  );
  await sameRow(
    canvas.panel.getByRole("group", { name: "Начертание", exact: true }),
    canvas.panel.getByRole("button", { name: /^Цвет текста:/ }),
  );
  await sameRow(
    canvas.panel.getByRole("textbox", { name: "Высота строки" }),
    canvas.panel.getByRole("textbox", { name: "Отступ между абзацами" }),
  );
  // The text colour is written as HEX; the position is named beside the grid.
  await expect(
    canvas.panel.getByRole("button", { name: /^Цвет текста: #[0-9A-F]{6}$/ }),
  ).toBeVisible();
  await expect(canvas.panel.getByText("По центру", { exact: true })).toBeVisible();
  await canvas.panel.getByRole("button", { name: "Сверху слева" }).first().click();
  await expect(canvas.panel.getByText("Слева, сверху", { exact: true })).toBeVisible();

  // The border field is a list: a width picked closes it.
  await canvas.panel.getByRole("button", { name: /^Граница:/ }).click();
  await page.getByRole("menuitemradio", { name: "3 px", exact: true }).click();
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(canvas.panel.getByRole("button", { name: "Граница: 3 px" })).toBeVisible();

  // Grey text is labels, values and one-line hints — no paragraphs.
  await expect(canvas.panel.locator("p")).toHaveCount(0);
  const grey = await canvas.panel
    .locator(".text-muted-foreground")
    .evaluateAll((elements) =>
      elements
        .map((element) => element.textContent?.trim() ?? "")
        .filter((text) => text.length > 40),
    );
  expect(grey, "grey text longer than a hint").toEqual([]);
});

test("the border is a plain list: «Толщина» and «Тип», one click each, one undo step a pick", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      {
        name: "Схема",
        nodes: [
          {
            id: "a",
            type: "rect",
            x: 0,
            y: 0,
            width: 160,
            height: 64,
            text: "",
            strokeWidth: 2.5,
            strokeStyle: "solid",
          },
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await page.keyboard.press("ControlOrMeta+a");
  const stored = async () => {
    const node = (await api.storedNodes(project.id, project.pageId)).find((n) => n.id === "a");
    return { width: node?.strokeWidth, dash: node?.strokeStyle };
  };
  const STORED = { timeout: 15_000 };

  // A width outside the list shows as it is and is ticked nowhere.
  const field = canvas.panel.getByRole("button", { name: "Граница: 2,5 px" });
  await expect(field).toBeVisible();
  await field.click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("group", { name: "Толщина" })).toBeVisible();
  await expect(menu.getByRole("group", { name: "Тип" })).toBeVisible();
  await expect(menu.getByRole("menuitemradio", { checked: true })).toHaveCount(1);
  await expect(menu.getByRole("menuitemradio", { name: "Сплошная" })).toBeChecked();
  await expect(menu.getByRole("menuitemradio")).toHaveCount(13);

  // One click picks 2 px and closes the list.
  await menu.getByRole("menuitemradio", { name: "2 px", exact: true }).click();
  await expect(menu).toBeHidden();
  await expect(canvas.panel.getByRole("button", { name: "Граница: 2 px" })).toBeVisible();
  await expect.poll(stored, STORED).toEqual({ width: 2, dash: "solid" });

  // One more opens it again, both ticked; one click picks «Пунктир».
  await canvas.panel.getByRole("button", { name: "Граница: 2 px" }).click();
  await expect(menu.getByRole("menuitemradio", { name: "2 px", exact: true })).toBeChecked();
  await menu.getByRole("menuitemradio", { name: "Пунктир", exact: true }).click();
  await expect(menu).toBeHidden();
  await expect.poll(stored, STORED).toEqual({ width: 2, dash: "dashed" });

  // The keyboard: Enter opens it, Esc closes it without a change.
  await canvas.panel.getByRole("button", { name: "Граница: 2 px" }).focus();
  await page.keyboard.press("Enter");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  // Each pick is one undo step.
  const undo = canvas.toolbar.getByRole("button", { name: "Отменить", exact: true });
  await undo.click();
  await expect.poll(stored, STORED).toEqual({ width: 2, dash: "solid" });
  await undo.click();
  await expect.poll(stored, STORED).toEqual({ width: 2.5, dash: "solid" });

  // «Нет» switches the border off: the field says so.
  await canvas.panel.getByRole("button", { name: "Граница: 2,5 px" }).click();
  await menu.getByRole("menuitemradio", { name: "Нет", exact: true }).click();
  await expect(canvas.panel.getByRole("button", { name: "Граница: Нет" })).toBeVisible();
  await expect.poll(stored, STORED).toEqual({ width: 2.5, dash: "none" });
});

test("several blocks: «Смешано» where they differ, «По ширине» / «По высоте»", async ({
  page,
  createProject,
}) => {
  const block = { type: "rect" as const, width: 160, height: 64, text: "" };
  const project = await createProject({
    pages: [
      {
        name: "Схема",
        nodes: [
          { id: "a", ...block, x: 0, y: 0, fillColor: "#fefae8", fillStyle: "solid" },
          { id: "b", ...block, x: 256, y: 0, fillColor: "#eaf2fd", fillStyle: "solid" },
          { id: "c", ...block, x: 512, y: 0, fillColor: "#eaf2fd", fillStyle: "solid" },
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await page.keyboard.press("ControlOrMeta+a");
  await expect(canvas.panel.getByRole("heading", { name: "Выбрано: 3", level: 2 })).toBeVisible();
  // Different fills: «Смешано»; the same border: its name.
  await expect(canvas.panel.getByRole("button", { name: "Цвет заливки: Смешано" })).toBeVisible();
  await expect(
    canvas.panel.getByRole("button", { name: /^Цвет границы: (?!Смешано)/ }),
  ).toBeVisible();
  // Two distribute buttons named apart.
  await expect(canvas.panel.getByRole("button", { name: "По ширине" })).toBeEnabled();
  await expect(canvas.panel.getByRole("button", { name: "По высоте" })).toBeEnabled();
  await expect(canvas.panel.getByText("Распределить")).toHaveCount(0);

  // A colour picked for all of them: no longer mixed.
  await canvas.panel.getByRole("button", { name: "Цвет заливки: Смешано" }).click();
  await page.getByRole("button", { name: "Белый", exact: true }).first().click();
  await page.keyboard.press("Escape");
  await expect(canvas.panel.getByRole("button", { name: "Цвет заливки: Белый" })).toBeVisible();
});

test("a picked port: «Порт · Block · :5432», the protocol from a list, its lines", async ({
  page,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      {
        name: "Схема",
        nodes: [
          { id: "a", type: "rect", x: 0, y: 0, width: 160, height: 96, text: "A" },
          {
            id: "b",
            type: "rect",
            x: 320,
            y: 0,
            width: 160,
            height: 96,
            text: "Postgres",
            ports: [{ id: "p", side: "left", t: 0.5, number: "5432", protocol: "postgresql" }],
          },
          {
            id: "link",
            type: "line",
            x1: 160,
            y1: 48,
            x2: 320,
            y2: 48,
            startBinding: { nodeId: "a", side: "right" },
            endBinding: { nodeId: "b", side: "left", port: "p" },
            routing: "straight",
            text: "SQL",
          },
        ],
      },
    ],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  const block = await canvas.world({ x: 400, y: 24 });
  await page.mouse.click(block.x, block.y);
  const port = await canvas.world({ x: 320, y: 48 });
  await page.mouse.click(port.x, port.y);

  await expect(canvas.panel.getByRole("heading", { name: "Порт", level: 2 })).toBeVisible();
  await expect(canvas.panel.getByText("Postgres · :5432", { exact: true })).toBeVisible();
  // The protocol as the list spells it, chosen from the list.
  const protocol = canvas.panel.getByRole("combobox", { name: "Протокол" });
  await expect(protocol).toHaveText(/PostgreSQL/);
  await protocol.click();
  await page.getByRole("option", { name: "gRPC", exact: true }).click();
  await expect(protocol).toHaveText(/gRPC/);
  // «Связи» with its count and the line.
  await expect(canvas.panel.getByRole("button", { name: "Связи", exact: true })).toBeVisible();
  await expect(canvas.panel.getByText(/A → Postgres/)).toBeVisible();
  // No delete button: Delete removes a picked port on the canvas.
  await expect(canvas.panel.getByRole("button", { name: "Удалить порт" })).toHaveCount(0);
});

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

test("«Обрезать содержимое» and «Обложка проекта» keep apart, their hints on one line", {
  tag: "@layout",
}, async ({ page, api, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.drawFrame();
  // Once the page's thumbnail has the frame, the project counts it as its
  // cover by default — the longer hint; a fresh load shows it.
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
  const hint = cover.getByText("Первый фрейм по умолчанию");
  await expect(hint).toBeVisible();
  // A hint under an item is concise and fully readable on one line.
  expect((await hint.boundingBox())?.height, "the cover hint is one line").toBeLessThan(20);
  expect(await hint.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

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
