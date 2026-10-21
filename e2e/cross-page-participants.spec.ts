// Participants standing for blocks of other pages (stage 12 B): a sequence
// on one page links a block of another through the project's block index
// (GET /projects/:pid/blocks, stored by the server with each page). The
// page shows the block's name from the index — never by opening that page —,
// follows a rename there once the index is fetched again, «Показать на
// схеме» opens that page with the block selected, and a deleted block leaves
// the participant its own name with «Связь потеряна».

import type { Page } from "@playwright/test";
import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { CollabSockets } from "./support/collab.ts";
import { expect, type TestProject, test } from "./support/fixtures.ts";

// Server copies (and the block index beside them) are written a moment
// after the edit.
const STORED = { timeout: 15_000 };

const DB: StoredNode = {
  id: "db",
  type: "shape",
  kind: "database",
  x: 64,
  y: 64,
  width: 96,
  height: 80,
  text: "Postgres",
};

type Participant = { name: string; ref?: string; refPage?: string };
type BlockIndex = { pages: { id: string; name: string; blocks: { id: string; name: string }[] }[] };

// The project's block index as the server lists it: the blocks of `pageId`.
async function indexed(
  api: { call<T>(method: string, path: string): Promise<T> },
  project: TestProject,
  pageId: string,
) {
  const index = await api.call<BlockIndex>("GET", `/projects/${project.id}/blocks`);
  return index.pages.find((page) => page.id === pageId)?.blocks.map((block) => block.name) ?? [];
}

// Selects the diagram by its row in «Структура страницы» (as an object, not
// edited): the panel shows «Связи с блоками».
async function selectDiagram(page: Page, canvas: CanvasPage, id: string) {
  await canvas.showSidebar();
  await canvas.layers.locator(`[data-layer="${id}"] button[aria-pressed]`).click();
  await expect(canvas.panel.getByText("Связи с блоками")).toBeVisible();
  await page.mouse.move(0, 0);
}

test("a participant stands for a block of another page, through the block index", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      { name: "Сценарий", nodes: [] },
      { name: "Хранилища", nodes: [DB] },
    ],
  });
  const pages = await api.listPages(project.id);
  const storage = pages.find((record) => record.name === "Хранилища")?.id ?? "";
  expect(storage).not.toBe("");
  // Imported pages are indexed at once.
  expect(await indexed(api, project, storage)).toEqual(["Postgres"]);

  const sockets = await CollabSockets.install(page);
  const canvas = await openPage(page, project.id, project.pageId);
  const diagram = async () =>
    (await api.storedNodes(project.id, project.pageId)).find((node) => node.type === "sequence");
  const participants = async () =>
    ((await diagram())?.sequence as { participants: Participant[] } | undefined)?.participants;

  // «Взять блоки со схемы»: the block is under «Другие страницы» › «Хранилища».
  await canvas.insert("Последовательность");
  await page.getByRole("button", { name: "Взять блоки со схемы", exact: true }).click();
  const search = page.getByRole("textbox", { name: "Найти блок" });
  const popup = page.getByRole("dialog").filter({ has: search });
  const others = popup.getByRole("region", { name: "Другие страницы" });
  await expect(others.getByRole("list", { name: "Блоки страницы «Хранилища»" })).toContainText(
    "Postgres",
  );
  // A page's name finds its blocks.
  await search.fill("хранилища");
  await others.getByRole("checkbox", { name: "Postgres" }).check();
  await popup.getByRole("button", { name: /^Добавить · 1$/ }).click();
  await expect
    .poll(participants, STORED)
    .toEqual([expect.objectContaining({ name: "Postgres", ref: "db", refPage: storage })]);
  // Out of the edit mode (its crumbs), the diagram still selected: its
  // link, by page.
  await canvas.crumbs.click();
  const links = canvas.panel.getByRole("button", { name: /Postgres · страница «Хранилища»/ });
  await expect(links).toBeVisible();
  // The page never opened the other page's document.
  expect([...new Set(sockets.names())].sort()).toEqual(
    [`page:${project.pageId}`, `project:${project.id}`].sort(),
  );

  // «Показать на схеме» opens that page with the block selected.
  const id = (await diagram())?.id ?? "";
  await links.click();
  await expect(page).toHaveURL(new RegExp(`/pages/${storage}`));
  await canvas.waitReady();
  await expect(canvas.host).toHaveAttribute("aria-description", /База данных/);
  await expect(page).not.toHaveURL(/block=/);

  // Renamed there: once stored, the index has the new name, and the
  // scenario shows it (fetched again on opening).
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Postgres Pro");
  await page.keyboard.press("Escape");
  await expect
    .poll(
      async () => (await api.storedNodes(project.id, storage)).find((n) => n.id === "db")?.text,
      STORED,
    )
    .toBe("Postgres Pro");
  await expect.poll(() => indexed(api, project, storage), STORED).toEqual(["Postgres Pro"]);
  const back = await openPage(page, project.id, project.pageId);
  await selectDiagram(page, back, id);
  await expect(
    back.panel.getByRole("button", { name: /Postgres Pro · страница «Хранилища»/ }),
  ).toBeVisible();
  // Shown, never written: the participant keeps the name it was linked with.
  expect((await participants())?.[0]?.name).toBe("Postgres");

  // Deleted there (nothing on that page refers to it): the link is lost, the
  // participant keeps its own name.
  const storagePage = await openPage(page, project.id, storage);
  await storagePage.showSidebar();
  await storagePage.layers.locator('[data-layer="db"] button[aria-pressed]').click();
  await page.keyboard.press("Delete");
  await expect
    .poll(
      async () => (await api.storedNodes(project.id, storage)).some((n) => n.id === "db"),
      STORED,
    )
    .toBe(false);
  await expect.poll(() => indexed(api, project, storage), STORED).toEqual([]);
  const after = await openPage(page, project.id, project.pageId);
  await selectDiagram(page, after, id);
  const lost = after.panel.getByText("Связь потеряна", { exact: true });
  await expect(lost).toBeVisible();
  await expect(lost.locator("xpath=..")).toContainText("Postgres");
  expect(await participants()).toEqual([
    expect.objectContaining({ name: "Postgres", ref: "db", refPage: storage }),
  ]);
});
