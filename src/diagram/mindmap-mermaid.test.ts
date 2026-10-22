import { describe, expect, it } from "vitest";
import type { MindNode } from "../canvas/mindmap";
import { blankFrontMatter, looksLikeMermaidMindmap, parseMermaidMindmap } from "./mindmap-mermaid";

const counter = () => {
  let n = 0;
  return () => `n${++n}`;
};

// The tree as nested words.
const tree = (node: MindNode): unknown =>
  node.children.length === 0 ? node.text : { [node.text]: node.children.map(tree) };

const read = (text: string) => parseMermaidMindmap(text, counter());

describe("parseMermaidMindmap", () => {
  it("reads the theme and its branches by indentation", () => {
    const { settings, errors } = read(
      [
        "mindmap",
        "  root((Платёжный шлюз))",
        "    Цели",
        "      Быстрее",
        "      Дешевле",
        "    Риски",
        "      Фрод",
      ].join("\n"),
    );
    expect(errors).toEqual([]);
    expect(settings && tree(settings.root)).toEqual({
      "Платёжный шлюз": [{ Цели: ["Быстрее", "Дешевле"] }, { Риски: ["Фрод"] }],
    });
    expect(settings?.root.layout).toBe("mindmap");
    expect(settings?.root.id).toBe("n1");
  });

  it("takes the words out of every shape", () => {
    const { settings, errors } = read(
      [
        "mindmap",
        "root((Круг))",
        "  a(Скруглённый)",
        "  b[Квадрат]",
        "  c{{Шестиугольник}}",
        "  d))Взрыв((",
        "  e)Облако(",
        "  Просто слова (с пояснением)",
        "  f",
      ].join("\n"),
    );
    expect(errors).toEqual([]);
    expect(settings && tree(settings.root)).toEqual({
      Круг: [
        "Скруглённый",
        "Квадрат",
        "Шестиугольник",
        "Взрыв",
        "Облако",
        "Просто слова (с пояснением)",
        "f",
      ],
    });
  });

  it("reads past icons, classes, comments and front matter", () => {
    const { settings, errors } = read(
      [
        "---",
        "title: Карта",
        "---",
        "%% комментарий",
        "mindmap",
        "  root((Тема)):::urgent",
        "    Узел",
        "    ::icon(fa fa-book)",
        "    :::big",
        '    b["`**Жирный** текст<br/>в две строки`"]',
      ].join("\n"),
    );
    expect(errors).toEqual([]);
    expect(settings && tree(settings.root)).toEqual({
      Тема: ["Узел", "Жирный текст в две строки"],
    });
  });

  it("hangs a less indented line under the nearest line indented less", () => {
    const { settings } = read(
      ["mindmap", "Тема", "      Глубоко", "    Ближе", "        Ещё", "  Второй"].join("\n"),
    );
    expect(settings && tree(settings.root)).toEqual({
      Тема: ["Глубоко", { Ближе: ["Ещё"] }, "Второй"],
    });
  });

  it("numbers its errors by line, in Russian", () => {
    expect(read("mindmap\n  root((Тема)\n    Узел").errors).toEqual([
      {
        line: 2,
        message: "Строка 2: не закрыта форма «((»",
        hint: "Закройте её: «root((текст))».",
      },
    ]);
    expect(read("mindmap\n  Тема\n  Вторая тема").errors[0]).toMatchObject({
      line: 3,
      message: "Строка 3: у карты одна тема в центре",
    });
    expect(read("graph TD\n  a").errors[0]).toMatchObject({ line: 1 });
    expect(read("%% только\nmindmap\n").errors[0]?.message).toBe("Строка 3: в карте нет темы");
    expect(read("mindmap\n  []").errors[0]?.message).toBe("Строка 2: у узла нет текста");
  });

  it("still gives the map read so far alongside its errors", () => {
    const { settings, errors } = read("mindmap\n  Тема\n    a(Узел\n    Другой");
    expect(errors).toHaveLength(1);
    expect(settings && tree(settings.root)).toEqual({ Тема: ["Другой"] });
  });
});

describe("looksLikeMermaidMindmap", () => {
  it("knows a mindmap by its first line", () => {
    expect(looksLikeMermaidMindmap("mindmap\n  Тема")).toBe(true);
    expect(looksLikeMermaidMindmap("%% c\n\nmindmap\r\n  Тема")).toBe(true);
    expect(looksLikeMermaidMindmap("---\ntitle: x\n---\nmindmap\n  Тема")).toBe(true);
    expect(looksLikeMermaidMindmap("mindmaps")).toBe(false);
    expect(looksLikeMermaidMindmap("flowchart LR\n mindmap")).toBe(false);
  });

  it("keeps line numbers when it blanks front matter", () => {
    expect(blankFrontMatter("---\na: 1\n---\nmindmap").split("\n")).toEqual([
      "",
      "",
      "",
      "mindmap",
    ]);
    expect(blankFrontMatter("mindmap\n---")).toBe("mindmap\n---");
  });
});
