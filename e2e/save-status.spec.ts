// Whether my edits are saved (audit U3): the canvas' pill says so when the
// connection drops with edits not yet in, goes away once they are, and the
// tab asks before closing or reloading over unsaved edits.

import { openPage } from "./support/canvas.ts";
import { CollabNetwork } from "./support/collab.ts";
import { expect, test } from "./support/fixtures.ts";

const UNSAVED = "Нет связи · правки не сохранены";

test("a lost connection with an edit not yet saved shows «Нет связи · правки не сохранены» until it is saved", async ({
  page,
  createProject,
}) => {
  const project = await createProject();
  const network = await CollabNetwork.install(page);
  const canvas = await openPage(page, project.id, project.pageId);

  // The edit goes out but the server does not get it: still saving.
  network.hold();
  await canvas.drawRect();
  await expect(canvas.layer("Прямоугольник")).toHaveCount(1);
  await expect(canvas.status("Сохраняется…")).toBeVisible();

  // The connection drops before it is in.
  network.offline();
  await expect(canvas.status(UNSAVED)).toBeVisible();
  await expect(canvas.tool("Прямоугольник")).toBeDisabled();

  // Back online: the provider reconnects and sends what the server lacks.
  network.online();
  await expect(canvas.status(UNSAVED)).toBeHidden({ timeout: 20_000 });
  await canvas.expectEditable();
  await expect(canvas.status("Сохраняется…")).toBeHidden();

  // It was saved: a fresh load has it.
  await page.reload();
  await canvas.waitReady();
  await expect(canvas.layer("Прямоугольник")).toHaveCount(1);
});

test("closing or reloading the tab over an unsaved edit asks first", async ({
  page,
  createProject,
}) => {
  const project = await createProject();
  const network = await CollabNetwork.install(page);
  const canvas = await openPage(page, project.id, project.pageId);
  const dialogs: string[] = [];
  let answer: "accept" | "dismiss" = "dismiss";
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.type());
    void (answer === "accept" ? dialog.accept() : dialog.dismiss());
  });

  network.hold();
  await canvas.drawRect();
  await expect(canvas.status("Сохраняется…")).toBeVisible();

  // Closing asks; staying keeps the tab.
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => dialogs).toEqual(["beforeunload"]);
  expect(page.isClosed()).toBe(false);

  // Reloading asks too; leaving goes on with the reload.
  answer = "accept";
  await page.reload();
  expect(dialogs).toEqual(["beforeunload", "beforeunload"]);
  network.online();
  await canvas.waitReady();
});

test("with everything saved, the tab closes without asking", async ({
  page,
  api,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.type());
    void dialog.dismiss();
  });

  await canvas.drawRect();
  await expect(canvas.layer("Прямоугольник")).toHaveCount(1);
  // Saved: stored on the server (long after it acknowledged the edit), and
  // the canvas shows neither «Сохраняется…» nor the unsaved pill.
  await expect
    .poll(async () => (await api.storedNodes(project.id, project.pageId)).length, {
      timeout: 20_000,
    })
    .toBe(1);
  await expect(canvas.status("Сохраняется…")).toBeHidden();
  await expect(canvas.status(UNSAVED)).toBeHidden();

  await page.close({ runBeforeUnload: true });
  await expect.poll(() => page.isClosed()).toBe(true);
  expect(dialogs).toEqual([]);
});
