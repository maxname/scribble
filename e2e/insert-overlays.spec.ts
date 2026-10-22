// Acceptance at the edges of the canvas: the smart-block choices must stay
// reachable by pointer as well as by keyboard in either theme.
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} insertion overlays`, { tag: "@layout" }, () => {
    test.use({ colorScheme: theme });
    test("smart block choices remain inside the canvas near its bottom edge", async ({
      page,
      createProject,
      api,
    }, info) => {
      if (info.project.name === "chromium") {
        await page.setViewportSize({ width: 1280, height: 900 });
      }
      await page.route(
        (url) => url.hostname.includes("iconify"),
        (route) => route.fulfill({ json: { icons: [], total: 0, collections: {} } }),
      );
      const project = await createProject();
      const canvas = await openPage(page, project.id, project.pageId);
      await canvas.drawRect({ x: 0.1, y: 0.74 }, { x: 0.3, y: 0.85 });
      await page.keyboard.press("Enter");
      await page.keyboard.type("База");
      const list = page.getByRole("listbox", { name: "Тип блока по имени" });
      await expect(list).toBeVisible();
      const host = await canvas.host.boundingBox();
      const bounds = await list.boundingBox();
      expect(host).not.toBeNull();
      expect(bounds).not.toBeNull();
      if (!host || !bounds) return;
      await page.screenshot({ path: info.outputPath(`smart-block-${theme}.png`) });
      expect(bounds.y).toBeGreaterThanOrEqual(host.y);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(host.y + host.height);
      expect(bounds.x).toBeGreaterThanOrEqual(host.x);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(host.x + host.width);
      // The list stands in for the text toolbar and its hint (the design's 3.2).
      const formatting = page.getByRole("toolbar", { name: "Форматирование текста" });
      await expect(formatting).toBeHidden();
      await expect(page.getByText("Esc — завершить")).toBeHidden();
      // Rows as in the design: the form's badge, each with its key.
      const database = list.getByRole("option", { name: /База данных/ });
      await expect(database).toContainText("форма блока");
      await expect(database).toContainText("Tab");
      // While the type is open the words start at the left, after the place
      // the type's icon will take; afterwards the block's own layout is back.
      const field = page.getByRole("textbox", { name: "Текст блока" });
      const align = () => field.evaluate((element) => getComputedStyle(element).textAlign);
      const left = async () => (await field.boundingBox())?.x ?? 0;
      await expect.poll(align).toBe("left");
      const slotted = await left();
      const plain = list.getByRole("option", { name: /«База» — просто текст/ });
      await plain.click();
      await expect(list).toBeHidden();
      await expect(formatting).toBeVisible();
      await expect.poll(align).toBe("center");
      expect(await left()).toBeLessThan(slotted);
      await page.keyboard.press("Escape");
      await expect
        .poll(
          async () => {
            const nodes = await api.storedNodes(project.id, project.pageId);
            return nodes.find((node) => node.text === "База")?.type;
          },
          { timeout: 15_000 },
        )
        .toBe("rect");
    });

    test("an unmatched long name stays readable in the insertion palette", async ({
      page,
      createProject,
    }, info) => {
      if (info.project.name === "chromium") {
        await page.setViewportSize({ width: 1280, height: 900 });
      }
      const project = await createProject();
      const canvas = await openPage(page, project.id, project.pageId);
      const palette = await canvas.openPalette();
      const name = "ОченьДлинноеНазваниеНовогоСервиса".repeat(4);
      await palette.getByRole("textbox", { name: "Что вставить" }).fill(name);
      const message = palette.getByText(`Ничего не нашлось по «${name}»`, { exact: true });
      await expect(message).toBeVisible();
      expect(
        await message.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
      ).toBe(true);
      const block = palette.getByRole("button", { name: new RegExp(`^Блок «${name}»`) });
      await expect(block).toHaveAttribute("title", `Блок «${name}»`);
      await page.mouse.move(8, 8);
      await page.screenshot({ path: info.outputPath(`empty-search-${theme}.png`) });
      await page.keyboard.press("Enter");
      await expect(palette).toBeHidden();
      await expect(page.getByRole("textbox", { name: "Текст блока" })).toHaveText(name);
    });

    test("keyboard selection scrolls smart block options in a short window", async ({
      page,
      createProject,
    }) => {
      await page.setViewportSize({ width: 1280, height: 360 });
      const project = await createProject();
      const canvas = await openPage(page, project.id, project.pageId);
      await canvas.drawRect({ x: 0.1, y: 0.5 }, { x: 0.3, y: 0.74 });
      await page.keyboard.press("Enter");
      await page.keyboard.type("База");
      const list = page.getByRole("listbox", { name: "Тип блока по имени" });
      await expect(list).toBeVisible();
      // Round to the last option.
      await page.keyboard.press("ArrowUp");
      const plain = list.getByRole("option", { name: /«База» — просто текст/ });
      await expect(plain).toHaveAttribute("aria-selected", "true");
      // The last option is in view (scrolled to when the list is cut; with no
      // text toolbar above the block it may fit whole).
      const bounds = await list.boundingBox();
      const selected = await plain.boundingBox();
      expect((selected?.y ?? 0) + (selected?.height ?? 0)).toBeLessThanOrEqual(
        (bounds?.y ?? 0) + (bounds?.height ?? 0) + 1,
      );
      await page.keyboard.press("Tab");
      await expect(list).toBeHidden();
      await expect(page.getByRole("textbox", { name: "Текст блока" })).toHaveText("База");
    });
  });
}
