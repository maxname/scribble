// The agent's edits on the page (audit C2, C3, C4): written as each block
// closes — into the page in the background once the user has left it —,
// counted as written, rolled back without undoing what others did since;
// a viewer's answer writes nothing.

import type { Page } from "@playwright/test";
import { AgentWindow, agentAnswer, editsBlock } from "./support/agent.ts";
import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { CollabSockets } from "./support/collab.ts";
import { expect, test } from "./support/fixtures.ts";

const STORED = { timeout: 20_000 };

const named = (nodes: StoredNode[], text: string) => nodes.find((node) => node.text === text);
const texts = (nodes: StoredNode[]) => nodes.map((node) => node.text ?? "").sort();

// What the page's (first) line connects, by its ends' words.
const lineEnds = (nodes: StoredNode[]) => {
  const line = nodes.find((node) => node.type === "line");
  return [line?.startBinding, line?.endBinding].map(
    (end) =>
      nodes.find((node) => node.id === (end as { nodeId?: string } | undefined)?.nodeId)?.text,
  );
};

// Another page of the project from the sidebar (the app stays loaded).
async function switchPage(page: Page, canvas: CanvasPage, name: string, pageId: string) {
  await page.getByRole("navigation", { name: "Страницы" }).getByRole("link", { name }).click();
  await page.waitForURL(`**/pages/${pageId}`);
  await canvas.waitReady();
}

test("edits that arrive after the user left the page are written there in the background", async ({
  page,
  api,
  createProject,
  mockAgent,
}) => {
  const project = await createProject();
  const second = await api.createPage(project.id, "Вторая");
  const agent = await mockAgent();
  const answer = agent.stream();
  const canvas = await openPage(page, project.id, project.pageId);
  const chat = new AgentWindow(page);
  await chat.open();
  await chat.ask("Нарисуй два блока и свяжи их");
  await answer.opened();

  // The first block is written on the canvas as soon as it closes.
  answer.send(
    agentAnswer({
      plan: ["Добавлю блок «Первый»", "Добавлю блок «Второй» и свяжу их"],
      blocks: [
        [{ op: "add", key: "a", type: "rect", text: "Первый", x: 0, y: 0, width: 160, height: 64 }],
      ],
    }),
  );
  await expect(canvas.layer("Первый")).toBeVisible();

  // The user goes to the other page while the agent goes on.
  await switchPage(page, canvas, "Вторая", second.id);
  await expect(canvas.emptyNote).toBeVisible();

  answer.send(
    `\n${editsBlock(2, [
      { op: "add", key: "b", type: "rect", text: "Второй", x: 256, y: 0, width: 160, height: 64 },
      { op: "connect", from: "a", to: "b" },
    ])}\nДобавил два блока и связь между ними.`,
  );
  answer.done();

  // Both blocks are on the first page, as the server stored it.
  await expect
    .poll(async () => {
      const nodes = await api.storedNodes(project.id, project.pageId);
      return { texts: texts(nodes), lines: nodes.filter((node) => node.type === "line").length };
    }, STORED)
    .toEqual({ texts: ["", "Второй", "Первый"], lines: 1 });
  // The page on the canvas got nothing.
  await expect(canvas.emptyNote).toBeVisible();
  expect(await api.storedNodes(project.id, second.id)).toEqual([]);

  // Back on the first page: both are there, and the answer counts all its edits.
  await switchPage(page, canvas, "Страница 1", project.pageId);
  await expect(canvas.layer("Первый")).toBeVisible();
  await expect(canvas.layer("Второй")).toBeVisible();
  await expect(chat.text("Готово · 3 правки")).toBeVisible();
  await expect(chat.text("Добавил два блока и связь между ними.")).toBeVisible();

  // And all of it can be rolled back from there.
  await chat.button("Откатить всё").click();
  await expect(chat.text("Откачено")).toBeVisible();
  await expect.poll(() => api.storedNodes(project.id, project.pageId), STORED).toEqual([]);
});

test("coming back while the agent still works, the rest of its edits land on the canvas", async ({
  page,
  api,
  createProject,
  mockAgent,
}) => {
  const project = await createProject();
  const second = await api.createPage(project.id, "Вторая");
  const agent = await mockAgent();
  const answer = agent.stream();
  const canvas = await openPage(page, project.id, project.pageId);
  const chat = new AgentWindow(page);
  await chat.open();
  await chat.ask("Нарисуй два блока и свяжи их");
  await answer.opened();

  answer.send(
    agentAnswer({
      plan: ["Добавлю «Первый»", "Добавлю «Второй»", "Свяжу их"],
      blocks: [
        [{ op: "add", key: "a", type: "rect", text: "Первый", x: 0, y: 0, width: 160, height: 64 }],
      ],
    }),
  );
  await expect(canvas.layer("Первый")).toBeVisible();

  // Away: the second block goes into the page in the background.
  await switchPage(page, canvas, "Вторая", second.id);
  answer.send(
    `\n${editsBlock(2, [
      { op: "add", key: "b", type: "rect", text: "Второй", x: 256, y: 0, width: 160, height: 64 },
    ])}\n`,
  );
  await expect
    .poll(async () => texts(await api.storedNodes(project.id, project.pageId)), STORED)
    .toEqual(["Второй", "Первый"]);

  // Back while it still works: the canvas has both, and takes the rest.
  await switchPage(page, canvas, "Страница 1", project.pageId);
  await expect(canvas.layer("Второй")).toBeVisible();
  answer.send(`${editsBlock(3, [{ op: "connect", from: "a", to: "b" }])}\nСвязал блоки.`);
  answer.done();

  await expect(canvas.layers.locator('li[data-kind="lines"]').first()).toBeVisible();
  await expect(chat.text("Готово · 3 правки")).toBeVisible();
  await expect
    .poll(async () => {
      const nodes = await api.storedNodes(project.id, project.pageId);
      return { texts: texts(nodes), ends: lineEnds(nodes) };
    }, STORED)
    .toEqual({ texts: ["", "Второй", "Первый"], ends: ["Первый", "Второй"] });

  // Everything it did, wherever it was written, rolls back together.
  await chat.button("Откатить всё").click();
  await expect(chat.text("Откачено")).toBeVisible();
  await expect(canvas.emptyNote).toBeVisible();
  await expect.poll(() => api.storedNodes(project.id, project.pageId), STORED).toEqual([]);
});

test("back on the page before the server passes on what went into the background, the next edits still build on it (audit R2-C3)", async ({
  page,
  api,
  createProject,
  mockAgent,
}) => {
  const project = await createProject();
  const second = await api.createPage(project.id, "Вторая");
  const sockets = await CollabSockets.install(page);
  const agent = await mockAgent();
  const answer = agent.stream();
  const canvas = await openPage(page, project.id, project.pageId);
  const chat = new AgentWindow(page);
  await chat.open();
  await chat.ask("Нарисуй два блока и свяжи их");
  await answer.opened();

  answer.send(
    agentAnswer({
      plan: ["Добавлю «Первый»", "Добавлю «Второй»", "Переименую его и свяжу блоки"],
      blocks: [
        [{ op: "add", key: "a", type: "rect", text: "Первый", x: 0, y: 0, width: 160, height: 64 }],
      ],
    }),
  );
  await expect(canvas.layer("Первый")).toBeVisible();

  // Away: the second block goes into the page opened in the background,
  // and stays there unsaved for now.
  const document = `page:${project.pageId}`;
  await switchPage(page, canvas, "Вторая", second.id);
  await expect(canvas.emptyNote).toBeVisible();
  const opening = sockets.next(document, { holdUpdates: true });
  answer.send(
    `\n${editsBlock(2, [
      { op: "add", key: "b", type: "rect", text: "Второй", x: 256, y: 0, width: 160, height: 64 },
    ])}\n`,
  );
  const background = await opening;
  await expect.poll(() => background.heldUpdates).toBeGreaterThan(0);

  // Back: the canvas opens without it (the server does not have it yet), and
  // from here what the server passes on to the canvas comes late.
  const returning = sockets.next(document);
  await switchPage(page, canvas, "Страница 1", project.pageId);
  const own = await returning;
  await expect(canvas.layer("Первый")).toBeVisible();
  await expect(canvas.layer("Второй")).toHaveCount(0);
  own.holdIncoming();

  // The next block builds on «Второй»; the background is saved meanwhile.
  answer.send(
    `${editsBlock(3, [
      { op: "set", id: "b", text: "Второй блок" },
      { op: "connect", from: "a", to: "b" },
    ])}\nПереименовал и связал.`,
  );
  answer.done();
  background.releaseUpdates();

  // The canvas has «Второй» and builds on it before the server passes it on.
  await expect(canvas.layer("Второй блок")).toBeVisible();
  await expect(canvas.layers.locator('li[data-kind="lines"]').first()).toBeVisible();
  own.releaseIncoming();
  await expect(chat.text("Готово · 4 правки")).toBeVisible();
  await expect(chat.text(/Пропущено правок/)).toHaveCount(0);

  // Each edit applied once, in the answer's order.
  await expect
    .poll(async () => {
      const nodes = await api.storedNodes(project.id, project.pageId);
      return { texts: texts(nodes), ends: lineEnds(nodes) };
    }, STORED)
    .toEqual({ texts: ["", "Второй блок", "Первый"], ends: ["Первый", "Второй блок"] });
  await expect(canvas.layer("Второй блок")).toHaveCount(1);
});

test("what the background could not save is not counted as applied, and can be applied again (audit R2-C3)", async ({
  page,
  api,
  createProject,
  mockAgent,
}) => {
  const project = await createProject();
  const second = await api.createPage(project.id, "Вторая");
  const sockets = await CollabSockets.install(page);
  const agent = await mockAgent();
  const answer = agent.stream();
  const canvas = await openPage(page, project.id, project.pageId);
  const chat = new AgentWindow(page);
  await chat.open();
  await chat.ask("Нарисуй два блока и свяжи их");
  await answer.opened();
  answer.send(
    agentAnswer({
      plan: ["Добавлю «Первый»", "Добавлю «Второй»", "Переименую его и свяжу блоки"],
      blocks: [
        [{ op: "add", key: "a", type: "rect", text: "Первый", x: 0, y: 0, width: 160, height: 64 }],
      ],
    }),
  );
  await expect(canvas.layer("Первый")).toBeVisible();

  // Away: the second block goes into the background and waits there unsaved.
  const document = `page:${project.pageId}`;
  await switchPage(page, canvas, "Вторая", second.id);
  await expect(canvas.emptyNote).toBeVisible();
  const opening = sockets.next(document, { holdUpdates: true });
  answer.send(
    `\n${editsBlock(2, [
      { op: "add", key: "b", type: "rect", text: "Второй", x: 256, y: 0, width: 160, height: 64 },
    ])}\n`,
  );
  const background = await opening;
  await expect.poll(() => background.heldUpdates).toBeGreaterThan(0);

  // Back; the next block builds on «Второй», and the server refuses it.
  await switchPage(page, canvas, "Страница 1", project.pageId);
  await expect(canvas.layer("Первый")).toBeVisible();
  answer.send(
    `${editsBlock(3, [
      { op: "set", id: "b", text: "Второй блок" },
      { op: "connect", from: "a", to: "b" },
    ])}\nПереименовал и связал.`,
  );
  answer.done();
  await background.refuse(4507, "document too large");

  // Only the first block is on the page, and the card says so.
  await expect(
    chat.text("Правки не применены: страница не сохранилась: страница достигла предела в 32 МБ."),
  ).toBeVisible();
  await expect(chat.text("Готово · 1 из 4 правки")).toBeVisible();
  await expect(chat.text(/Пропущено правок/)).toHaveCount(0);
  await expect(canvas.layer("Второй")).toHaveCount(0);
  await expect(canvas.layer("Второй блок")).toHaveCount(0);

  // Rolled back and applied again, the whole answer is there, in order.
  await chat.button("Откатить всё").click();
  await chat.button("Применить снова").click();
  await expect(canvas.layer("Второй блок")).toBeVisible();
  await expect(chat.text("Готово · 4 правки")).toBeVisible();
  await expect
    .poll(async () => {
      const nodes = await api.storedNodes(project.id, project.pageId);
      return { texts: texts(nodes), ends: lineEnds(nodes) };
    }, STORED)
    .toEqual({ texts: ["", "Второй блок", "Первый"], ends: ["Первый", "Второй блок"] });
});

test("rolling back leaves a new block something was attached to since, until it is not", async ({
  page,
  api,
  createProject,
  mockAgent,
}) => {
  const project = await createProject();
  const agent = await mockAgent();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();

  const corner = { x: 0.1, y: 0.15 };
  const opposite = { x: 0.2, y: 0.25 };
  await canvas.drawRect(corner, opposite);
  await canvas.writeLabel("API");
  let block: StoredNode | undefined;
  await expect
    .poll(
      async () => (block = named(await api.storedNodes(project.id, project.pageId), "API")),
      STORED,
    )
    .toBeTruthy();
  if (!block) throw new Error("unreachable");
  const { x = 0, y = 0, width = 0, height = 0 } = block;

  // The agent puts «Redis» to the right of it.
  const GAP = 96;
  const chat = new AgentWindow(page);
  await chat.open();
  agent.reply(
    agentAnswer({
      plan: ["Добавлю Redis рядом с API"],
      blocks: [
        [
          {
            op: "add",
            key: "r",
            type: "rect",
            text: "Redis",
            x: x + width + GAP,
            y,
            width,
            height,
          },
        ],
      ],
      words: "Добавил Redis.",
    }),
  );
  await chat.ask("Добавь кэш рядом с API");
  await expect(chat.text("Готово · 1 правка")).toBeVisible();
  await expect(canvas.layer("Redis")).toBeVisible();

  // The user connects API to it.
  const host = await canvas.host.boundingBox();
  if (!host) throw new Error("The canvas is not on screen");
  const centre = { x: (corner.x + opposite.x) / 2, y: (corner.y + opposite.y) / 2 };
  await canvas.drawLine(centre, { x: centre.x + (width + GAP) / host.width, y: centre.y });
  await expect(canvas.layers.locator('li[data-kind="lines"]').first()).toBeVisible();
  await expect
    .poll(async () => lineEnds(await api.storedNodes(project.id, project.pageId)), STORED)
    .toEqual(["API", "Redis"]);

  // «Откатить всё» leaves Redis (the line would hang in the air) and says so.
  await chat.button("Откатить всё").click();
  await expect(
    chat.text("Откатил 0 из 1 · «Redis» оставил: к нему привязали другие элементы"),
  ).toBeVisible();
  await expect(canvas.layer("Redis")).toBeVisible();

  // Once the line is gone, «Откатить всё» takes Redis away.
  await canvas.unfoldLines();
  await canvas.layers.locator('li[data-kind="line"]').getByRole("button").first().click();
  await page.keyboard.press("Delete");
  await expect(canvas.layers.locator('li[data-kind="line"]')).toHaveCount(0);
  await chat.button("Откатить всё").click();
  await expect(chat.text("Откачено")).toBeVisible();
  await expect(canvas.layer("Redis")).toHaveCount(0);
  await expect
    .poll(async () => texts(await api.storedNodes(project.id, project.pageId)), STORED)
    .toEqual(["API"]);
});

test("rolling back leaves a new block a reference copy shows, and names the copy (audit R2-C2)", async ({
  page,
  api,
  createProject,
  mockAgent,
}) => {
  const project = await createProject();
  const agent = await mockAgent();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();

  const box = { x: 128, y: 128, width: 160, height: 64 };
  const chat = new AgentWindow(page);
  await chat.open();
  agent.reply(
    agentAnswer({
      plan: ["Добавлю Redis"],
      blocks: [[{ op: "add", key: "r", type: "rect", text: "Redis", ...box }]],
      words: "Добавил Redis.",
    }),
  );
  await chat.ask("Добавь кэш");
  await expect(chat.text("Готово · 1 правка")).toBeVisible();
  await expect(canvas.layer("Redis")).toBeVisible();

  // The user duplicates it as a reference (right-click → «Дублировать как ссылку»).
  const centre = await canvas.world({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await page.mouse.click(centre.x, centre.y, { button: "right" });
  await page.getByRole("menuitem", { name: "Дублировать как ссылку" }).click();
  await expect(canvas.layer("Redis")).toHaveCount(2);
  await expect
    .poll(
      async () =>
        (await api.storedNodes(project.id, project.pageId)).filter((node) => node.ref).length,
      STORED,
    )
    .toBe(1);

  // «Откатить всё» leaves Redis (the copy shows it) and says what uses it.
  await chat.button("Откатить всё").click();
  await expect(
    chat.text("Откатил 0 из 1 · «Redis» оставил: его использует ссылка «Redis»"),
  ).toBeVisible();
  await expect(canvas.layer("Redis")).toHaveCount(2);
  await expect
    .poll(async () => texts(await api.storedNodes(project.id, project.pageId)), STORED)
    .toEqual(["Redis", "Redis"]);
});

test("rolling an answer back keeps what the user changed since, and ⌘Z brings the answer back", async ({
  page,
  api,
  createProject,
  mockAgent,
}) => {
  const project = await createProject();
  const agent = await mockAgent();
  const canvas = await openPage(page, project.id, project.pageId);
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();

  // «Nginx» on the left, clear of the agent's window (so the canvas does not
  // move to show what the agent works on).
  const corner = { x: 0.1, y: 0.15 };
  const opposite = { x: 0.22, y: 0.27 };
  await canvas.drawRect(corner, opposite);
  await canvas.writeLabel("Nginx");
  let nginx: StoredNode | undefined;
  await expect
    .poll(
      async () => (nginx = named(await api.storedNodes(project.id, project.pageId), "Nginx")),
      STORED,
    )
    .toBeTruthy();
  if (!nginx) throw new Error("unreachable");
  const { id, x = 0, y = 0, width = 0, height = 0 } = nginx;

  // The agent adds «Postgres» under it and renames it.
  const chat = new AgentWindow(page);
  await chat.open();
  agent.reply(
    agentAnswer({
      plan: ["Добавлю базу под Nginx", "Переименую Nginx"],
      blocks: [
        [
          {
            op: "add",
            key: "db",
            type: "rect",
            text: "Postgres",
            x,
            y: y + height + 64,
            width,
            height,
          },
        ],
        [{ op: "set", id: id.slice(0, 8), text: "Nginx proxy" }],
      ],
      words: "Добавил базу и переименовал прокси.",
    }),
  );
  await chat.ask("Добавь базу под прокси и переименуй его");
  await expect(chat.text("Готово · 2 правки")).toBeVisible();
  await expect(canvas.layer("Nginx proxy")).toBeVisible();
  await expect(canvas.layer("Postgres")).toBeVisible();

  // Then the user moves the renamed block…
  const MOVE = { x: 96, y: 64 };
  await canvas.dragBy({ x: (corner.x + opposite.x) / 2, y: (corner.y + opposite.y) / 2 }, MOVE);
  const moved = { x: x + MOVE.x, y: y + MOVE.y };
  await expect
    .poll(async () => {
      const node = (await api.storedNodes(project.id, project.pageId)).find((n) => n.id === id);
      return { x: node?.x, y: node?.y };
    }, STORED)
    .toEqual(moved);

  // …and renames the added one.
  await canvas.layer("Postgres").click();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Postgres main");
  await page.keyboard.press("Escape");
  await expect(canvas.layer("Postgres main")).toBeVisible();

  // «Откатить всё»: the agent's new name goes back (the move stays); the block
  // the user renamed stays, and the card says why.
  await chat.button("Откатить всё").click();
  await expect(
    chat.text("Откатил 1 из 2 · «Postgres main» не тронул: его изменили после ответа"),
  ).toBeVisible();
  await expect(chat.text("Готово · 1 из 2 правки")).toBeVisible();
  await expect(canvas.layer("Nginx")).toBeVisible();
  const state = async () => {
    const nodes = await api.storedNodes(project.id, project.pageId);
    const node = nodes.find((n) => n.id === id);
    return { nginx: { text: node?.text, x: node?.x, y: node?.y }, texts: texts(nodes) };
  };
  await expect
    .poll(state, STORED)
    .toEqual({ nginx: { text: "Nginx", ...moved }, texts: ["Nginx", "Postgres main"] });

  // The rollback is one undo step: ⌘Z puts the agent's name back, nothing else.
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(canvas.layer("Nginx proxy")).toBeVisible();
  await expect
    .poll(state, STORED)
    .toEqual({ nginx: { text: "Nginx proxy", ...moved }, texts: ["Nginx proxy", "Postgres main"] });
});

test("a block added and renamed in one edits block is stored renamed; edits on missing elements are counted apart", async ({
  page,
  api,
  createProject,
  mockAgent,
}) => {
  const project = await createProject();
  const agent = await mockAgent();
  const canvas = await openPage(page, project.id, project.pageId);
  const chat = new AgentWindow(page);
  await chat.open();
  agent.reply(
    agentAnswer({
      plan: ["Добавлю блок и подпишу его"],
      blocks: [
        [
          {
            op: "add",
            key: "k",
            type: "rect",
            text: "Черновик",
            x: 0,
            y: 0,
            width: 160,
            height: 64,
          },
          // Sees the block the edit before added.
          { op: "set", id: "k", text: "Кэш" },
          // Nothing on the page has this id.
          { op: "set", id: "0badc0de", text: "Нет такого" },
        ],
      ],
      words: "Добавил кэш.",
    }),
  );
  await chat.ask("Добавь кэш");

  // Two edits written, one skipped.
  await expect(chat.text("Готово · 2 правки")).toBeVisible();
  await expect(chat.text("Пропущено правок: 1")).toBeVisible();
  await expect(canvas.layer("Кэш")).toBeVisible();
  await expect(canvas.layer("Черновик")).toHaveCount(0);
  await expect
    .poll(async () => texts(await api.storedNodes(project.id, project.pageId)), STORED)
    .toEqual(["Кэш"]);
});

// A block whose every edit is invalid (here an `add` without its box) still
// gets its card: nothing applied, the skipped edit counted.
test("a block whose only edit is invalid is counted as skipped", async ({
  page,
  createProject,
  mockAgent,
}) => {
  const project = await createProject();
  const agent = await mockAgent();
  const canvas = await openPage(page, project.id, project.pageId);
  const chat = new AgentWindow(page);
  await chat.open();
  agent.reply(
    agentAnswer({
      plan: ["Добавлю кэш"],
      blocks: [[{ op: "add", key: "k", type: "rect", text: "Кэш" }]],
      words: "Добавил кэш.",
    }),
  );
  await chat.ask("Добавь кэш");
  await expect(chat.text("Добавил кэш.")).toBeVisible();
  await expect(chat.text("Пропущено правок: 1")).toBeVisible();
  await expect(chat.text("Не применялось")).toBeVisible();
  await expect(canvas.emptyNote).toBeVisible();
});

test.describe("a viewer", () => {
  test.use({ user: "viewer" });

  test("asks the agent, and an answer with edits writes nothing", async ({
    page,
    api,
    createProject,
    mockAgent,
  }) => {
    const project = await createProject({ members: { viewer: "viewer" } });
    // Viewers keep `agent:ask`: the server lets the question through to
    // reading it (an empty one is invalid; without an agent: not configured).
    const { status } = await api.raw(
      "POST",
      `/projects/${project.id}/pages/${project.pageId}/agent`,
      {},
    );
    expect([400, 503]).toContain(status);

    const agent = await mockAgent();
    const canvas = await openPage(page, project.id, project.pageId);
    await canvas.expectReadOnly();
    const chat = new AgentWindow(page);
    await chat.open();
    await expect(chat.composer).toHaveAttribute("placeholder", "Спросите о схеме…");

    agent.reply(
      agentAnswer({
        plan: ["Добавлю кэш"],
        blocks: [
          [{ op: "add", key: "c", type: "rect", text: "Кэш", x: 0, y: 0, width: 160, height: 64 }],
        ],
        words: "Добавил кэш.",
      }),
    );
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === "PUT" && response.url().includes("/agent/conversations/"),
    );
    await chat.ask("Добавь кэш");
    await expect.poll(() => agent.questions.length).toBe(1);

    // The answer is shown, its edits are not applied, and nothing offers to.
    await expect(chat.text("Добавил кэш.")).toBeVisible();
    await expect(chat.text("Правки не применены: у вас только просмотр.")).toBeVisible();
    await expect(chat.text("Не применялось")).toBeVisible();
    await expect(chat.button("Откатить всё")).toHaveCount(0);
    await expect(chat.button("Применить снова")).toHaveCount(0);

    // Saved once the answer was done: nothing was written before that.
    expect((await saved).ok()).toBe(true);
    await expect(canvas.emptyNote).toBeVisible();
    expect(await api.storedNodes(project.id, project.pageId)).toEqual([]);
  });
});
