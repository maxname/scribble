// The agent draws a sequence on a new frame (spec 1.8): a participant named
// like a block on the page links to it, one it finds no block for is local,
// and the answer offers «Добавить на схему» for it; the new frame carries
// «Новый фрейм · агент» while the answer's edits are outlined — until the
// next click on the canvas, never stored.

import { randomUUID } from "node:crypto";
import { AgentWindow, agentAnswer } from "./support/agent.ts";
import type { StoredNode } from "./support/api.ts";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

const STORED = { timeout: 20_000 };

interface Participant {
  id: string;
  name: string;
  ref?: string;
}
const participantsOf = (nodes: StoredNode[]) =>
  ((nodes.find((node) => node.type === "sequence")?.sequence as { participants?: Participant[] })
    ?.participants ?? []) as Participant[];

test("a sequence's local participant gets a block from the answer; the frame's label goes at a click", async ({
  page,
  api,
  createProject,
  mockAgent,
}) => {
  const sheet = randomUUID();
  const orderApi = randomUUID();
  const project = await createProject({
    pages: [
      {
        name: "Схема",
        nodes: [
          { id: sheet, type: "frame", x: 0, y: 0, width: 640, height: 400, text: "Схема" },
          {
            id: orderApi,
            type: "rect",
            x: 64,
            y: 96,
            width: 160,
            height: 64,
            parent: sheet,
            text: "Order API",
          },
        ],
      },
    ],
  });
  const agent = await mockAgent();
  const canvas = await openPage(page, project.id, project.pageId);
  const chat = new AgentWindow(page);
  await chat.open();
  agent.reply(
    agentAnswer({
      title: "Последовательность оплаты",
      plan: ["Нарисую последовательность оплаты"],
      blocks: [
        [
          {
            op: "add",
            key: "q",
            type: "sequence",
            text: "Оплата заказа",
            x: 0,
            y: 0,
            width: 16,
            height: 16,
            mermaid:
              "sequenceDiagram\n  participant OA as Order API\n  participant AF as Antifraud\n  OA->>AF: check(order)\n  AF-->>OA: score",
          },
        ],
      ],
      words: "Создал фрейм «Оплата заказа» с последовательностью оплаты.",
    }),
  );
  await chat.ask("Нарисуй последовательность оплаты");
  await expect(chat.text("Готово · 1 правка")).toBeVisible();
  // The window is named as the agent named the conversation (its <title>
  // is not among the answer's words).
  await expect(chat.text("Последовательность оплаты")).toBeVisible();
  await expect(chat.text(/<title>/)).toHaveCount(0);

  // «Order API» is a block of the page: linked. «Antifraud» is local.
  await expect
    .poll(async () => participantsOf(await api.storedNodes(project.id, project.pageId)), STORED)
    .toEqual([
      expect.objectContaining({ name: "Order API", ref: orderApi }),
      expect.not.objectContaining({ ref: expect.anything() }),
    ]);
  // The new frame is labelled while the answer's edits are outlined; its
  // name is its own (nothing marks it in the page).
  const label = page.getByRole("status").filter({ hasText: "Новый фрейм · агент" });
  await expect(label).toHaveText("Оплата заказа · Новый фрейм · агент");
  const frame = (await api.storedNodes(project.id, project.pageId)).find(
    (node) => node.type === "frame" && node.id !== sheet,
  );
  expect(frame).toMatchObject({ text: "Оплата заказа" });
  expect(frame).not.toHaveProperty("agentCreated");

  // The answer offers a block for the local participant.
  await expect(
    chat.text(
      "Не нашёл Antifraud на схеме — сделал локального участника Antifraud. Добавить блок на схему?",
    ),
  ).toBeVisible();
  await chat.button("Добавить на схему").click();
  // A block «Antifraud» beside the diagram, and the participant stands for it.
  await expect
    .poll(async () => {
      const nodes = await api.storedNodes(project.id, project.pageId);
      const block = nodes.find((node) => node.type !== "sequence" && node.text === "Antifraud");
      const participant = participantsOf(nodes).find((item) => item.name === "Antifraud");
      return { block: !!block, linked: !!block && participant?.ref === block.id };
    }, STORED)
    .toEqual({ block: true, linked: true });
  await expect(chat.button("Добавить на схему")).toHaveCount(0);

  // A click on the canvas: the outlines go, and the label with them.
  await canvas.click({ x: 0.1, y: 0.1 });
  await expect(label).toHaveCount(0);
  // «Показать на холсте» outlines the answer's edits again, label included.
  await chat.button("Показать на холсте").click();
  await expect(label).toHaveCount(1);
});
