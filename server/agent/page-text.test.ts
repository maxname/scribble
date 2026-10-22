import { describe, expect, it } from "vitest";
import { resultFrameId } from "../../src/agent/result-frame.ts";
import {
  blockElsewhere,
  dataModelText,
  describePage,
  MAX_MODEL_LINES,
  shortIds,
} from "./page-text.ts";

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

describe("texts", () => {
  it("lists a text as words alone in its frame, with its size and weight", () => {
    const text = describePage("Схема", [
      { id: "f", type: "frame", x: 0, y: 0, width: 400, height: 300, text: "DEV" },
      {
        id: "t",
        type: "text",
        parent: "f",
        x: 16,
        y: 16,
        width: 120,
        height: 25,
        text: "Заголовок",
        fontSize: 20,
        bold: true,
        fillStyle: "none",
        strokeStyle: "none",
      },
    ]);
    const line = text.split("\n").find((row) => row.includes("Заголовок")) ?? "";
    expect(line).toContain("t · текст (надпись без рамки, к нему не ведут линии)");
    expect(line).toContain("20 px");
    expect(line).toContain("жирный");
    expect(line).not.toContain("без границы");
    // Nested under its frame.
    expect(text.indexOf("DEV")).toBeLessThan(text.indexOf("Заголовок"));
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

  it("cuts a diagram's id and its result frame's alike: they differ from the start", () => {
    const diagram = "7f3c2a10-5b6d-4e8f-9a01-23456789abcd";
    const frame = resultFrameId(diagram);
    const short = shortIds([diagram, frame]);
    expect(short.get(diagram)).toBe("7f3c2a10");
    expect(short.get(frame)).toBe(frame.slice(0, 8));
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

  it("names the blocks of other pages participants stand for", () => {
    const sequence = {
      participants: [
        { id: "a", name: "API", ref: "api", refPage: "p2" },
        { id: "b", name: "Кэш", ref: "gone", refPage: "p2" },
        { id: "c", name: "Местный", ref: "here" },
      ],
      items: [],
    };
    const nodes = [{ id: "q", type: "sequence", x: 0, y: 0, width: 400, height: 300, sequence }];
    const text = describePage(
      "P",
      nodes,
      [],
      blockElsewhere([
        {
          id: "p2",
          name: "Сервисы",
          blocks: [{ id: "api", name: "Order API", form: "rect", frame: null }],
        },
      ]),
    );
    expect(text).toContain("участник «API» → блок «Order API» на странице «Сервисы»");
    expect(text).toContain("участник «Кэш» → блок другой страницы (связь потеряна)");
    expect(text).not.toContain("Местный» →");
    // Without the index nothing is said.
    expect(describePage("P", nodes)).not.toContain("→ блок");
  });
});

describe("data models", () => {
  const model = {
    tables: [
      {
        id: "users",
        table: { name: "users", columns: [{ id: "id", name: "id", type: "bigint", pk: true }] },
      },
      {
        id: "profiles",
        table: {
          name: "profiles",
          columns: [
            { id: "ref", name: "user_id", type: "bigint", fk: { table: "users", column: "id" } },
          ],
        },
      },
      {
        id: "tags",
        table: { name: "tags", columns: [{ id: "tid", name: "id", type: "int", pk: true }] },
      },
    ],
    relations: [
      {
        id: "r1",
        from: { table: "profiles", column: "ref" },
        to: { table: "users", column: "id" },
        cardinality: "1:1",
      },
      // No key says these two: they come as «-- Связь:» lines.
      {
        id: "r2",
        from: { table: "users" },
        to: { table: "tags" },
        cardinality: "n:n",
        label: "метки",
      },
      {
        id: "r3",
        from: { table: "tags", column: "tid" },
        to: { table: "profiles" },
        cardinality: "n:1",
      },
    ],
  };

  it("shows the SQL its card shows, the relations keys cannot say as comments", () => {
    const text = describePage("P", [
      { id: "f", type: "frame", x: 0, y: 0, width: 800, height: 600, text: "Схема" },
      {
        id: "er",
        type: "datamodel",
        parent: "f",
        x: 32,
        y: 48,
        width: 600,
        height: 300,
        er: model,
      },
    ]);
    expect(text).toContain("  - er · модель данных");
    expect(text).toContain("    | CREATE TABLE users (");
    expect(text).toContain("    |     user_id bigint UNIQUE,");
    expect(text).toContain("    |     FOREIGN KEY (user_id) REFERENCES users (id)");
    expect(text).toContain("    | -- Связь: users n:n tags «метки»");
    expect(text).toContain("    | -- Связь: tags(id) n:1 profiles");
    // Blank lines between tables carry no trailing space.
    expect(text).toContain(");\n    |\n    | CREATE TABLE");
  });

  it("is capped, saying the model is too big to be rewritten whole", () => {
    const tables = Array.from({ length: 60 }, (_, i) => ({
      id: `t${i}`,
      table: {
        name: `t${i}`,
        columns: Array.from({ length: 8 }, (_, c) => ({ id: `c${c}`, name: `c${c}`, type: "int" })),
      },
    }));
    const lines = dataModelText({ tables, relations: [] });
    expect(lines).toHaveLength(MAX_MODEL_LINES + 1);
    expect(lines.at(-1)).toMatch(/^-- …и ещё \d+ строк: модель слишком большая/);
    expect(dataModelText({})).toEqual(["-- Пустая модель: таблиц нет."]);
  });
});

describe("containers", () => {
  const nodes = [
    { id: "f", type: "frame", x: 0, y: 0, width: 1600, height: 900, text: "PROD" },
    // A frame stored inside something stands on the page.
    {
      id: "g",
      type: "frame",
      parent: "dmz",
      x: 2000,
      y: 0,
      width: 400,
      height: 300,
      text: "Лист 2",
    },
    {
      id: "dmz",
      type: "container",
      parent: "f",
      x: 32,
      y: 48,
      width: 640,
      height: 400,
      text: "DMZ",
      container: {
        layout: "rows",
        zone: "dmz",
        encryption: { on: true, protocol: "mTLS" },
        border: "dashed",
        ownColor: true,
        color: "#DE8A84",
      },
    },
    {
      id: "row2",
      type: "container",
      parent: "dmz",
      x: 48,
      y: 248,
      width: 608,
      height: 184,
      text: "Ряд 2",
      container: { weight: 3 },
    },
    {
      id: "row1",
      type: "container",
      parent: "dmz",
      x: 48,
      y: 88,
      width: 608,
      height: 152,
      text: "Ряд 1",
      container: {},
    },
    {
      id: "gw",
      type: "rect",
      parent: "row1",
      x: 64,
      y: 128,
      width: 160,
      height: 64,
      text: "Gateway",
    },
    { id: "api", type: "rect", parent: "f", x: 800, y: 128, width: 160, height: 64, text: "API" },
    {
      id: "map",
      type: "container",
      parent: "f",
      x: 800,
      y: 400,
      width: 400,
      height: 300,
      text: "Ingest",
      container: { layout: "treemap", treemapWeight: "manual" },
    },
    {
      id: "tile",
      type: "container",
      parent: "map",
      x: 816,
      y: 440,
      width: 368,
      height: 244,
      text: "Kafka",
      container: { weight: 6 },
    },
    {
      id: "in",
      type: "line",
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 0,
      startBinding: { nodeId: "api", side: null },
      endBinding: { nodeId: "gw", side: null },
      text: "HTTPS",
    },
    {
      id: "own",
      type: "line",
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 0,
      startBinding: { nodeId: "gw", side: null },
      endBinding: { nodeId: "row2", side: null },
    },
  ];

  it("nests them under their holder with their settings, rows in order and weights", () => {
    const text = describePage("P", nodes);
    expect(text).toContain("\n- f · фрейм «PROD» (0, 0, 1600×900)\n");
    expect(text).toContain("\n- g · фрейм «Лист 2»");
    expect(text).toContain(
      "\n  - dmz · контейнер «DMZ» (32, 48, 640×400) зона DMZ шифрование на границе mTLS цвет красный граница пунктиром ряды сверху вниз: row1, row2\n",
    );
    expect(text).toContain("\n    - row2 · контейнер «Ряд 2» (48, 248, 608×184)\n");
    expect(text).toContain("\n      - gw · прямоугольник «Gateway»");
    expect(text).toContain("тримап по весу");
    expect(text).toContain("\n    - tile · контейнер «Kafka» (816, 440, 368×244) вес 6\n");
  });

  it("says which links cross an encrypted border", () => {
    const text = describePage("P", nodes);
    expect(text).toContain(
      "- in: api «API» → gw «Gateway» подпись «HTTPS» через шифрованную границу dmz «DMZ» (mTLS)",
    );
    // Both ends inside: the link stays within the border.
    expect(text).toContain("- own: gw «Gateway» → row2 «Ряд 2» без подписи\n");
  });
});

describe("bundles", () => {
  it("names a bundle on its block and on each of its links", () => {
    const block = (id: string, x: number) => ({
      id,
      type: "rect",
      x,
      y: 0,
      width: 96,
      height: 48,
      text: id.toUpperCase(),
    });
    const line = (id: string, from: string, to: string, bundle?: string) => ({
      id,
      type: "line",
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 0,
      startBinding: { nodeId: from, side: null },
      endBinding: { nodeId: to, side: null },
      ...(bundle && { bundle }),
    });
    const text = describePage("P", [
      { ...block("hub", 0), bundle: { mode: "metro" } },
      block("a", 300),
      block("b", 600),
      block("c", 900),
      { ...block("solo", 1200), bundle: { mode: "bus" } },
      line("l1", "hub", "a", "hub"),
      line("l2", "b", "hub", "hub"),
      line("l3", "hub", "c"),
      // One link is no bundle.
      line("l4", "solo", "a", "solo"),
    ]);
    expect(text).toContain(
      "- hub · прямоугольник «HUB» (0, 0, 96×48) пучок связей: метро, 2 связи в обе стороны\n",
    );
    expect(text).toContain("- l1: hub «HUB» → a «A» без подписи в пучке hub\n");
    expect(text).toContain("- l2: b «B» → hub «HUB» без подписи в пучке hub\n");
    expect(text).toContain("- l3: hub «HUB» → c «C» без подписи\n");
    expect(text).not.toContain("в пучке solo");
    expect(text).toContain("- solo · прямоугольник «SOLO» (1200, 0, 96×48)\n");
    // A bundle's own words, as drawn on its trunk.
    const named = describePage("P", [
      { ...block("hub", 0), bundle: { mode: "bus", label: "JDBC-шина" } },
      block("a", 300),
      block("b", 600),
      line("l1", "hub", "a", "hub"),
      line("l2", "hub", "b", "hub"),
    ]);
    expect(named).toContain(
      "- hub · прямоугольник «HUB» (0, 0, 96×48) пучок связей «JDBC-шина»: шина, 2 связи из блока\n",
    );
  });
});

describe("a frame as a sheet", () => {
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
