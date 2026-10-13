import { describe, expect, it } from "vitest";
import { outgoing, upstreamMessage } from "./agent-store";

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

describe("upstreamMessage", () => {
  it("explains the common refusals", () => {
    expect(upstreamMessage(400, "Your credit balance is too low")).toMatch(/средства/);
    expect(upstreamMessage(401, "invalid x-api-key")).toMatch(/ключ/);
    expect(upstreamMessage(429, "rate")).toMatch(/минуту/);
    expect(upstreamMessage(500, "boom")).toBe("Модель вернула ошибку: boom");
  });
});
