import { describe, expect, it } from "vitest";
import { catalogBlock } from "./catalog";
import { componentIndex } from "./components";
import {
  SMART_OPTIONS,
  smartChoiceKey,
  smartChoices,
  smartKey,
  smartOptions,
  smartSubtitle,
} from "./smart-block";

const names = (text: string) => smartOptions(text).map((option) => option.block.name);

describe("smartOptions", () => {
  it("lists what the name typed so far may be, at most two", () => {
    expect(names("Postgr")[0]).toBe("PostgreSQL");
    expect(smartOptions("Postgr")[0]?.marks).toEqual([[0, 6]]);
    expect(names("Ка").length).toBeLessThanOrEqual(SMART_OPTIONS);
  });

  it("puts the confident match first", () => {
    // «БД заказов» is a database by its word, not by its letters.
    expect(names("БД заказов")[0]).toBe("База данных");
    expect(names("Orders DB (Postgres)")[0]).toBe("PostgreSQL");
    expect(names("kafka")[0]).toBe("Kafka");
  });

  it("lists nothing for too little, a second line, or what the catalog has not", () => {
    expect(names("P")).toEqual([]);
    expect(names("  ")).toEqual([]);
    expect(names("Postgres\nDWH")).toEqual([]);
    expect(names("zephyr")).toEqual([]);
  });

  it("says what a block brings", () => {
    const block = (id: string) => catalogBlock(id) as NonNullable<ReturnType<typeof catalogBlock>>;
    expect(smartSubtitle(block("postgresql"))).toBe("база данных · иконка и стиль");
    expect(smartSubtitle(block("database"))).toBe("форма блока");
    expect(smartSubtitle(block("external"))).toBe("форма блока и стиль");
  });
});

describe("smartKey", () => {
  it("moves the highlight round the options and «просто текст»", () => {
    expect(smartKey("ArrowDown", 0, 2)).toEqual({ active: 1 });
    expect(smartKey("ArrowDown", 2, 2)).toEqual({ active: 0 });
    expect(smartKey("ArrowUp", 0, 2)).toEqual({ active: 2 });
  });

  it("Tab applies the highlighted block; on «просто текст» it only closes the list", () => {
    expect(smartKey("Tab", 1, 2)).toEqual({ apply: 1 });
    expect(smartKey("Tab", 2, 2)).toEqual({ plain: true });
  });

  it("leaves every other key to the field (Enter, Esc, letters)", () => {
    for (const key of ["Enter", "Escape", "a", "ArrowLeft"]) expect(smartKey(key, 0, 2)).toBeNull();
  });
});

describe("smartChoices", () => {
  const components = componentIndex([
    { id: "c1", name: "Postgres кластер", master: null },
    { id: "c2", name: "Orders Postgres", master: null },
    { id: "c3", name: "Postgres", master: null },
    { id: "c4", name: "Kafka", master: null },
  ]).values();
  const choices = smartChoices("postgres", [...components]);

  it("lists matching components first (two at most, the whole name first), then the catalog", () => {
    const ids = choices.map((c) => (c.kind === "component" ? c.component.id : c.block.id));
    expect(ids.slice(0, 3)).toEqual(["c3", "c1", "postgresql"]);
    expect(ids.length).toBeLessThanOrEqual(2 + SMART_OPTIONS);
    expect(smartChoices("P", [])).toEqual([]);
    expect(smartChoices("Postgres\nDWH", [])).toEqual([]);
  });

  it("Enter on a component applies it; on a catalog block it is the field's", () => {
    expect(smartChoiceKey("Enter", 0, choices)).toEqual({ apply: 0 });
    expect(smartChoiceKey("Enter", 2, choices)).toBeNull();
    expect(smartChoiceKey("Tab", 2, choices)).toEqual({ apply: 2 });
    expect(smartChoiceKey("ArrowUp", 0, choices)).toEqual({ active: choices.length });
  });
});
