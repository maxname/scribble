// References within a page (decision R4): a participant and a block «как
// ссылка» stand for a block of their own page and show it live; deleting the
// block asks first and «Удалить только этот блок» leaves them local copies;
// one ⌘Z brings the block and the links back. A page opens no other page:
// its only collab documents are its own and the project's presence.

import type { Page } from "@playwright/test";
import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { CollabSockets } from "./support/collab.ts";
import { expect, test } from "./support/fixtures.ts";

const SOURCE: StoredNode = {
  id: "api",
  type: "shape",
  kind: "service",
  x: 32,
  y: 32,
  width: 160,
  height: 80,
  text: "Shared API",
};
// A block «как ссылка» of the source, beside it.
const ALIAS: StoredNode = {
  id: "alias",
  type: "rect",
  x: 256,
  y: 32,
  width: 160,
  height: 80,
  ref: "api",
  text: "Old name",
};
// A block of another page, which this one never shows.
const REMOTE: StoredNode = { ...SOURCE, id: "remote", text: "Remote DB", kind: "database" };
const STORED = { timeout: 15_000 };

type Participants = { name: string; ref?: string }[];

// Selects the source block by its row in «Структура страницы» and deletes it
// «только этот блок» (the dialog lists what refers to it).
async function deleteSource(page: Page, canvas: CanvasPage, referrer: string) {
  await canvas.showSidebar();
  const source = canvas.layers.locator('[data-layer="api"] button[aria-pressed]');
  await source.click();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog");
  // ↗ on a referrer shows it instead: nothing is deleted, it is selected.
  await dialog.getByTitle(new RegExp(`^Показать: .*${referrer}`)).click();
  await expect(dialog).toBeHidden();
  await expect(source).toHaveAttribute("aria-pressed", "false");
  await source.click();
  await page.keyboard.press("Delete");
  await expect(dialog).toContainText(/Блок используется в других (местах|фреймах) этой страницы/);
  await expect(dialog).toContainText(referrer);
  await expect(dialog.getByRole("radio", { name: /Удалить только этот блок/ })).toBeChecked();
  await dialog.getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(dialog).toBeHidden();
}

test("a participant stands for a block of its page; undo restores its link", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      { name: "Architecture", nodes: [SOURCE] },
      { name: "Elsewhere", nodes: [REMOTE] },
    ],
  });
  const sockets = await CollabSockets.install(page);
  const canvas = await openPage(page, project.id, project.pageId);
  const stored = async () => api.storedNodes(project.id, project.pageId);
  const participants = async () =>
    (
      (await stored()).find((node) => node.type === "sequence")?.sequence as
        | { participants: Participants }
        | undefined
    )?.participants;

  // «Взять блоки со схемы» lists this page's blocks, then the other pages'
  // from the project's block index (cross-page-participants.spec.ts).
  await canvas.insert("Последовательность");
  await page.getByRole("button", { name: "Взять блоки со схемы", exact: true }).click();
  const search = page.getByRole("textbox", { name: "Найти блок" });
  const popup = page.getByRole("dialog").filter({ has: search });
  await expect(popup.getByRole("list", { name: "Блоки со схемы" })).toContainText("Shared API");
  await expect(popup.getByRole("region", { name: "Другие страницы" })).toContainText("Remote DB");
  await search.fill("Nothing like it");
  await expect(popup.getByText("Ничего не нашлось", { exact: true })).toBeVisible();
  await search.fill("Shared");
  await popup.getByRole("checkbox", { name: /^Shared API/ }).check();
  await popup.getByRole("button", { name: /^Добавить · 1$/ }).click();
  await expect.poll(participants, STORED).toMatchObject([{ name: "Shared API", ref: "api" }]);
  await page.keyboard.press("Escape");

  // «только этот блок»: the participant keeps the block's name, unlinked.
  await deleteSource(page, canvas, "участник «Shared API»");
  await expect
    .poll(async () => (await stored()).some((node) => node.id === "api"), STORED)
    .toBe(false);
  await expect.poll(async () => (await participants())?.[0]?.ref, STORED).toBeUndefined();
  expect((await participants())?.[0]?.name).toBe("Shared API");

  // One step back: the block and the link.
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await participants())?.[0]?.ref, STORED).toBe("api");
  expect((await stored()).some((node) => node.id === "api")).toBe(true);

  // All along: only this page's document and the project's presence.
  expect([...new Set(sockets.names())].sort()).toEqual(
    [`page:${project.pageId}`, `project:${project.id}`].sort(),
  );
});

test("a block «как ссылка» shows its block live and becomes a local copy with it gone", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [{ name: "Architecture", nodes: [SOURCE, ALIAS] }],
  });
  const canvas = await openPage(page, project.id, project.pageId);
  const alias = async () =>
    (await api.storedNodes(project.id, project.pageId)).find((node) => node.id === "alias");
  // Shown with the block's words, not its own.
  await canvas.showSidebar();
  await expect(canvas.layer("Shared API")).toHaveCount(2);
  await expect(canvas.layer("Old name")).toHaveCount(0);

  await deleteSource(page, canvas, "ссылка «Shared API»");
  await expect
    .poll(async () => {
      const node = await alias();
      return node && { ref: node.ref ?? null, type: node.type, kind: node.kind, text: node.text };
    }, STORED)
    .toEqual({ ref: null, type: "shape", kind: "service", text: "Shared API" });

  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await alias())?.ref, STORED).toBe("api");
  await expect(canvas.layer("Shared API")).toHaveCount(2);
});
