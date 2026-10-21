// A page's canvas in the browser: opening it, waiting until it is live, and
// working on it the way a user does (keys, pointer drags on the Pixi canvas).

import { expect, type Locator, type Page } from "@playwright/test";

// A point on the canvas as fractions of its size (0..1 from the top-left).
export interface CanvasPoint {
  x: number;
  y: number;
}

// Modifier keys held with a dispatched key.
export interface Modifiers {
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

// The first open of a page also loads the editor's chunk and Pixi.
const READY_TIMEOUT = 30_000;
// Where a new page's view puts the world origin (editor.ts, the camera).
const DEFAULT_ORIGIN = 64;

export class CanvasPage {
  // The canvas host (role «application», «Холст страницы»).
  readonly host: Locator;
  // Pixi's <canvas>, there once the editor is mounted.
  readonly surface: Locator;
  // The bottom toolbar, and its tools (the pointer and the shapes).
  readonly toolbar: Locator;
  readonly tools: Locator;
  // The sidebar's «Структура страницы» list.
  readonly layers: Locator;
  // The properties panel on the right (editors, something selected).
  readonly panel: Locator;
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
    this.host = page.getByRole("application", { name: "Холст страницы" });
    this.surface = this.host.locator("canvas");
    this.toolbar = page.getByRole("toolbar", { name: "Панель холста" });
    this.tools = page.getByRole("group", { name: "Инструменты" });
    this.layers = page.getByRole("list", { name: "Структура страницы" });
    this.panel = page.getByRole("complementary", { name: "Свойства" });
  }

  // Mounted and synced: the status pill is gone once the document is synced,
  // but so it is before it shows; «Экспорт» is enabled only when synced (for
  // viewers too), so that is the signal.
  async waitReady(): Promise<void> {
    await expect(this.surface).toBeVisible({ timeout: READY_TIMEOUT });
    await expect(this.toolbar.getByRole("button", { name: "Экспорт", exact: true })).toBeEnabled({
      timeout: READY_TIMEOUT,
    });
  }

  // A toolbar tool by its label («Прямоугольник», «Линия», …).
  tool(label: string): Locator {
    return this.tools.getByRole("button", { name: label, exact: true });
  }

  // Drawing tools are enabled only on a writable, synced page.
  async expectEditable(): Promise<void> {
    await expect(this.tool("Прямоугольник")).toBeEnabled();
  }

  async expectReadOnly(): Promise<void> {
    await expect(this.page.getByText("Только просмотр", { exact: true })).toBeVisible();
    await expect(this.tool("Прямоугольник")).toBeDisabled();
  }

  // Picks a tool by its key, checking the toolbar shows it picked.
  async pickTool(key: string, label: string): Promise<void> {
    await this.page.keyboard.press(key);
    await expect(this.tool(label)).toHaveAttribute("aria-pressed", "true");
  }

  // Page coordinates of a canvas point.
  async at(point: CanvasPoint): Promise<{ x: number; y: number }> {
    const box = await this.host.boundingBox();
    if (!box) {
      throw new Error("The canvas is not on screen");
    }
    return { x: box.x + box.width * point.x, y: box.y + box.height * point.y };
  }

  async click(point: CanvasPoint): Promise<void> {
    const { x, y } = await this.at(point);
    await this.page.mouse.click(x, y);
  }

  // A pointer drag in steps, as the editor tracks moves between down and up.
  async drag(from: CanvasPoint, to: CanvasPoint): Promise<void> {
    const start = await this.at(from);
    const end = await this.at(to);
    await this.page.mouse.move(start.x, start.y);
    await this.page.mouse.down();
    await this.page.mouse.move(end.x, end.y, { steps: 8 });
    await this.page.mouse.up();
  }

  // Page coordinates of a world point on a page whose view is still the
  // editor's default (the origin 64 px in from the canvas' top-left, 100%).
  async world(point: { x: number; y: number }): Promise<{ x: number; y: number }> {
    const box = await this.host.boundingBox();
    if (!box) {
      throw new Error("The canvas is not on screen");
    }
    return { x: box.x + DEFAULT_ORIGIN + point.x, y: box.y + DEFAULT_ORIGIN + point.y };
  }

  // The colour of the screen pixel at page coordinates (what the canvas drew
  // there: Pixi's drawing is not in the DOM), as [r, g, b].
  async pixel(at: { x: number; y: number }): Promise<[number, number, number]> {
    const shot = await this.page.screenshot({
      clip: { x: Math.round(at.x) - 1, y: Math.round(at.y) - 1, width: 3, height: 3 },
    });
    return this.page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d") as CanvasRenderingContext2D;
      context.drawImage(image, 0, 0);
      const [r = 0, g = 0, b = 0] = context.getImageData(
        Math.floor(image.width / 2),
        Math.floor(image.height / 2),
        1,
        1,
      ).data;
      return [r, g, b] as [number, number, number];
    }, shot.toString("base64"));
  }

  // A drag between two world points (see `world`).
  async dragWorld(from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
    const start = await this.world(from);
    const end = await this.world(to);
    await this.page.mouse.move(start.x, start.y);
    await this.page.mouse.down();
    await this.page.mouse.move(end.x, end.y, { steps: 8 });
    await this.page.mouse.up();
  }

  // A drag from a canvas point by screen px (world px at 100%).
  async dragBy(from: CanvasPoint, by: { x: number; y: number }): Promise<void> {
    const start = await this.at(from);
    await this.page.mouse.move(start.x, start.y);
    await this.page.mouse.down();
    await this.page.mouse.move(start.x + by.x, start.y + by.y, { steps: 8 });
    await this.page.mouse.up();
  }

  // R, then a drag from one corner to the other.
  async drawRect(from: CanvasPoint = { x: 0.4, y: 0.35 }, to: CanvasPoint = { x: 0.55, y: 0.5 }) {
    await this.pickTool("r", "Прямоугольник");
    await this.drag(from, to);
  }

  // The selected block's words: Enter starts editing, Escape ends it.
  async writeLabel(text: string): Promise<void> {
    await this.page.keyboard.press("Enter");
    await this.page.keyboard.type(text);
    await this.page.keyboard.press("Escape");
    await expect(this.layer(text.split("\n")[0] ?? text)).toBeVisible();
  }

  // The line tool (its button: the keyboard may be in a text field), then a
  // drag from one end to the other (an end dropped on a block is attached
  // to it).
  async drawLine(from: CanvasPoint, to: CanvasPoint): Promise<void> {
    await this.tool("Линия").click();
    await expect(this.tool("Линия")).toHaveAttribute("aria-pressed", "true");
    await this.drag(from, to);
  }

  // F (a frame), then a drag from one corner to the other.
  async drawFrame(from: CanvasPoint = { x: 0.3, y: 0.3 }, to: CanvasPoint = { x: 0.6, y: 0.65 }) {
    await this.pickTool("f", "Фрейм");
    await this.drag(from, to);
  }

  // The «+ Вставить» palette (open).
  get palette(): Locator {
    return this.page.getByRole("dialog", { name: "Вставить" });
  }

  // Opens the palette by its button (or «Ещё инструменты» → «Вставить…»
  // where the bar has no room for it); its search field has the focus.
  async openPalette(): Promise<Locator> {
    const button = this.toolbar.getByRole("button", { name: "Вставить", exact: true });
    if (await button.isVisible()) {
      await button.click();
    } else {
      await this.toolbar.getByRole("button", { name: "Ещё инструменты" }).click();
      await this.page.getByRole("menuitem", { name: "Вставить…" }).click();
    }
    await expect(this.palette.getByRole("textbox", { name: "Что вставить" })).toBeFocused();
    return this.palette;
  }

  // «+ Вставить» → «Диаграммы» → «Последовательность», «Карта мыслей» or
  // «Модель данных» (a table, «Таблица»): put on the frame holding the
  // selection (else the one under the view's middle, else the page) where
  // there is room; a diagram is then edited.
  async insert(label: "Последовательность" | "Карта мыслей" | "Таблица"): Promise<void> {
    const palette = await this.openPalette();
    await palette.getByRole("tab", { name: "Диаграммы" }).click();
    const name = label === "Таблица" ? "Модель данных" : label;
    await palette.getByRole("button", { name, exact: true }).click();
    await expect(palette).toBeHidden();
  }

  // The breadcrumbs of the diagram being edited («Оплата заказа ›
  // Последовательность · Esc — выйти»); a click on them leaves it.
  get crumbs(): Locator {
    return this.page.getByRole("button", { name: /Esc — выйти/ });
  }

  // «Редактировать» over the selected diagram.
  get editDiagram(): Locator {
    return this.page.getByRole("button", { name: /^Редактировать двойной клик/ });
  }

  // A tool of the diagram being edited («Участник», «Узел»…), on the bar.
  diagramTool(label: string): Locator {
    return this.toolbar.getByRole("button", { name: label, exact: true });
  }

  // A key press as the browser reports it on another keyboard layout, which
  // Playwright's keyboard cannot switch to: `key` is what the layout types,
  // `code` the physical key («к» on KeyR on a Russian layout). Dispatched on
  // the focused element, bubbling up to the editor's window listener.
  async pressOnLayout(key: string, code: string, modifiers: Modifiers = {}): Promise<void> {
    await this.page.evaluate(
      (init) => {
        const target = document.activeElement ?? document.body;
        for (const type of ["keydown", "keyup"]) {
          target.dispatchEvent(
            new KeyboardEvent(type, { ...init, bubbles: true, cancelable: true }),
          );
        }
      },
      { key, code, ...modifiers },
    );
  }

  // Opens the sidebar (with «Структура страницы») where the window folded it
  // to leave the canvas its room (768 px for editors, workspace-layout.ts);
  // the properties panel then floats over the canvas.
  async showSidebar(): Promise<void> {
    const show = this.page.getByRole("button", { name: "Показать боковую панель" });
    if (await show.isVisible()) {
      await show.click();
      await expect(this.layers).toBeVisible();
    }
  }

  // A row of «Структура страницы» by its name (a node's label, else its type).
  layer(name: string): Locator {
    return this.layers.getByRole("button", { name, exact: true });
  }

  // Unfolds a frame's (or group's) row in «Структура страницы».
  async unfoldLayer(name: string): Promise<void> {
    await this.layers
      .getByRole("listitem")
      .filter({ has: this.page.getByRole("button", { name, exact: true }) })
      .getByRole("button", { name: "Развернуть" })
      .click();
  }

  // Unfolds every folder of lines shown in «Структура страницы» (each
  // level's lines are listed in one, folded at first).
  async unfoldLines(): Promise<void> {
    const folded = this.layers
      .locator('li[data-kind="lines"]')
      .getByRole("button", { name: "Развернуть" });
    while ((await folded.count()) > 0) await folded.first().click();
  }

  // The canvas' status pill by its words («Нет связи · правки не сохранены»).
  status(label: string): Locator {
    return this.page.getByText(label, { exact: true });
  }

  // The outline's note for a page with nothing on it.
  get emptyNote(): Locator {
    return this.page.getByText("На странице пока пусто.", { exact: true });
  }
}

// Opens a page of a project (its first or remembered one without `pageId`)
// and waits until its canvas is mounted and synced.
export async function openPage(page: Page, projectId: string, pageId?: string) {
  await page.goto(pageId ? `/projects/${projectId}/pages/${pageId}` : `/projects/${projectId}`);
  if (!pageId) {
    await page.waitForURL(new RegExp(`/projects/${projectId}/pages/[0-9a-f-]{36}`));
  }
  const canvas = new CanvasPage(page);
  await canvas.waitReady();
  return canvas;
}
