import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { cssColorToHex, highlightToHex, richFromDom, richToHtml, sameColor } from "./rich-dom";

describe("richToHtml", () => {
  it("writes lines as divs and list items in lists, escaping text", () => {
    expect(
      richToHtml([
        { runs: [{ text: "Airflow", b: true }, { text: " <dbt>" }] },
        { runs: [] },
        { list: "bullet", runs: [{ text: "etl.py", code: true }] },
        { list: "bullet", runs: [{ text: "docs", href: "https://example.com/" }] },
        { list: "number", runs: [{ text: "x", color: "#1d4ed8", bg: "#fcf3d2" }] },
      ]),
    ).toBe(
      '<div><b>Airflow</b> &lt;dbt&gt;</div><div><br></div><ul><li><code>etl.py</code></li><li><a href="https://example.com/">docs</a></li></ul><ol><li><span style="color: #1d4ed8; background-color: #fcf3d2">x</span></li></ol>',
    );
  });
});

describe("richToHtml spacing and breaks", () => {
  it("writes line breaks as <br> and a paragraph's own space as a margin", () => {
    expect(
      richToHtml([
        { after: 12, runs: [{ text: "a\nb" }] },
        { runs: [{ text: "c\n" }] },
        { after: 4, runs: [{ text: "last" }] },
      ]),
    ).toBe(
      '<div style="margin-bottom: calc(var(--u) * 12)">a<br>b</div><div>c<br><br></div><div>last</div>',
    );
  });
});

describe("cssColorToHex", () => {
  it("reads the colours browsers write", () => {
    expect(cssColorToHex("rgb(29, 78, 216)")).toBe("#1d4ed8");
    expect(cssColorToHex("rgba(255, 0, 0, 0.5)")).toBe("#ff000080");
    expect(cssColorToHex("#ABC")).toBe("#aabbcc");
    expect(cssColorToHex("transparent")).toBeNull();
    expect(cssColorToHex("")).toBeNull();
  });

  it("keeps a clear colour (alpha 0) as one: words hidden on purpose", () => {
    // #dc262600 as the browser serializes it (CSSOM, the toolbar's <font>).
    expect(cssColorToHex("rgba(220, 38, 38, 0)")).toBe("#dc262600");
    expect(cssColorToHex("rgb(220 38 38 / 0%)")).toBe("#dc262600");
    expect(cssColorToHex("rgba(0, 0, 0, 0)")).toBe("#00000000");
    expect(cssColorToHex("#DC262600")).toBe("#dc262600");
  });
});

describe("highlightToHex", () => {
  it("reads no background as no highlight, a clear colour of its own kept", () => {
    // What the browser reports where there is none (queryCommandValue,
    // computed styles) and what «Нет» leaves.
    expect(highlightToHex("rgba(0, 0, 0, 0)")).toBeNull();
    expect(highlightToHex("transparent")).toBeNull();
    expect(highlightToHex("")).toBeNull();
    expect(highlightToHex("rgb(250, 204, 21)")).toBe("#facc15");
    expect(highlightToHex("rgba(250, 204, 21, 0.5)")).toBe("#facc1580");
    expect(highlightToHex("rgba(250, 204, 21, 0)")).toBe("#facc1500");
  });
});

describe("task lists", () => {
  it("writes tasks as a checked list, ticks kept", () => {
    const paragraphs = [
      { list: "check" as const, done: true as const, runs: [{ text: "Схема" }] },
      { list: "check" as const, runs: [{ text: "Сети" }] },
    ];
    const html = richToHtml(paragraphs);
    expect(html).toBe("<ul data-check><li data-done>Схема</li><li>Сети</li></ul>");
  });
});

// Just enough of the DOM for richFromDom (the tests run without a browser):
// elements with inline styles and attributes, text nodes, linked both ways.
interface FakeNode {
  nodeType: number;
  nodeValue: string | null;
  tagName?: string;
  style?: Record<string, string>;
  getAttribute?(name: string): string | null;
  hasAttribute?(name: string): boolean;
  childNodes: FakeNode[];
  parentNode: FakeNode | null;
  nextSibling: FakeNode | null;
}

const STYLE_KEYS = [
  "fontWeight",
  "fontStyle",
  "textDecorationLine",
  "textDecoration",
  "color",
  "backgroundColor",
  "fontSize",
  "marginBottom",
];

function h(
  tag: string,
  props: { style?: Record<string, string>; [attribute: string]: unknown },
  ...children: (FakeNode | string)[]
): FakeNode {
  const { style = {}, ...attributes } = props;
  const el: FakeNode = {
    nodeType: 1,
    nodeValue: null,
    tagName: tag.toUpperCase(),
    style: { ...Object.fromEntries(STYLE_KEYS.map((key) => [key, ""])), ...style },
    getAttribute: (name) => (attributes[name] as string | undefined) ?? null,
    hasAttribute: (name) => name in attributes,
    childNodes: [],
    parentNode: null,
    nextSibling: null,
  };
  el.childNodes = children.map((child) =>
    typeof child === "string"
      ? { nodeType: 3, nodeValue: child, childNodes: [], parentNode: null, nextSibling: null }
      : child,
  );
  for (const [i, child] of el.childNodes.entries()) {
    child.parentNode = el;
    child.nextSibling = el.childNodes[i + 1] ?? null;
  }
  return el;
}

const read = (root: FakeNode, base: string) =>
  richFromDom(root as unknown as HTMLElement, base, 14);

describe("richFromDom with a translucent label colour", () => {
  beforeAll(() => {
    vi.stubGlobal("Node", { ELEMENT_NODE: 1, TEXT_NODE: 3 });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  // The editable's colour: #28211d40 (alpha 64/255), as the browser writes it.
  const base = "#28211d40";
  const browsers = "rgba(40, 33, 29, 0.25)";

  it("takes the label's colour the browser copies onto pieces for no mark", () => {
    const root = h(
      "div",
      {},
      h("div", {}, h("span", { style: { color: browsers } }, "Полу"), "прозрачный"),
      // «Обычный» over a coloured piece: the label's colour as a <font>.
      h("div", {}, h("font", { color: browsers }, h("b", {}, "текст"))),
    );
    expect(read(root, base)).toEqual([
      { runs: [{ text: "Полупрозрачный" }] },
      { runs: [{ text: "текст", b: true }] },
    ]);
  });

  it("does not tell an alpha a step off the label's from it", () => {
    const root = h("div", {}, h("span", { style: { color: "rgba(40, 33, 29, 0.255)" } }, "Текст"));
    expect(read(root, base)).toEqual([{ runs: [{ text: "Текст" }] }]);
  });

  it("keeps colours of the words' own, the label's opaque colour too", () => {
    const root = h(
      "div",
      {},
      h("span", { style: { color: "rgb(29, 78, 216)" } }, "синий"),
      " ",
      h("span", { style: { color: "rgb(40, 33, 29)" } }, "плотный"),
      " ",
      h("span", { style: { color: "rgba(29, 78, 216, 0.5)" } }, "полусиний"),
    );
    expect(read(root, base)).toEqual([
      {
        runs: [
          { text: "синий", color: "#1d4ed8" },
          { text: " " },
          { text: "плотный", color: "#28211d" },
          { text: " " },
          { text: "полусиний", color: "#1d4ed880" },
        ],
      },
    ]);
  });

  it("still takes an opaque label's colour for no mark", () => {
    const root = h("div", {}, h("span", { style: { color: "rgb(40, 33, 29)" } }, "Текст"));
    expect(read(root, "#28211d")).toEqual([{ runs: [{ text: "Текст" }] }]);
    expect(read(root, base)).toEqual([{ runs: [{ text: "Текст", color: "#28211d" }] }]);
  });
});

describe("richFromDom with clear colours (alpha 0)", () => {
  beforeAll(() => {
    vi.stubGlobal("Node", { ELEMENT_NODE: 1, TEXT_NODE: 3 });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("keeps words given a clear colour hidden, typed after or not", () => {
    // `color: #dc262600` as the editable holds it (richToHtml), «!» typed
    // at the end of the next piece; a clear colour picked in the toolbar.
    const root = h(
      "div",
      {},
      h("div", {}, h("span", { style: { color: "rgba(220, 38, 38, 0)" } }, "Скрыто"), " и видно!"),
      h("div", {}, h("font", { color: "rgba(29, 78, 216, 0)" }, h("b", {}, "тоже"))),
    );
    expect(read(root, "#28211d")).toEqual([
      { runs: [{ text: "Скрыто", color: "#dc262600" }, { text: " и видно!" }] },
      { runs: [{ text: "тоже", b: true, color: "#1d4ed800" }] },
    ]);
  });

  it("takes a clear label's colour for no mark, the words' own kept", () => {
    const root = h(
      "div",
      {},
      h("span", { style: { color: "rgba(40, 33, 29, 0)" } }, "как метка"),
      h("span", { style: { color: "rgb(29, 78, 216)" } }, " синий"),
      h("span", { style: { color: "rgba(220, 38, 38, 0)" } }, " скрыт"),
    );
    expect(read(root, "#28211d00")).toEqual([
      {
        runs: [
          { text: "как метка" },
          { text: " синий", color: "#1d4ed8" },
          { text: " скрыт", color: "#dc262600" },
        ],
      },
    ]);
  });

  it("reads no background as no highlight, a clear one of its own kept", () => {
    const root = h(
      "div",
      {},
      h("span", { style: { backgroundColor: "rgba(0, 0, 0, 0)" } }, "нет"),
      h("span", { style: { backgroundColor: "transparent" } }, " и нет"),
      h("span", { style: { backgroundColor: "rgb(250, 204, 21)" } }, " жёлтый"),
      h("span", { style: { backgroundColor: "rgba(250, 204, 21, 0)" } }, " прозрачный"),
    );
    expect(read(root, "#28211d")).toEqual([
      {
        runs: [
          { text: "нет и нет" },
          { text: " жёлтый", bg: "#facc15" },
          { text: " прозрачный", bg: "#facc1500" },
        ],
      },
    ]);
  });
});

describe("sameColor", () => {
  it("compares colours with their alpha, a rounding step apart alike", () => {
    expect(sameColor("#28211d40", "#28211D40")).toBe(true);
    expect(sameColor("#28211d41", "#28211d40")).toBe(true);
    expect(sameColor("#28211d", "#28211dff")).toBe(true);
    expect(sameColor("#28211d", "#28211d40")).toBe(false);
    expect(sameColor("#28211d42", "#28211d40")).toBe(false);
    expect(sameColor("#28211e40", "#28211d40")).toBe(false);
  });
});
