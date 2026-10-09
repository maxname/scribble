import { describe, expect, it } from "vitest";
import {
  hasFormatting,
  hrefFromInput,
  layoutRich,
  normalizeRich,
  parseRich,
  richFromPlain,
  richPlain,
  safeHref,
} from "./rich-text";

describe("parseRich", () => {
  it("keeps known marks and drops the rest", () => {
    expect(
      parseRich([
        {
          list: "bullet",
          runs: [
            { text: "Airflow", b: true, x: 1 },
            { text: " + dbt", color: "#1D4ED8", bg: "red", href: "javascript:alert(1)" },
          ],
        },
        "junk",
        { runs: [{ text: "" }, { text: "ETL", code: true, href: "https://example.com" }] },
      ]),
    ).toEqual([
      {
        list: "bullet",
        runs: [
          { text: "Airflow", b: true },
          { text: " + dbt", color: "#1d4ed8" },
        ],
      },
      { runs: [{ text: "ETL", code: true, href: "https://example.com/" }] },
    ]);
  });

  it("rejects what is not formatted text", () => {
    expect(parseRich("plain")).toBeNull();
    expect(parseRich([])).toBeNull();
  });
});

describe("normalizeRich", () => {
  it("merges runs with the same marks and splits line breaks into paragraphs", () => {
    expect(
      normalizeRich([{ runs: [{ text: "a", b: true }, { text: "b", b: true }, { text: "c\nd" }] }]),
    ).toEqual([{ runs: [{ text: "ab", b: true }, { text: "c" }] }, { runs: [{ text: "d" }] }]);
  });
});

describe("plain text", () => {
  it("goes both ways and tells formatting apart", () => {
    const plain = richFromPlain("Postgres\n\nPro");
    expect(richPlain(plain)).toBe("Postgres\n\nPro");
    expect(hasFormatting(plain)).toBe(false);
    expect(hasFormatting([{ runs: [{ text: "x", i: true }] }])).toBe(true);
    expect(hasFormatting([{ list: "number", runs: [] }])).toBe(true);
  });
});

describe("links", () => {
  it("allows web and mail addresses only", () => {
    expect(safeHref("https://a.example/x")).toBe("https://a.example/x");
    expect(safeHref("mailto:dev@scribble.local")).toBe("mailto:dev@scribble.local");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("data:text/html,x")).toBeNull();
    expect(hrefFromInput("example.com/docs")).toBe("https://example.com/docs");
    expect(hrefFromInput("  ")).toBeNull();
  });
});

describe("layoutRich", () => {
  // Every character is 10px wide, bold 12px.
  const measure = (text: string, marks: { b?: true }) => text.length * (marks.b ? 12 : 10);
  const options = { fontSize: 10, spacing: 1.2, measure };

  it("wraps words and merges same-marked pieces on a line", () => {
    const layout = layoutRich([{ runs: [{ text: "ab cd" }, { text: " ef", b: true }] }], {
      ...options,
      width: 60,
    });
    expect(layout.lines.map((line) => line.segments.map((s) => [s.text, s.x, s.width]))).toEqual([
      [["ab cd", 0, 50]],
      [["ef", 0, 24]],
    ]);
    expect(layout).toMatchObject({ width: 50, height: 24 });
  });

  it("breaks a word longer than the line", () => {
    const layout = layoutRich([{ runs: [{ text: "abcdefgh" }] }], { ...options, width: 30 });
    expect(layout.lines.map((line) => line.segments[0]?.text)).toEqual(["abc", "def", "gh"]);
  });

  it("indents list items and numbers them", () => {
    const layout = layoutRich(
      [
        { list: "number", runs: [{ text: "one" }] },
        { list: "number", runs: [{ text: "two" }] },
        { runs: [{ text: "x" }] },
        { list: "number", runs: [{ text: "again" }] },
      ],
      { ...options, width: 200 },
    );
    expect(layout.lines.map((line) => line.marker?.text)).toEqual(["1.", "2.", undefined, "1."]);
    expect(layout.lines[0]?.segments[0]?.x).toBe(14);
    expect(layout.lines[0]?.width).toBe(44);
  });

  it("gives lines with bigger text more height and one baseline", () => {
    const layout = layoutRich(
      [{ runs: [{ text: "big", size: 20 }, { text: " small" }] }, { runs: [] }],
      {
        ...options,
        width: 200,
      },
    );
    const [first, empty] = layout.lines;
    // Default metrics: ascent 0.8, descent 0.2 of the size.
    expect(first).toMatchObject({ height: 24, baseline: 18 });
    expect(first?.segments.map((s) => [s.text, s.fontSize, s.y])).toEqual([
      ["big", 20, 0],
      [" small", 10, 9],
    ]);
    // The empty line after keeps the size the text ended with.
    expect(empty?.height).toBe(12);
    expect(layout.height).toBe(36);
  });

  it("keeps empty paragraphs as empty lines", () => {
    const layout = layoutRich(richFromPlain("a\n\nb"), { ...options, width: 100 });
    expect(layout.lines).toHaveLength(3);
    expect(layout.lines[1]?.segments).toEqual([]);
  });
});
