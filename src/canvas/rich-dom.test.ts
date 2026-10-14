import { describe, expect, it } from "vitest";
import { cssColorToHex, richToHtml } from "./rich-dom";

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
    expect(cssColorToHex("rgba(0, 0, 0, 0)")).toBeNull();
    expect(cssColorToHex("rgba(255, 0, 0, 0.5)")).toBe("#ff000080");
    expect(cssColorToHex("#ABC")).toBe("#aabbcc");
    expect(cssColorToHex("transparent")).toBeNull();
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
