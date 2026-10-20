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
      if (block.icon) expect(block.icon, block.id).toMatch(/^(logos|simple-icons|devicon):[\w-]+$/);
    }
  });

  it("starts with a generic block for every form, then about 60 technologies", () => {
    const generic = CATALOG.filter((b) => b.generic);
    expect(CATALOG.slice(0, generic.length)).toEqual(generic);
    expect(new Set(generic.map((b) => b.kind))).toEqual(new Set(SHAPE_KINDS));
    expect(generic.every((b) => !b.icon)).toBe(true);
    const technologies = CATALOG.length - generic.length;
    expect(technologies).toBeGreaterThanOrEqual(55);
    expect(technologies).toBeLessThanOrEqual(75);
    // Most technologies have an icon; the rest are drawn by their form.
    const withIcon = CATALOG.filter((b) => !b.generic && b.icon).length;
    expect(withIcon / technologies).toBeGreaterThan(0.9);
  });

  it("finds a block by id", () => {
    expect(catalogBlock("postgresql")?.name).toBe("PostgreSQL");
    expect(catalogBlock("nope")).toBeUndefined();
  });

  it("lists the sections in order, generic blocks first in each", () => {
    const sections = catalogGroups();
    expect(sections[0]?.name).toBe("Основные");
    expect(sections.map((s) => s.name)).toEqual(
      CATALOG_GROUPS.filter((g) => CATALOG.some((b) => b.group === g)),
    );
    expect(sections.flatMap((s) => s.blocks)).toHaveLength(CATALOG.length);
    for (const section of sections) {
      const firstTech = section.blocks.findIndex((b) => !b.generic);
      if (firstTech >= 0)
        expect(section.blocks.slice(firstTech).every((b) => !b.generic)).toBe(true);
    }
    const main = sections[0]?.blocks.map((b) => b.name) ?? [];
    for (const name of ["Сервис", "База данных", "Очередь", "Хранилище", "Внешняя система"]) {
      expect(main).toContain(name);
    }
    expect(sections.find((s) => s.name === "Базы данных")?.blocks[0]?.name).toBe("PostgreSQL");
  });
});

describe("searchCatalog", () => {
  it("gives the whole catalog for an empty query, in order", () => {
    expect(searchCatalog("  ")).toHaveLength(CATALOG.length);
    expect(names("", 3)).toEqual(CATALOG.slice(0, 3).map((b) => b.name));
  });

  it("puts the exact name first, then names starting with the query", () => {
    expect(names("redis")[0]).toBe("Redis");
    expect(names("POSTGRES")[0]).toBe("PostgreSQL");
    expect(names("Сервер")[0]).toBe("Сервер");
    // Names starting with «ко» before aliases starting with it (Consul's
    // «консул», Kong's «конг»…), each tier in the catalog's order.
    const ko = names("ко");
    expect(ko.slice(0, 3)).toEqual(["Контейнер приложения", "Коммутатор", "Компьютер"]);
    expect(ko).toContain("Consul");
    expect(ko.indexOf("Consul")).toBeGreaterThan(2);
  });

  it("finds blocks by their aliases, exact ones first", () => {
    expect(names("pg")[0]).toBe("PostgreSQL");
    expect(names("постгрес")[0]).toBe("PostgreSQL");
    expect(names("k8s")[0]).toBe("Kubernetes");
    expect(names("кафка")[0]).toBe("Kafka");
    expect(names("1c")[0]).toBe("1С:Предприятие");
    // «клиент» is an alias of «Пользователь», «клиенты» only starts with it.
    expect(names("клиент").slice(0, 2)).toEqual(["Пользователь", "Группа пользователей"]);
    expect(searchCatalog("pg")[0]?.alias).toBe("pg");
  });

  it("ranks an alias above a word inside a name, a word above a part", () => {
    // «server» is Сервер's alias and a word of «MS SQL Server».
    const server = names("server");
    expect(server.indexOf("Сервер")).toBeLessThan(server.indexOf("MS SQL Server"));
    // SQLite starts with «sql», «База данных» has the alias, «MS SQL Server»
    // has the word, PostgreSQL and MySQL only contain it.
    expect(names("sql").slice(0, 5)).toEqual([
      "SQLite",
      "База данных",
      "MS SQL Server",
      "PostgreSQL",
      "MySQL",
    ]);
    expect(names("stack")[0]).toBe("ELK Stack");
    expect(searchCatalog("данных")[0]).toMatchObject({
      block: { name: "База данных" },
      marks: [[5, 11]],
    });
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

  it("finds a part of a name, and the kind word last", () => {
    const gres = names("gres");
    // A part of a name before a part of an alias («ingress»).
    expect(gres).toEqual(["PostgreSQL", "Балансировщик", "Nginx"]);
    expect(searchCatalog("node.js")[0]?.marks).toEqual([[0, 7]]);
    expect(names("nodejs")[0]).toBe("Node.js");
    expect(names("логи")).toEqual(["Loki", "Kibana", "ELK Stack"]);
    const broker = names("брокер");
    expect(broker[0]).toBe("Очередь");
    expect(broker).toEqual(expect.arrayContaining(["Kafka", "RabbitMQ", "NATS"]));
  });

  it("reads «ё» as «е» both ways", () => {
    expect(names("партнер")[0]).toBe("Внешняя система");
    expect(names("партнёр")[0]).toBe("Внешняя система");
    expect(names("распределен")).toEqual(["Ceph", "Hadoop HDFS"]);
    expect(names("эластиксерч")).toEqual(names("эластиксёрч"));
  });

  it("understands a query typed on the other keyboard layout", () => {
    expect(names("зщыепкуы")[0]).toBe("PostgreSQL");
    expect(names("кувшы")[0]).toBe("Redis");
    expect(names("rfarf")[0]).toBe("Kafka");
    expect(names("cthdbc")[0]).toBe("Сервис");
    expect(names("тщвуюоы")[0]).toBe("Node.js");
    // What it finds as typed comes first: «рв» are the first letters of
    // «Ручной ввод», «hd» on the other layout starts a word of «Hadoop HDFS».
    // (and «Сервис», «Сервер»… have it inside).
    const rv = names("рв");
    expect(rv[0]).toBe("Ручной ввод");
    expect(rv).toContain("Сервис");
    expect(rv.at(-1)).toBe("Hadoop HDFS");
    // A swap starting with a sign is not tried («бд» → «,l»).
    expect(names("бд")).toEqual(["База данных"]);
  });

  it("is stable and limited", () => {
    expect(searchCatalog("s")).toEqual(searchCatalog("s"));
    expect(names("s", 4)).toHaveLength(4);
    // Ties keep the catalog's order.
    const tied = searchCatalog("s").filter((m) => m.marks[0]?.[0] === 0);
    const order = tied.map((m) => CATALOG.indexOf(m.block));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe("swapLayout", () => {
  it("swaps Russian and US QWERTY keys", () => {
    expect(swapLayout("зщыепкуы")).toBe("postgres");
    expect(swapLayout("rfarf")).toBe("кафка");
    expect(swapLayout("тщвуюоы")).toBe("node.js");
    expect(swapLayout("ЗЩЫ")).toBe("pos");
  });

  it("leaves mixed text and text without letters alone", () => {
    expect(swapLayout("pg бд")).toBeNull();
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
    expect(id("Postgres")).toBe("postgresql");
    expect(id("ЗЩЫЕПКУЫ")).toBe("postgresql");
  });

  it("finds a block named by a word or words in a longer name", () => {
    expect(id("БД заказов")).toBe("database");
    expect(id("Сервис оплаты")).toBe("service");
    expect(id("Kafka cluster")).toBe("kafka");
    expect(id("Postgres Pro 15")).toBe("postgresql");
    expect(id("Node.js API")).toBe("nodejs");
    expect(id("Мобильное приложение")).toBe("phone");
    expect(id("Шина данных")).toBe("queue");
  });

  it("prefers a technology to a generic block", () => {
    expect(id("Orders DB (Postgres)")).toBe("postgresql");
    expect(id("Очередь Kafka")).toBe("kafka");
  });

  it("does not guess", () => {
    expect(id("")).toBeNull();
    expect(id("Оплата")).toBeNull();
    expect(id("Postgre")).toBeNull();
    expect(id("Интернет-магазин")).toBeNull();
    expect(id("HTTP client")).toBeNull();
    expect(id("Go to checkout")).toBeNull();
    expect(id("Интернет")).toBe("internet");
    expect(id("Клиент")).toBe("user");
  });
});
