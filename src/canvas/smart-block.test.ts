import { describe, expect, it } from "vitest";
import { catalogBlock } from "./catalog";
import {
  SMART_OPTIONS,
  smartKey,
  smartOptions,
  smartProjectKey,
  smartProjectOptions,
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

describe("project-aware smart block", () => {
  const components = [
    { id: "orders", name: "Orders DB" },
    { id: "postgres", name: "PostgreSQL" },
  ];
  it("offers matching components before the catalog without turning unknown text into a match", () => {
    const options = smartProjectOptions("Postgres", components);
    expect(options[0]).toMatchObject({ kind: "component", component: { id: "postgres" } });
    expect(
      options.some((option) => option.kind === "block" && option.block.name === "PostgreSQL"),
    ).toBe(true);
    expect(smartProjectOptions("absent", components)).toEqual([]);
  });
  it("uses Enter for an instance and Tab for a catalog form", () => {
    const options = smartProjectOptions("Postgres", components);
    expect(smartProjectKey("Enter", 0, options)).toEqual({ apply: 0 });
    const catalog = options.findIndex((option) => option.kind === "block");
    expect(smartProjectKey("Tab", 0, options)).toEqual({ apply: catalog });
    expect(smartProjectKey("Enter", catalog, options)).toBeNull();
    expect(smartProjectKey("Escape", 0, options)).toBeNull();
    expect(smartProjectKey("Tab", options.length, options)).toEqual({ plain: true });
  });
  it("keeps a component-only name plain on Tab and rejects multiline names", () => {
    const options = smartProjectOptions("Zephyr", [{ id: "z", name: "Zephyr" }]);
    expect(options).toHaveLength(1);
    expect(smartProjectKey("Tab", 0, options)).toEqual({ plain: true });
    expect(smartProjectKey("Enter", 0, options)).toEqual({ apply: 0 });
    expect(smartProjectOptions("Zephyr\nother", [{ id: "z", name: "Zephyr" }])).toEqual([]);
  });
});
