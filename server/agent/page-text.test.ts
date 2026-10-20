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

describe("diagrams laid out from text", () => {
  it("shows a sequence's Mermaid and a mind map's outline", () => {
    const text = describePage("P", [
      {
        id: "f",
        type: "frame",
        // A frame type stored before frames lost theirs is not described.
        frameType: "sequence",
        x: 0,
        y: 0,
        width: 800,
        height: 600,
        text: "Оплата",
      },
      {
        id: "q",
        type: "sequence",
        parent: "f",
        x: 32,
        y: 48,
        width: 500,
        height: 300,
        sequence: {
          participants: [
            { id: "u", name: "Клиент", kind: "actor" },
            { id: "a", name: "Order API", kind: "service" },
          ],
          items: [{ type: "message", id: "m", from: "u", to: "a", text: "pay", kind: "sync" }],
        },
      },
      {
        id: "mm",
        type: "mindmap",
        x: 0,
        y: 700,
        width: 300,
        height: 200,
        mindmap: {
          root: {
            id: "r",
            text: "Цели",
            children: [{ id: "c", text: "Рост", children: [], done: true }],
          },
        },
      },
    ]);
    expect(text).not.toContain("(последовательность)");
    expect(text).toContain("диаграмма последовательности");
    expect(text).toContain("|   participant OA as Order API");
    expect(text).toContain("|   Клиент->>OA: pay");
    expect(text).toContain("| # Цели");
    expect(text).toContain("| - [x] Рост");
  });
});

describe("a frame as a sheet", () => {
  it("describes ER contents and nests objects inside containers", () => {
    const text = describePage("P", [
      { id: "c", type: "container", text: "Backend", x: 0, y: 0, width: 800, height: 600 },
      {
        id: "er",
        type: "datamodel",
        parent: "c",
        x: 32,
        y: 48,
        width: 600,
        height: 300,
        er: {
          tables: [
            {
              id: "users",
              table: {
                name: "users",
                columns: [{ id: "id", name: "id", type: "bigint", pk: true }],
              },
            },
            {
              id: "profiles",
              table: {
                name: "profiles",
                columns: [
                  {
                    id: "ref",
                    name: "user_id",
                    type: "bigint",
                    fk: { table: "users", column: "id" },
                  },
                ],
              },
            },
          ],
          relations: [
            {
              from: { table: "profiles", column: "ref" },
              to: { table: "users", column: "id" },
              cardinality: "1:1",
            },
          ],
        },
      },
    ]);
    expect(text).toContain("  - er · модель данных");
    expect(text).toContain('CREATE TABLE "users" (');
    expect(text).toContain('"user_id" bigint UNIQUE');
    expect(text).toContain('FOREIGN KEY ("user_id") REFERENCES "users" ("id")');
  });
  it("names its format, print margins, stamp and legend in its line", () => {
    const text = describePage("P", [
      {
        id: "f",
        type: "frame",
        x: 0,
        y: 0,
        width: 1587,
        height: 1123,
        text: "Схема",
        format: "a3",
        orientation: "landscape",
        printMargins: 10,
        stamp: { corner: "right", title: "Платежи", version: "1.4", status: "approved" },
        legend: { corner: "left", view: "brief", repeat: true },
      },
      { id: "g", type: "frame", x: 2000, y: 0, width: 1920, height: 1080, format: "slide169" },
    ]);
    expect(text).toContain(
      "- f · фрейм «Схема» (0, 0, 1587×1123) лист A3 альбомный поля 10 мм штамп справа («Платежи», v1.4, согласовано) легенда слева (краткая, на каждом листе)",
    );
    expect(text).toContain("- g · фрейм (2000, 0, 1920×1080) лист слайд 16:9 альбомный");
  });
});
