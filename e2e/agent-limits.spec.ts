// The agent's limits and the shared chat (audit S4, U4): a question over
// the rate limit is answered with when to ask again, and the window's
// subtitle says (on hover) that the project's members see the conversation,
// and which model answers.

import { AgentWindow } from "./support/agent.ts";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

test("over the rate limit the answer says when to ask again; the chat says who sees it and which model answers", async ({
  page,
  createProject,
  mockAgent,
}) => {
  const project = await createProject();
  const agent = await mockAgent();
  await openPage(page, project.id, project.pageId);
  const chat = new AgentWindow(page);
  await chat.open();
  await expect(
    chat.window.getByTitle("Диалог виден всем участникам проекта · Claude Sonnet 5.5", {
      exact: true,
    }),
  ).toBeVisible();

  // As the server refuses a question over AGENT_RATE_PER_MINUTE.
  agent.refuse(
    429,
    {
      code: "agent_rate_limited",
      message: "too many questions to the agent in a minute",
      details: { retryAfter: 30, limit: 10 },
    },
    { "retry-after": "30" },
  );
  await chat.ask("Проверь схему на ошибки");
  await expect(
    chat.text("Слишком много вопросов агенту: не больше 10 в минуту. Спросите снова через 30 с."),
  ).toBeVisible();
  // Done with it: the composer sends again.
  await expect(chat.button("Остановить")).toHaveCount(0);
  await expect(chat.composer).toHaveAttribute(
    "placeholder",
    "Попросите нарисовать или изменить схему…",
  );
});

test("the shared note names the model the administrator picked", async ({
  page,
  createProject,
  mockAgent,
}) => {
  const project = await createProject();
  await mockAgent(page, { enabled: true, provider: "openai", model: "gpt-5" });
  await openPage(page, project.id, project.pageId);
  const chat = new AgentWindow(page);
  await chat.open();
  await expect(
    chat.window.getByTitle("Диалог виден всем участникам проекта · GPT-5", { exact: true }),
  ).toBeVisible();
});
