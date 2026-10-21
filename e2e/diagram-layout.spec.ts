// Panels and diagram overlays at 1280, 1024 and 768 px: readable labels,
// equal segments, reachable actions, and the same light paper in both themes.
import type { Locator } from "@playwright/test";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

async function inside(inner: Locator, outer: Locator) {
  await expect(inner).toBeVisible();
  const [item, host] = await Promise.all([inner.boundingBox(), outer.boundingBox()]);
  expect(item).not.toBeNull();
  expect(host).not.toBeNull();
  if (!item || !host) return;
  expect(item.x).toBeGreaterThanOrEqual(host.x - 1);
  expect(item.y).toBeGreaterThanOrEqual(host.y - 1);
  expect(item.x + item.width).toBeLessThanOrEqual(host.x + host.width + 1);
  expect(item.y + item.height).toBeLessThanOrEqual(host.y + host.height + 1);
}

async function equalWidths(items: Locator) {
  const widths = await items.evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().width),
  );
  expect(widths.length).toBeGreaterThan(1);
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
}

async function unobstructed(panel: Locator) {
  const obstructions = await panel.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const found: string[] = [];
    for (let x = box.left + 16; x < box.right - 16; x += 24) {
      for (let y = box.top + 16; y < box.bottom - 16; y += 24) {
        const hit = document.elementFromPoint(x, y);
        if (hit && !element.contains(hit)) {
          found.push(hit.getAttribute("aria-label") ?? hit.textContent ?? hit.tagName);
        }
      }
    }
    return [...new Set(found)];
  });
  expect(obstructions, "diagram controls must stay behind the text editor").toEqual([]);
}

// Check rendered text, including text hidden by ellipsis. Element bounds
// alone cannot tell whether a short button cuts off its label.
async function readableLabels(root: Locator) {
  const clipped = await root.evaluate((element) => {
    const found: string[] = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const text = node.textContent?.trim();
      const parent = node.parentElement;
      if (!text || !parent || parent.closest('[aria-hidden="true"], .sr-only')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height) continue;
        for (let box: Element | null = parent; box; box = box.parentElement) {
          const style = getComputedStyle(box);
          const bounds = box.getBoundingClientRect();
          if (
            bounds.width > 0 &&
            (box === element || box.tagName === "BUTTON" || style.overflowX !== "visible") &&
            (rect.left < bounds.left - 1 || rect.right > bounds.right + 1)
          ) {
            found.push(text);
            break;
          }
          if (box === element) break;
        }
      }
    }
    return [...new Set(found)];
  });
  expect(clipped, "labels must be readable without clipping or ellipsis").toEqual([]);
}

const diagrams = [
  { name: "Последовательность", text: "Открыть как Mermaid", title: "Текст · Mermaid" },
  { name: "Карта мыслей", text: "Открыть как текст", title: "Конспект · Markdown" },
  { name: "Модель данных", text: "Открыть как DDL", title: "Модель данных · DDL" },
] as const;

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} diagram panels`, { tag: "@layout" }, () => {
    test.use({ colorScheme: theme });
    for (const diagram of diagrams) {
      test(`${diagram.name}: palette, settings and text fit the canvas`, async ({
        page,
        createProject,
      }, info) => {
        if (info.project.name === "chromium") {
          await page.setViewportSize({ width: 1280, height: 900 });
        }
        const project = await createProject({ label: `layout ${diagram.name} ${theme}` });
        const canvas = await openPage(page, project.id, project.pageId);
        await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${theme}\\b`));
        const palette = await canvas.openPalette();
        await palette.getByRole("tab", { name: "Диаграммы", exact: true }).click();
        await equalWidths(palette.getByRole("tab"));
        await readableLabels(palette);
        const paletteBox = await palette.boundingBox();
        const viewport = page.viewportSize();
        expect(paletteBox?.x).toBeGreaterThanOrEqual(0);
        expect((paletteBox?.x ?? 0) + (paletteBox?.width ?? 0)).toBeLessThanOrEqual(
          viewport?.width ?? 0,
        );
        if (diagram.name === "Последовательность") {
          await page.screenshot({ path: info.outputPath(`palette-${theme}.png`) });
        }
        await palette.getByRole("button", { name: diagram.name, exact: true }).click();
        await expect(palette).toBeHidden();
        await expect(canvas.crumbs).toContainText(diagram.name);
        await readableLabels(canvas.panel);
        await inside(canvas.crumbs, canvas.host);
        if (diagram.name === "Последовательность") {
          const empty = page.getByRole("region", { name: "Пустая последовательность" });
          await expect(empty).toBeVisible();
          await inside(empty, canvas.host);
          await readableLabels(empty);
          await equalWidths(
            canvas.panel.getByRole("group", { name: "Ответы", exact: true }).getByRole("button"),
          );
          await equalWidths(
            canvas.panel.getByRole("group", { name: "Шаг", exact: true }).getByRole("button"),
          );
        } else if (diagram.name === "Карта мыслей") {
          for (const label of ["Цвет по веткам", "Скруглённые ветки"]) {
            const toggle = canvas.panel.getByRole("switch", { name: new RegExp(`^${label}`) });
            await expect(toggle).toBeChecked();
            await toggle.click();
            await expect(toggle).not.toBeChecked();
          }
        } else {
          await expect(canvas.panel.getByRole("switch", { name: /^Типы колонок/ })).toBeVisible();
          await expect(canvas.panel.getByRole("switch", { name: /^Только ключи/ })).toBeVisible();
        }
        await page.mouse.move(8, 8);
        await page.screenshot({ path: info.outputPath(`diagram-${theme}.png`) });
        // A clear part of the desk: light paper in the light theme, the dark
        // desk in the dark one (sheets stay print-light there — canvas-theme).
        const desk = await canvas.pixel(await canvas.at({ x: 0.03, y: 0.7 }));
        if (theme === "light") expect(Math.min(...desk)).toBeGreaterThan(220);
        else expect(Math.max(...desk)).toBeLessThan(48);
        await canvas.panel.getByRole("button", { name: diagram.text, exact: true }).click();
        const text = page.getByRole("region", { name: diagram.title, exact: true });
        await expect(text).toBeVisible();
        await inside(text, canvas.host);
        await readableLabels(text);
        await unobstructed(text);
        await expect(text.getByRole("textbox", { name: "Код диаграммы" })).toBeVisible();
        await page.mouse.move(8, 8);
        await page.screenshot({ path: info.outputPath(`text-${theme}.png`) });
        await text.getByRole("button", { name: "Скрыть текст", exact: true }).click();
        await expect(text).toBeHidden();
        await expect(canvas.crumbs).toBeVisible();
      });
    }
  });
}
