import { describe, expect, it } from "vitest";
import {
  CATALOG,
  CATALOG_GROUPS,
  catalogBlock,
  catalogGroups,
  catalogMatch,
  foldText,
  searchCatalog,
  swapLayout,
} from "./catalog";
import { SHAPE_KINDS } from "./shapes";
import { BUILT_IN_PRESETS } from "./style";

const names = (query: string, limit?: number) =>
  searchCatalog(query, limit).map((m) => m.block.name);

describe("the catalog", () => {
  it("has no duplicate ids, names or aliases", () => {
    const ids = CATALOG.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    const blockNames = CATALOG.map((b) => foldText(b.name));
    expect(new Set(blockNames).size).toBe(blockNames.length);
    const owner = new Map<string, string>();
    for (const block of CATALOG) {
      for (const alias of block.aliases) {
        const key = foldText(alias);
        expect(alias, `${block.id}: aliases are lower case`).toBe(alias.toLowerCase());
        expect(owner.get(key), `«${alias}» in ${block.id} and ${owner.get(key)}`).toBeUndefined();
        expect(blockNames.includes(key), `«${alias}» of ${block.id} is a name`).toBe(false);
        owner.set(key, block.id);
      }
    }
  });

  it("draws every block with a library form and styles it with a built-in preset", () => {
    const presets = new Set(BUILT_IN_PRESETS.map((p) => p.id));
    for (const block of CATALOG) {
      expect(SHAPE_KINDS, block.id).toContain(block.kind);
      if (block.preset) expect(presets.has(block.preset), block.id).toBe(true);
    }
  });

  it("holds a block for every form and «Внешняя система», no technologies", () => {
    expect(new Set(CATALOG.map((b) => b.kind))).toEqual(new Set(SHAPE_KINDS));
    expect(CATALOG).toHaveLength(SHAPE_KINDS.length + 1);
    expect(catalogBlock("external")?.name).toBe("Внешняя система");
    for (const id of ["postgresql", "greenplum", "kafka", "redis", "nginx"]) {
      expect(catalogBlock(id), id).toBeUndefined();
    }
  });

  it("finds a block by id", () => {
    expect(catalogBlock("database")?.name).toBe("База данных");
    expect(catalogBlock("nope")).toBeUndefined();
  });

  it("lists the sections in order", () => {
    const sections = catalogGroups();
    expect(sections.map((s) => s.name)).toEqual([...CATALOG_GROUPS]);
    expect(sections.flatMap((s) => s.blocks)).toHaveLength(CATALOG.length);
    expect(sections.every((s) => s.blocks.length > 0)).toBe(true);
    const main = sections[0]?.blocks.map((b) => b.name) ?? [];
    for (const name of ["Сервис", "База данных", "Очередь", "Хранилище", "Внешняя система"]) {
      expect(main).toContain(name);
    }
    expect(sections.find((s) => s.name === "Блок-схема")?.blocks[0]?.name).toBe("Шаг");
  });
});

describe("searchCatalog", () => {
  it("gives the whole catalog for an empty query, in order", () => {
    expect(searchCatalog("  ")).toHaveLength(CATALOG.length);
    expect(names("", 3)).toEqual(CATALOG.slice(0, 3).map((b) => b.name));
  });

  it("puts the exact name first, then names starting with the query", () => {
    expect(names("Сервер")[0]).toBe("Сервер");
    expect(names("КЭШ")[0]).toBe("Кэш");
    // Names starting with «ко», each tier in the catalog's order.
    expect(names("ко").slice(0, 3)).toEqual(["Контейнер приложения", "Коммутатор", "Компьютер"]);
  });

  it("finds blocks by their aliases, exact ones first", () => {
    expect(names("db")[0]).toBe("База данных");
    expect(names("k8s")).toEqual([]);
    expect(names("свитч")[0]).toBe("Коммутатор");
    // «клиент» is an alias of «Пользователь», «клиенты» only starts with it.
    expect(names("клиент").slice(0, 2)).toEqual(["Пользователь", "Группа пользователей"]);
    expect(searchCatalog("lb")[0]?.alias).toBe("lb");
  });

  it("ranks an alias above a word inside a name, a word above a part", () => {
    expect(searchCatalog("данных")[0]).toMatchObject({
      block: { name: "База данных" },
      marks: [[5, 11]],
    });
    // «база» is an alias of «База данных» and starts it.
    expect(names("база")[0]).toBe("База данных");
  });

  it("finds the first letters of the words", () => {
    expect(names("бд")[0]).toBe("База данных");
    expect(searchCatalog("гп")[0]).toMatchObject({
      block: { name: "Группа пользователей" },
      marks: [
        [0, 1],
        [7, 8],
      ],
    });
    expect(names("рв")[0]).toBe("Ручной ввод");
    expect(names("кп")[0]).toBe("Контейнер приложения");
  });

  it("finds a part of a name or an alias", () => {
    // A part of an alias («ingress»).
    expect(names("gres")).toEqual(["Балансировщик"]);
    const broker = names("брокер");
    expect(broker[0]).toBe("Очередь");
  });

  it("finds no technologies", () => {
    for (const query of ["postgres", "greenplum", "kafka", "redis", "nginx"]) {
      expect(names(query), query).toEqual([]);
    }
  });

  it("reads «ё» as «е» both ways", () => {
    expect(names("партнер")[0]).toBe("Внешняя система");
    expect(names("партнёр")[0]).toBe("Внешняя система");
  });

  it("understands a query typed on the other keyboard layout", () => {
    expect(names("ыукмшсу")[0]).toBe("Сервис");
    expect(names("cthdbc")[0]).toBe("Сервис");
    expect(names("lfnf,fcf")).toEqual([]);
    // What it finds as typed comes first: «рв» are the first letters of
    // «Ручной ввод» («Сервис», «Сервер»… have it inside).
    const rv = names("рв");
    expect(rv[0]).toBe("Ручной ввод");
    expect(rv).toContain("Сервис");
    // A swap starting with a sign is not tried («бд» → «,l»).
    expect(names("бд")).toEqual(["База данных"]);
  });

  it("is stable and limited", () => {
    expect(searchCatalog("с")).toEqual(searchCatalog("с"));
    expect(names("с", 4)).toHaveLength(4);
    // Ties keep the catalog's order.
    const tied = searchCatalog("с").filter((m) => m.marks[0]?.[0] === 0);
    const order = tied.map((m) => CATALOG.indexOf(m.block));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe("swapLayout", () => {
  it("swaps Russian and US QWERTY keys", () => {
    expect(swapLayout("ыукмшсу")).toBe("service");
    expect(swapLayout("cthdbc")).toBe("сервис");
    expect(swapLayout("ЫУК")).toBe("ser");
  });

  it("leaves mixed text and text without letters alone", () => {
    expect(swapLayout("db бд")).toBeNull();
    expect(swapLayout("123")).toBeNull();
  });
});

describe("catalogMatch", () => {
  const id = (name: string) => catalogMatch(name)?.id ?? null;

  it("takes a block's own name or alias", () => {
    for (const block of CATALOG) {
      expect(catalogMatch(block.name)?.id, block.name).toBe(block.id);
      for (const alias of block.aliases) expect(catalogMatch(alias)?.id, alias).toBe(block.id);
    }
    expect(id("БД")).toBe("database");
    expect(id("ЫУКМШСУ")).toBe("service");
  });

  it("finds a block named by a word or words in a longer name", () => {
    expect(id("БД заказов")).toBe("database");
    expect(id("Сервис оплаты")).toBe("service");
    expect(id("Orders DB")).toBe("database");
    expect(id("Мобильное приложение")).toBe("phone");
    expect(id("Шина данных")).toBe("queue");
  });

  it("does not guess, nor know technologies", () => {
    expect(id("")).toBeNull();
    expect(id("Оплата")).toBeNull();
    expect(id("Postgres")).toBeNull();
    expect(id("Kafka")).toBeNull();
    expect(id("Интернет-магазин")).toBeNull();
    expect(id("HTTP client")).toBeNull();
    expect(id("Интернет")).toBe("internet");
    expect(id("Клиент")).toBe("user");
  });
});
