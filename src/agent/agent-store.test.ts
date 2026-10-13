import { describe, expect, it } from "vitest";
import { outgoing, pendingProposal, upstreamMessage } from "./agent-store";
import type { Proposal } from "./edits";

const proposal: Proposal = { edits: [{ op: "delete", id: "a" }], ids: {}, skipped: 0 };

describe("outgoing", () => {
  it("skips empty answers, joins same-role neighbours and starts with the user", () => {
    expect(
      outgoing([
        { id: "0", role: "assistant", text: "привет" },
        { id: "1", role: "user", text: "Что тут?" },
        { id: "2", role: "assistant", text: "", error: "Остановлено." },
        { id: "3", role: "user", text: "Ещё раз" },
        { id: "4", role: "assistant", text: "Ответ" },
        { id: "5", role: "user", text: "Спасибо" },
      ]),
    ).toEqual([
      { role: "user", text: "Что тут?\n\nЕщё раз" },
      { role: "assistant", text: "Ответ" },
      { role: "user", text: "Спасибо" },
    ]);
  });
});

describe("proposals", () => {
  it("tells the model what became of its edits", () => {
    expect(
      outgoing([
        { id: "1", role: "user", text: "Удали" },
        { id: "2", role: "assistant", text: "Удаляю.", proposal, decision: "applied" },
        { id: "3", role: "user", text: "И ещё" },
        { id: "4", role: "assistant", text: "Удаляю.", proposal, decision: "rejected" },
        { id: "5", role: "user", text: "Ладно" },
      ]).map((message) => message.text),
    ).toEqual([
      "Удали",
      "Удаляю.\n\n(Пользователь применил эти правки.)",
      "И ещё",
      "Удаляю.\n\n(Пользователь отклонил эти правки.)",
      "Ладно",
    ]);
  });

  it("finds the proposal still waiting", () => {
    expect(pendingProposal(undefined)).toBeNull();
    expect(
      pendingProposal([
        { id: "1", role: "assistant", text: "", proposal, decision: "applied" },
        { id: "2", role: "assistant", text: "", proposal, decision: "pending" },
      ]),
    ).toEqual({ id: "2", proposal });
  });
});

describe("upstreamMessage", () => {
  it("explains the common refusals", () => {
    expect(upstreamMessage(400, "Your credit balance is too low")).toMatch(/средства/);
    expect(upstreamMessage(401, "invalid x-api-key")).toMatch(/ключ/);
    expect(upstreamMessage(429, "rate")).toMatch(/минуту/);
    expect(upstreamMessage(500, "boom")).toBe("Модель вернула ошибку: boom");
  });
});
