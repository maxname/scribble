import { describe, expect, it } from "vitest";
import { parseWork, stepStates } from "./work";

const PLAN = "<plan>\n- Прочитаю DEV\n- Проложу линии\n- Добавлю подписи\n</plan>\n";

describe("parseWork", () => {
  it("takes the plan, the edits blocks and the question out of the words", () => {
    const work = parseWork(
      `Делаю.\n${PLAN}<edits step="2">[{"op":"delete","id":"aaaaaaaa"},{"op":"wat"}]</edits>\n` +
        '<ask step="3">Как подписать?\n>> HTTPS\n>> HTTP\n</ask>',
    );
    expect(work.text).toBe("Делаю.");
    expect(work.plan).toEqual(["Прочитаю DEV", "Проложу линии", "Добавлю подписи"]);
    expect(work.blocks).toEqual([
      { step: 2, edits: [{ op: "delete", id: "aaaaaaaa" }], skipped: 1 },
    ]);
    expect(work.ask).toEqual({ step: 3, question: "Как подписать?", options: ["HTTPS", "HTTP"] });
    expect(work.open).toBe(false);
  });

  it("knows a block still streaming and hides a tag being typed", () => {
    const work = parseWork(`${PLAN}<edits step="2">[{"op":"del`);
    expect(work.blocks).toEqual([{ step: 2, edits: null, skipped: 0 }]);
    expect(work.open).toBe(true);
    expect(parseWork("Готово.\n<ed").text).toBe("Готово.");
  });

  it("keeps the conversation's name out of the words, streaming or closed", () => {
    expect(parseWork("<title>Оплата</title>\nСделал.").text).toBe("Сделал.");
    const streaming = parseWork("<title>Опл");
    expect(streaming.text).toBe("");
    expect(streaming.open).toBe(false);
  });
});

describe("stepStates", () => {
  it("follows the work as it streams", () => {
    expect(stepStates(parseWork(PLAN), true)).toEqual(["now", "next", "next"]);
    expect(stepStates(parseWork(`${PLAN}<edits step="2">[`), true)).toEqual([
      "done",
      "now",
      "next",
    ]);
    expect(stepStates(parseWork(`${PLAN}<edits step="2">[]</edits>`), true)).toEqual([
      "done",
      "done",
      "now",
    ]);
    expect(stepStates(parseWork(PLAN), false)).toEqual(["done", "done", "done"]);
  });

  it("stops at the question", () => {
    const work = parseWork(`${PLAN}<ask step="2">Так?\n>> Да\n</ask>`);
    expect(stepStates(work, false)).toEqual(["done", "ask", "next"]);
  });
});
