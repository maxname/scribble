import { describe, expect, it } from "vitest";
import { parseAnswer, parseInline } from "./answer";

describe("parseInline", () => {
  it("finds bold, code and element references", () => {
    expect(parseInline("Линия @[a1] → **PROD** по `HTTPS`.")).toEqual([
      { kind: "text", text: "Линия " },
      { kind: "ref", id: "a1" },
      { kind: "text", text: " → " },
      { kind: "bold", text: "PROD" },
      { kind: "text", text: " по " },
      { kind: "code", text: "HTTPS" },
      { kind: "text", text: "." },
    ]);
  });

  it("leaves half-written markup as text", () => {
    expect(parseInline("**жир @[ab")).toEqual([{ kind: "text", text: "**жир @[ab" }]);
  });
});

describe("parseAnswer", () => {
  it("splits paragraphs and lists and collects the next steps", () => {
    const answer = parseAnswer(
      [
        "Нашёл три места:",
        "",
        "1. Нет подписей",
        "   у линий.",
        "2) Линия @[k] идёт далеко",
        "- пункт",
        "Итог.",
        "",
        ">> Подписать линии",
        ">> Связать PROD",
        ">> Подписать линии",
      ].join("\n"),
    );
    expect(answer.suggestions).toEqual(["Подписать линии", "Связать PROD"]);
    expect(answer.blocks).toEqual([
      { kind: "p", inlines: [{ kind: "text", text: "Нашёл три места:" }] },
      {
        kind: "ol",
        items: [
          [{ kind: "text", text: "Нет подписей у линий." }],
          [
            { kind: "text", text: "Линия " },
            { kind: "ref", id: "k" },
            { kind: "text", text: " идёт далеко" },
          ],
        ],
      },
      { kind: "ul", items: [[{ kind: "text", text: "пункт" }]] },
      { kind: "p", inlines: [{ kind: "text", text: "Итог." }] },
    ]);
  });

  it("keeps at most three steps", () => {
    expect(parseAnswer(">> a\n>> b\n>> c\n>> d").suggestions).toEqual(["a", "b", "c"]);
  });
});

describe("parseAnswer lists", () => {
  it("keeps one list across blank lines between items and its first number", () => {
    const { blocks } = parseAnswer("1. a\n\n2. b\n\nконец\n\n3. c");
    expect(blocks).toEqual([
      { kind: "ol", items: [[{ kind: "text", text: "a" }], [{ kind: "text", text: "b" }]] },
      { kind: "p", inlines: [{ kind: "text", text: "конец" }] },
      { kind: "ol", items: [[{ kind: "text", text: "c" }]], start: 3 },
    ]);
  });
});
