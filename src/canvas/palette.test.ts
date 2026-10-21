import { describe, expect, it } from "vitest";
import { CATALOG, catalogBlock } from "./catalog";
import {
  blockSubtitle,
  blockTint,
  chooseOrder,
  cycleTab,
  describeItem,
  emptyActions,
  iconKind,
  iconTitle,
  itemFromKey,
  itemKey,
  MAIN_BLOCKS,
  moveActive,
  PALETTE_TABS,
  type PaletteItem,
  parseRecent,
  pushRecent,
  RECENT_KEPT,
  recentItems,
  searchPalette,
  TINTS,
  tabSections,
} from "./palette";

const NONE = { assets: [], iconify: [] };
const titles = (query: string, sources = NONE, tab?: Parameters<typeof searchPalette>[2]) =>
  searchPalette(query, sources, tab).map((group) => [
    group.title,
    group.rows.map((row) => row.title),
  ]);

describe("the sections", () => {
  it("go round with Tab and ⇧Tab", () => {
    expect(PALETTE_TABS.map((tab) => tab.name)).toEqual([
      "Всё",
      "Блоки",
      "Диаграммы",
      "Компоненты",
      "Иконки",
    ]);
    expect(cycleTab("all", 1)).toBe("blocks");
    expect(cycleTab("icons", 1)).toBe("all");
    expect(cycleTab("all", -1)).toBe("icons");
  });

  it("«Всё»: the recent inserts, the eight main blocks with «все N →», the diagrams", () => {
    const recent = recentItems(["diagram:mindmap", "block:kafka"], []);
    const sections = tabSections("all", { recent, assets: [], agent: false });
    expect(sections.map((s) => s.title)).toEqual(["Недавние", "Блоки", "Диаграммы"]);
    const blocks = sections[1];
    expect(blocks?.items).toHaveLength(MAIN_BLOCKS.length + 1);
    expect(blocks?.items.map((item) => describeItem(item).title)).toEqual([
      "Сервис",
      "База данных",
      "Очередь",
      "Хранилище",
      "Балансировщик",
      "Сервер",
      "Пользователь",
      "Внешняя система",
      "Контейнер",
    ]);
    expect(blocks?.link).toEqual({ label: `все ${CATALOG.length} →`, tab: "blocks" });
    expect(sections[2]?.items.map((item) => describeItem(item).title)).toEqual([
      "Последовательность",
      "Карта мыслей",
      "Модель данных",
    ]);
    expect(sections[2]?.link?.item).toEqual({ kind: "import" });
    // No recent inserts: no section for them.
    expect(tabSections("all", { recent: [], assets: [], agent: false })[0]?.title).toBe("Блоки");
  });

  it("«Блоки»: every catalog group in order", () => {
    const sections = tabSections("blocks", { recent: [], assets: [], agent: false });
    expect(sections[0]?.title).toBe("Основные");
    expect(sections.flatMap((s) => s.items)).toHaveLength(CATALOG.length + 1);
  });

  it("«Диаграммы»: the cards, then other ways (asking the agent only when it is on)", () => {
    const words = (agent: boolean) =>
      tabSections("diagrams", { recent: [], assets: [], agent }).map((s) => [
        s.layout,
        s.items.map((item) => describeItem(item).title),
      ]);
    expect(words(true)).toEqual([
      ["cards", ["Последовательность", "Карта мыслей", "Модель данных"]],
      ["rows", ["Из текста", "Из выделения", "Попросить агента"]],
    ]);
    expect(words(false)[1]?.[1]).toEqual(["Из текста", "Из выделения"]);
  });

  it("«Иконки»: the project's icons and an upload; «Компоненты»: none yet", () => {
    const assets = [{ id: "a1", name: "logos:kafka.svg" }];
    const [icons] = tabSections("icons", { recent: [], assets, agent: false });
    expect(icons?.items).toEqual([
      { kind: "icon", asset: assets[0] },
      { kind: "upload", name: "" },
    ]);
    expect(tabSections("components", { recent: [], assets, agent: false })).toEqual([]);
  });

  it("the keyboard goes through what can be chosen, round", () => {
    const sections = tabSections("diagrams", { recent: [], assets: [], agent: true });
    const order = chooseOrder(sections);
    // «Из выделения» says how; it is not chosen.
    expect(order.map((item) => item.kind)).toEqual([
      "diagram",
      "diagram",
      "diagram",
      "import",
      "agent",
    ]);
    expect(moveActive(4, order.length, 1)).toBe(0);
    expect(moveActive(0, order.length, -1)).toBe(4);
    expect(moveActive(0, 0, 1)).toBe(0);
  });
});

describe("the search", () => {
  it("groups blocks, then icons, then diagrams", () => {
    const assets = [
      { id: "a1", name: "logos:postgresql.svg" },
      { id: "a2", name: "nginx.png" },
    ];
    const found = searchPalette("postgres", {
      assets,
      iconify: ["logos:postgresql", "devicon:postgresql-wordmark"],
      sets: { devicon: "Devicon" },
    });
    expect(found.map((group) => group.title)).toEqual(["Блоки", "Иконки"]);
    expect(found[0]?.rows[0]?.title).toBe("PostgreSQL");
    expect(found[0]?.rows[0]?.tag).toBe("блок");
    // The project's icon first; an Iconify icon already saved is not offered again.
    expect(found[1]?.rows.map((row) => [row.title, row.item.kind, row.tag])).toEqual([
      ["postgresql", "icon", "иконка"],
      ["postgresql-wordmark", "iconify", "иконка"],
    ]);
    expect(found[1]?.rows[1]?.subtitle).toBe("иконка для любого блока · Devicon");
  });

  it("finds diagrams by name and by alias", () => {
    expect(titles("карта")).toContainEqual(["Диаграммы", ["Карта мыслей"]]);
    expect(titles("sequence")).toContainEqual(["Диаграммы", ["Последовательность"]]);
    expect(titles("ddl")).toContainEqual(["Диаграммы", ["Модель данных"]]);
    const [diagram] = searchPalette("модель", NONE).filter((g) => g.title === "Диаграммы");
    expect(diagram?.rows[0]?.marks).toEqual([[0, 6]]);
    expect(diagram?.rows[0]?.tag).toBe("диаграмма");
  });

  it("marks what matched in a block's name and says what it brings", () => {
    const [blocks] = searchPalette("Postg", NONE);
    const row = blocks?.rows[0];
    expect(row?.marks).toEqual([[0, 5]]);
    expect(row?.subtitle).toBe("база данных · иконка и стиль из каталога");
    expect(row?.tint).toBe("#7fa0da");
    // Found by an alias: it is named.
    const [byAlias] = searchPalette("бд", NONE);
    expect(byAlias?.rows[0]?.title).toBe("База данных");
    expect(byAlias?.rows[0]?.subtitle).toBe("обычный блок · «бд»");
  });

  it("a section narrows the search to its own kind", () => {
    expect(titles("postgres", NONE, "blocks").map(([title]) => title)).toEqual(["Блоки"]);
    expect(titles("карта", NONE, "icons")).toEqual([]);
    expect(titles("postgres", NONE, "components")).toEqual([]);
    expect(titles("", NONE)).toEqual([]);
  });

  it("nothing found offers a plain block, the agent (when on) and an upload", () => {
    // (Vault is in the catalog: HashiCorp Vault.)
    expect(titles("vault")[0]).toEqual(["Блоки", ["Vault"]]);
    expect(titles("zephyr")).toEqual([]);
    const actions = emptyActions(" vault ", true);
    expect(actions.map((row) => [row.title, row.subtitle])).toEqual([
      ["Блок «vault»", "обычный блок — тип и иконку можно выбрать потом"],
      ["Спросить агента", "«добавь vault на схему»"],
      ["Загрузить иконку", "SVG или PNG — попадёт в «Иконки проекта»"],
    ]);
    expect(actions[0]?.item).toEqual({ kind: "named", name: "vault" });
    expect(emptyActions("vault", false).map((row) => row.title)).toEqual([
      "Блок «vault»",
      "Загрузить иконку",
    ]);
  });
});

describe("items", () => {
  const postgres = catalogBlock("postgresql");

  it("go by their keys (a drag's payload, a recent insert) and back", () => {
    const assets = [{ id: "a1", name: "kafka.svg" }];
    const items: PaletteItem[] = [
      { kind: "block", block: postgres as NonNullable<typeof postgres> },
      { kind: "diagram", diagram: "mindmap" },
      { kind: "icon", asset: { id: "a1", name: "kafka.svg" } },
      { kind: "iconify", icon: "logos:kafka" },
      { kind: "named", name: "vault" },
    ];
    for (const item of items) expect(itemFromKey(itemKey(item), assets)).toEqual(item);
    // Gone or unknown.
    expect(itemFromKey("icon:gone", assets)).toBeNull();
    expect(itemFromKey("block:nope", assets)).toBeNull();
    expect(itemFromKey("diagram:gantt", assets)).toBeNull();
    expect(itemFromKey("iconify:<script>", assets)).toBeNull();
  });

  it("are badged in their style preset's tone, a neutral one by default", () => {
    expect(blockTint(postgres as NonNullable<typeof postgres>)).toBe("#7fa0da");
    expect(blockTint(catalogBlock("service") as NonNullable<typeof postgres>)).toBe(TINTS.gray);
    expect(blockSubtitle(catalogBlock("router") as NonNullable<typeof postgres>)).toBe(
      "сеть и шлюзы",
    );
  });

  it("an icon's block takes the form its name suggests, else «Сервис»", () => {
    expect(iconTitle("logos:postgresql.svg")).toBe("postgresql");
    expect(iconTitle("Схема.png")).toBe("Схема");
    expect(iconKind("logos:postgresql.svg")).toBe("database");
    expect(iconKind("logos:kafka.svg")).toBe("queue");
    expect(iconKind("company-logo.png")).toBe("service");
  });
});

describe("recent inserts", () => {
  it("keep the newest first, once each, only what can be put in again", () => {
    let keys: string[] = [];
    keys = pushRecent(keys, "block:kafka");
    keys = pushRecent(keys, "diagram:sequence");
    keys = pushRecent(keys, "block:kafka");
    keys = pushRecent(keys, "named:vault");
    expect(keys).toEqual(["block:kafka", "diagram:sequence"]);
    for (let i = 0; i < 20; i++) keys = pushRecent(keys, `icon:${i}`);
    expect(keys).toHaveLength(RECENT_KEPT);
    expect(keys[0]).toBe("icon:19");
  });

  it("are read back safely and resolved (what is gone left out, four shown)", () => {
    expect(parseRecent("x")).toEqual([]);
    expect(parseRecent(["block:kafka", 3, null])).toEqual(["block:kafka"]);
    const items = recentItems(
      ["icon:gone", "block:kafka", "diagram:sequence", "block:redis", "block:nginx", "block:mysql"],
      [],
    );
    expect(items.map((item) => describeItem(item).title)).toEqual([
      "Kafka",
      "Последовательность",
      "Redis",
      "Nginx",
    ]);
  });
});

describe("project components", () => {
  const pg = { id: "c1", name: "Postgres кластер", form: "database" as const, tint: "#3b82f6" };
  const kafka = { id: "c2", name: "Kafka", form: "queue" as const, tint: TINTS.gray };
  const components = [pg, kafka];

  it("are listed in their tab; none: nothing", () => {
    expect(tabSections("components", { assets: [], recent: [], agent: false })).toEqual([]);
    const [section] = tabSections("components", {
      assets: [],
      recent: [],
      agent: false,
      components,
    });
    expect(section?.title).toBe("Компоненты проекта");
    expect(section?.items).toEqual([
      { kind: "component", component: pg },
      { kind: "component", component: kafka },
    ]);
  });

  it("come first in the search (spec 1.2–1.5), and alone in their tab", () => {
    const found = searchPalette("postgres", { ...NONE, components });
    expect(found.map((group) => group.title)).toEqual(["Компоненты проекта", "Блоки"]);
    expect(found[0]?.rows[0]).toMatchObject({
      title: "Postgres кластер",
      marks: [[0, 8]],
      subtitle: "компонент проекта · вставляется ссылкой",
      tag: "компонент",
      tint: "#3b82f6",
    });
    expect(titles("кластер", { ...NONE, components } as never, "components")).toEqual([
      ["Компоненты проекта", ["Postgres кластер"]],
    ]);
    expect(titles("postgres", NONE, "components")).toEqual([]);
  });

  it("go by their keys while they exist, and are remembered as recent", () => {
    const item: PaletteItem = { kind: "component", component: kafka };
    expect(itemFromKey(itemKey(item), [], components)).toEqual(item);
    expect(itemFromKey("component:gone", [], components)).toBeNull();
    expect(pushRecent([], "component:c2")).toEqual(["component:c2"]);
    expect(recentItems(["component:gone", "component:c2"], [], components)).toEqual([item]);
  });
});
