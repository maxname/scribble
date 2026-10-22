import { describe, expect, it } from "vitest";
import {
  MAX_PAGE_BLOCKS,
  PAGE_BLOCKS_VERSION,
  pageBlocks,
  storedPageBlocks,
} from "./page-blocks.ts";

describe("pageBlocks", () => {
  it("lists the blocks with their names, forms, icons and sheets", () => {
    const nodes = [
      { id: "sheet", type: "frame", text: "Контур PROD\nвторая строка" },
      { id: "inner", type: "frame", text: "Кластер", parent: "sheet" },
      { id: "db", type: "shape", kind: "database", text: " Postgres \nmaster", parent: "inner" },
      { id: "api", type: "rect", text: "API", icons: ["icon-1", 7], parent: "sheet" },
      { id: "loose", type: "ellipse", text: "" },
      { id: "line", type: "line", text: "вызов" },
      { id: "note", type: "sticker", text: "заметка" },
      { id: "plain", type: "shape", text: "Без формы" },
    ];
    expect(pageBlocks(nodes)).toEqual([
      { id: "db", name: "Postgres", form: "database", frame: "Контур PROD" },
      { id: "api", name: "API", form: "rect", icons: ["icon-1"], frame: "Контур PROD" },
      { id: "loose", name: "", form: "ellipse", frame: null },
      { id: "plain", name: "Без формы", form: "rect", frame: null },
    ]);
  });

  it("shows what a reference shows, and survives cycles and repeats", () => {
    const nodes = [
      { id: "a", type: "frame", text: "", parent: "b" },
      { id: "b", type: "frame", text: "B", parent: "a" },
      { id: "src", type: "shape", kind: "queue", text: "Kafka", icons: ["k"] },
      { id: "alias", type: "rect", text: "кэш", ref: "src", parent: "a" },
      { id: "self", type: "rect", text: "Сам", ref: "self" },
      { id: "chain", type: "rect", text: "Цепочка", ref: "alias" },
      { id: "src", type: "rect", text: "повтор" },
    ];
    const blocks = pageBlocks(nodes);
    expect(blocks.map((block) => block.id)).toEqual(["src", "alias", "self", "chain"]);
    expect(blocks[1]).toMatchObject({ name: "Kafka", form: "queue", icons: ["k"] });
    expect(blocks[1]?.frame).toBe("B");
    expect(blocks[2]).toMatchObject({ name: "Сам", form: "rect" });
    // A reference to a reference keeps its own words.
    expect(blocks[3]).toMatchObject({ name: "Цепочка" });
  });

  it("keeps at most MAX_PAGE_BLOCKS and stamps the version", () => {
    const nodes = Array.from({ length: MAX_PAGE_BLOCKS + 5 }, (_, i) => ({
      id: `b${i}`,
      type: "rect",
      text: `Блок ${i}`,
    }));
    const stored = storedPageBlocks(nodes);
    expect(stored.version).toBe(PAGE_BLOCKS_VERSION);
    expect(stored.blocks).toHaveLength(MAX_PAGE_BLOCKS);
    expect(stored.blocks.at(-1)?.id).toBe(`b${MAX_PAGE_BLOCKS - 1}`);
  });
});
