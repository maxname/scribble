import { describe, expect, it } from "vitest";
import { describePage, shortIds } from "./page-text.ts";

describe("describePage", () => {
  it("says when the page is empty", () => {
    expect(describePage("P", [])).toContain("Страница пустая.");
  });

  it("nests frame content and lists lines, groups and the selection", () => {
    const text = describePage(
      "Схема",
      [
        { id: "f", type: "frame", x: 0, y: 0, width: 400, height: 300, text: "DEV" },
        {
          id: "a",
          type: "shape",
          kind: "database",
          parent: "f",
          x: 16.4,
          y: 32,
          width: 160,
          height: 64,
          text: "Postgres",
          fillStyle: "solid",
          fillColor: "#E6EEFB",
          groups: [{ id: "g", name: "Хранилище" }],
        },
        { id: "b", type: "rect", parent: "missing", x: 500, y: 0, width: 96, height: 48, text: "" },
        {
          id: "l",
          type: "line",
          x1: 0,
          y1: 0,
          x2: 9,
          y2: 9,
          startBinding: { nodeId: "a", side: null },
          endArrow: "arrow",
          text: "SQL",
        },
        { id: "m", type: "line", x1: 1, y1: 2, x2: 3, y2: 4, endBinding: { nodeId: "b" } },
      ],
      ["a", "zzz"],
    );
    expect(text).toContain("- f · фрейм «DEV» (0, 0, 400×300)");
    expect(text).toContain("  - a · фигура database «Postgres» (16, 32, 160×64) заливка #E6EEFB");
    expect(text).toContain("\n- b · прямоугольник (500, 0, 96×48)");
    expect(text).toContain("- l: a «Postgres» → точка (9, 9) подпись «SQL» стрелки none/arrow");
    expect(text).toContain("- m: точка (1, 2) → b без подписи");
    expect(text).toContain("- «Хранилище»: a");
    expect(text).toContain("Выделено: a.");
  });
});

describe("shortIds", () => {
  it("keeps 8 characters unless the prefix is shared", () => {
    const ids = ["0717c68d-f536", "0717c68d-aaaa", "21872b79-741e", "n1"];
    expect([...shortIds(ids).values()]).toEqual([
      "0717c68d-f536",
      "0717c68d-aaaa",
      "21872b79",
      "n1",
    ]);
  });
});
