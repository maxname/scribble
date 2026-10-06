import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { applyTextDiff } from "./text";

function makeText(initial = "") {
  const doc = new Y.Doc();
  const text = doc.getText("note");
  text.insert(0, initial);
  return { doc, text };
}

describe("applyTextDiff", () => {
  it.each([
    ["", "hello"],
    ["hello", ""],
    ["hello", "hello"],
    ["hello", "hello world"],
    ["world", "hello world"],
    ["hello world", "hello brave world"],
    ["abcde", "abXde"],
    ["aaa", "aa"],
    ["aa", "aaa"],
    ["one\ntwo", "one\nthree\ntwo"],
  ])("turns %j into %j", (from, to) => {
    const { text } = makeText(from);
    applyTextDiff(text, to);
    expect(text.toString()).toBe(to);
  });

  it("does not split surrogate pairs", () => {
    const cases: [string, string][] = [
      ["a😀b", "a😁b"],
      ["😀", "😁"],
      ["😀😀", "😀"],
      ["x", "x😀"],
      ["😀x", "x"],
    ];
    for (const [from, to] of cases) {
      const { text } = makeText(from);
      applyTextDiff(text, to);
      expect(text.toString()).toBe(to);
    }
  });

  it("only touches the changed range, so remote edits elsewhere survive", () => {
    const a = makeText("hello world");
    const b = new Y.Doc();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a.doc));

    // A edits the end while B concurrently edits the start.
    applyTextDiff(a.text, "hello world!");
    const bText = b.getText("note");
    applyTextDiff(bText, ">> hello world");

    Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a.doc));

    expect(a.text.toString()).toBe(">> hello world!");
    expect(bText.toString()).toBe(">> hello world!");
  });

  it("emits a single transaction per edit", () => {
    const { doc, text } = makeText("hello world");
    let transactions = 0;
    doc.on("afterTransaction", () => {
      transactions++;
    });
    applyTextDiff(text, "hello brave new world");
    expect(transactions).toBe(1);
  });

  it("is a no-op for identical text", () => {
    const { doc, text } = makeText("same");
    let transactions = 0;
    doc.on("afterTransaction", () => {
      transactions++;
    });
    applyTextDiff(text, "same");
    expect(transactions).toBe(0);
  });
});
