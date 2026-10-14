import { describe, expect, it, vi } from "vitest";
import { insertOnPage, onPageUnavailable, type Prepared } from "./insert";

const prepared: Prepared = {
  nodes: [{ id: "a", node: { type: "rect", x: 0, y: 0, width: 96, height: 64 } }],
  width: 96,
  height: 64,
};

describe("inserting a diagram on the open page", () => {
  it("puts the nodes on the page", () => {
    const editor = { insertImported: vi.fn(() => true) };
    insertOnPage(editor, prepared);
    expect(editor.insertImported).toHaveBeenCalledWith(prepared.nodes, 96, 64);
  });

  it("fails when the page did not take them, so the dialog stays open", () => {
    // Not synced (the connection dropped), read-only, or not mounted yet.
    const editor = { insertImported: vi.fn(() => false) };
    expect(() => insertOnPage(editor, prepared)).toThrow("Холст сейчас недоступен");
  });

  it("asks to open a page when none is open", () => {
    expect(() => insertOnPage(null, prepared)).toThrow("Откройте страницу");
  });

  it("says why the open page cannot take a diagram now", () => {
    const editor = {};
    expect(onPageUnavailable({ editor, access: "edit" })).toBeNull();
    expect(onPageUnavailable({ editor, access: "offline" })).toMatch("Нет связи");
    expect(onPageUnavailable({ editor, access: "view" })).toMatch("Только просмотр");
    expect(onPageUnavailable({ editor: null, access: "edit" })).toMatch("Откройте страницу");
  });
});
