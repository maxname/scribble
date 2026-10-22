import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { clipboardText, readClipboard, serializeNodes } from "./clipboard";
import { addNode, readNodes } from "./doc";
import { nodeTypeName } from "./selection-chip";
import { sizeChanged, TEXT_DEFAULTS, TEXT_LOOK, textSize, textTitle } from "./text-element";

const style = { fontSize: 14, lineHeight: 1.25 };
// Words 7 px a letter on one line each, wrapped at `width` (whole words).
const measure = (words: string) => (width: number | null) => {
  const lines = words.split("\n").flatMap((line) => {
    if (width === null) return [line.length * 7];
    const rows: number[] = [];
    let row = 0;
    for (const word of line.split(" ")) {
      const w = word.length * 7 + (row > 0 ? 7 : 0);
      if (row > 0 && row + w > width) {
        rows.push(row);
        row = word.length * 7;
      } else row += w;
    }
    rows.push(row);
    return rows;
  });
  return { width: Math.max(0, ...lines), height: lines.length * 17.5 };
};

describe("textSize", () => {
  it("makes an auto-width text as wide as its longest line and as tall as its lines", () => {
    expect(textSize({ width: 14, autoWidth: true }, style, measure("Заголовок"))).toEqual({
      width: 63,
      height: 18,
    });
    expect(textSize({ width: 14, autoWidth: true }, style, measure("a\nдлинная строка"))).toEqual({
      width: 98,
      height: 35,
    });
  });

  it("keeps a fixed width and wraps the words in it, the height growing with them", () => {
    const words = measure("один два три четыре пять");
    expect(textSize({ width: 176 }, style, words)).toEqual({ width: 176, height: 18 });
    expect(textSize({ width: 64 }, style, words)).toEqual({ width: 64, height: 70 });
  });

  it("is never smaller than one line, nor narrower than a letter (an empty text)", () => {
    expect(textSize({ width: 1, autoWidth: true }, style, measure(""))).toEqual({
      width: 14,
      height: 18,
    });
    expect(textSize({ width: 2 }, style, () => ({ width: 0, height: 0 }))).toEqual({
      width: 14,
      height: 18,
    });
  });

  it("tells a size worth writing from one off by less than a pixel", () => {
    expect(sizeChanged({ width: 63, height: 18 }, { width: 63.4, height: 18 })).toBe(false);
    expect(sizeChanged({ width: 63, height: 18 }, { width: 63, height: 36 })).toBe(true);
  });
});

describe("textTitle", () => {
  it("is the first line with words, cut with an ellipsis", () => {
    expect(textTitle("\n  Заголовок  \nещё")).toBe("Заголовок");
    expect(textTitle("а".repeat(50), 10)).toBe(`${"а".repeat(9)}…`);
    expect(textTitle("")).toBe("");
  });
});

describe("a copied text", () => {
  it("comes back from the clipboard as a text, its width mode and words kept", () => {
    const doc = new Y.Doc();
    addNode(
      doc,
      {
        type: "text",
        x: 0,
        y: 0,
        width: 63,
        height: 18,
        autoWidth: true,
        text: "Заголовок",
        rich: [{ runs: [{ text: "Заголовок", b: true }] }],
        style: { ...TEXT_DEFAULTS, ...TEXT_LOOK },
      },
      "t",
    );
    const [pasted] = readClipboard(serializeNodes(readNodes(doc))).nodes;
    expect(pasted).toMatchObject({
      type: "text",
      autoWidth: true,
      text: "Заголовок",
      rich: [{ runs: [{ text: "Заголовок", b: true }] }],
    });
    expect(clipboardText(readNodes(doc))).toBe("Заголовок");
  });
});

describe("a text in the page document", () => {
  it("reads back as words alone: no fill, border or shadow, its width mode kept", () => {
    const doc = new Y.Doc();
    addNode(
      doc,
      {
        type: "text",
        x: 16,
        y: 32,
        width: 63,
        height: 18,
        autoWidth: true,
        parent: "frame",
        text: "Заголовок",
        style: { ...TEXT_DEFAULTS, fillStyle: "solid", strokeStyle: "solid", shadow: true },
      },
      "t",
    );
    const [text] = readNodes(doc);
    expect(text).toMatchObject({
      id: "t",
      type: "text",
      autoWidth: true,
      parent: "frame",
      text: "Заголовок",
    });
    expect(text?.style).toMatchObject({ ...TEXT_DEFAULTS, ...TEXT_LOOK });
    expect(text && nodeTypeName(text)).toBe("Текст");
  });

  it("keeps no block fields (icons, ports, links) and a fixed width without the flag", () => {
    const doc = new Y.Doc();
    addNode(
      doc,
      {
        type: "text",
        x: 0,
        y: 0,
        width: 200,
        height: 36,
        icons: ["11111111-1111-4111-8111-111111111111"],
        ports: [{ id: "p", side: "left", t: 0.5 }],
        text: "Две строки",
      },
      "t",
    );
    const [text] = readNodes(doc);
    expect(text).toEqual(expect.objectContaining({ type: "text", width: 200 }));
    expect(text).not.toHaveProperty("autoWidth");
    expect(text).not.toHaveProperty("icons");
    expect(text).not.toHaveProperty("ports");
  });
});
