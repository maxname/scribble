// Saved conversations with the agent (audit S3): who asked is what the
// server knows, not what the client claims; a save based on an old revision
// is refused; «История диалогов» shows the server's author; an answer stopped
// by a new conversation is there, saying so (audit R2-C4).

import type { Response } from "@playwright/test";
import { AgentWindow, agentAnswer } from "./support/agent.ts";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

interface Author {
  id: string;
  name: string;
}

interface SavedConversation {
  title: string;
  author: Author;
  revision: number;
  content: {
    id: string;
    role: string;
    text: string;
    author?: Author;
    at?: number;
    decision?: string;
    rollback?: { by: string; at: string };
  }[];
}

test("a saved question is signed by whoever saved it, and a stale save is refused", async ({
  page,
  apiAs,
  createProject,
  mockAgent,
}) => {
  const project = await createProject({ members: { viewer: "viewer" } });
  const owner = apiAs("dev");
  const viewer = apiAs("viewer");
  const [dev, them] = await Promise.all([owner.me(), viewer.me()]);
  const asDev = { id: dev.id, name: dev.name };
  const asViewer = { id: them.id, name: them.name };
  const id = crypto.randomUUID();
  const save = `/projects/${project.id}/pages/${project.pageId}/agent/conversations/${id}`;
  const read = () =>
    owner.call<SavedConversation>("GET", `/projects/${project.id}/agent/conversations/${id}`);

  // The viewer saves a question claiming the owner asked it, long ago.
  const question = {
    id: crypto.randomUUID(),
    role: "user",
    text: "Что делает Nginx?",
    author: asDev,
    at: 1,
  };
  const before = Date.now();
  expect(
    await viewer.call("PUT", save, {
      title: "Вопрос владельца",
      revision: 0,
      messages: [question],
    }),
  ).toEqual({ revision: 1 });
  let saved = await read();
  expect(saved).toMatchObject({ title: "Что делает Nginx?", author: asViewer, revision: 1 });
  expect(saved.content).toEqual([expect.objectContaining({ id: question.id, author: asViewer })]);
  expect(saved.content[0]?.at).toBeGreaterThanOrEqual(before - 60_000);

  // A save based on the revision before is refused.
  const answer = { id: crypto.randomUUID(), role: "assistant", text: "Это прокси перед API." };
  const stale = await owner.raw<{ error: { code: string } }>("PUT", save, {
    title: "",
    revision: 0,
    messages: [question, answer],
  });
  expect(stale.status).toBe(409);
  expect(stale.body.error.code).toBe("conversation_conflict");
  expect((await read()).revision).toBe(1);

  // The owner continues it on the current revision, still claiming to be
  // the viewer: the conversation stays the viewer's, the new question is
  // the owner's, the first one keeps its author.
  const next = {
    id: crypto.randomUUID(),
    role: "user",
    text: "А база где?",
    author: asViewer,
    at: 1,
  };
  expect(
    await owner.call("PUT", save, {
      title: "",
      revision: 1,
      messages: [{ ...question, author: asDev }, answer, next],
    }),
  ).toEqual({ revision: 2 });
  saved = await read();
  expect(saved).toMatchObject({ title: "Что делает Nginx?", author: asViewer, revision: 2 });
  expect(saved.content.map((message) => [message.id, message.author])).toEqual([
    [question.id, asViewer],
    [answer.id, asDev],
    [next.id, asDev],
  ]);

  // «История диалогов» for the owner: the viewer's conversation, by the viewer.
  await mockAgent();
  await openPage(page, project.id, project.pageId);
  const chat = new AgentWindow(page);
  await chat.open();
  await chat.button("История диалогов").click();
  await expect(chat.button("Все · 1")).toBeVisible();
  await expect(chat.button("Мои · 0")).toBeVisible();
  const row = chat.window.getByRole("button", { name: /Что делает Nginx\?/ });
  await expect(row).toContainText(`${them.name} · Страница 1`);

  // Opened: each question under its author's name («Вы» for mine).
  await row.click();
  await expect(chat.text("Что делает Nginx?").first()).toBeVisible();
  await expect(chat.text(new RegExp(`^${them.name} · \\d{2}:\\d{2}$`))).toBeVisible();
  await expect(chat.text(/^Вы · \d{2}:\d{2}$/)).toBeVisible();
});

test("a rollback saved after another member continued the conversation is put on top of theirs", async ({
  page,
  asUser,
  apiAs,
  createProject,
  mockAgent,
}) => {
  const project = await createProject({ members: { editor: "editor" } });
  const owner = apiAs("dev");
  const [dev, editor] = await Promise.all([owner.me(), apiAs("editor").me()]);
  const isSave = (response: Response) =>
    response.request().method() === "PUT" && response.url().includes("/agent/conversations/");

  // I ask; the agent adds a block.
  const mine = await mockAgent();
  await openPage(page, project.id, project.pageId);
  const chat = new AgentWindow(page);
  await chat.open();
  mine.reply(
    agentAnswer({
      plan: ["Добавлю кэш"],
      blocks: [
        [{ op: "add", key: "c", type: "rect", text: "Кэш", x: 0, y: 0, width: 160, height: 64 }],
      ],
      words: "Добавил кэш.",
    }),
  );
  const saved = page.waitForResponse(isSave);
  await chat.ask("Добавь кэш");
  await expect(chat.text("Готово · 1 правка")).toBeVisible();
  expect((await saved).status()).toBe(200);

  // They open it from the history and ask on.
  const other = await asUser("editor");
  const theirs = await mockAgent(other);
  await openPage(other, project.id, project.pageId);
  const theirChat = new AgentWindow(other);
  await theirChat.open();
  await theirChat.button("История диалогов").click();
  await theirChat.window.getByRole("button", { name: /Добавь кэш/ }).click();
  await expect(theirChat.text("Добавил кэш.")).toBeVisible();
  theirs.reply("Кэш стоит перед базой.");
  const theirSave = other.waitForResponse(isSave);
  await theirChat.ask("Где он стоит?");
  await expect(theirChat.text("Кэш стоит перед базой.")).toBeVisible();
  expect((await theirSave).status()).toBe(200);

  // My rollback is saved on the revision I had: refused, then put on top of
  // theirs and saved again; my window shows their turn too.
  const refused = page.waitForResponse((response) => isSave(response) && response.status() === 409);
  const rebased = page.waitForResponse((response) => isSave(response) && response.status() === 200);
  await chat.button("Откатить всё").click();
  await expect(chat.text("Откачено")).toBeVisible();
  await refused;
  await rebased;
  await expect(chat.text("Где он стоит?")).toBeVisible();
  await expect(chat.text("Кэш стоит перед базой.")).toBeVisible();

  const [conversation] = await owner.call<{ id: string }[]>(
    "GET",
    `/projects/${project.id}/agent/conversations`,
  );
  const stored = await owner.call<SavedConversation>(
    "GET",
    `/projects/${project.id}/agent/conversations/${conversation?.id}`,
  );
  expect(stored).toMatchObject({ author: { id: dev.id, name: dev.name }, revision: 3 });
  expect(
    stored.content.map(({ role, author, decision, rollback }) => ({
      role,
      author: author?.name,
      decision,
      by: rollback?.by,
    })),
  ).toEqual([
    // An answer is noted as added by whoever asked (their stream gave it).
    { role: "user", author: dev.name, decision: undefined, by: undefined },
    { role: "assistant", author: dev.name, decision: "rolledback", by: dev.name },
    { role: "user", author: editor.name, decision: undefined, by: undefined },
    { role: "assistant", author: editor.name, decision: undefined, by: undefined },
  ]);
});

test("a new conversation while the agent works stops it, and the stopped answer is in the history with what it did (audit R2-C4)", async ({
  page,
  api,
  createProject,
  mockAgent,
}) => {
  const project = await createProject();
  const agent = await mockAgent();
  const answer = agent.stream();
  const canvas = await openPage(page, project.id, project.pageId);
  const chat = new AgentWindow(page);
  await chat.open();
  await chat.ask("Нарисуй два блока");
  await answer.opened();
  answer.send(
    agentAnswer({
      plan: ["Добавлю «Первый»", "Добавлю «Второй»"],
      blocks: [
        [{ op: "add", key: "a", type: "rect", text: "Первый", x: 0, y: 0, width: 160, height: 64 }],
      ],
    }),
  );
  await expect(canvas.layer("Первый")).toBeVisible();

  // «Новый диалог» while it works: the window starts afresh, the answer is saved stopped.
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" && response.url().includes("/agent/conversations/"),
  );
  await chat.button("Новый диалог").click();
  await expect(chat.text("Чем помочь со схемой?")).toBeVisible();
  expect((await saved).status()).toBe(200);

  // In the history: what it did, and why it stopped.
  await chat.button("История диалогов").click();
  await chat.window.getByRole("button", { name: /^(?!Удалить).*Нарисуй два блока/ }).click();
  await expect(chat.text("Остановлено: начат новый диалог.")).toBeVisible();
  await expect(chat.text("Готово · 1 правка")).toBeVisible();
  await expect
    .poll(
      async () => (await api.storedNodes(project.id, project.pageId)).map((node) => node.text),
      { timeout: 20_000 },
    )
    .toEqual(["Первый"]);
});
