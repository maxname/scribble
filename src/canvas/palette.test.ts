import { describe, expect, it } from "vitest";
import { CATALOG, catalogBlock } from "./catalog";
import {
  blockSubtitle,
  blockTint,
  chipSubtitle,
  chooseOrder,
  cycleTab,
  describeItem,
  emptyActions,
  ICONIFY_BESIDE,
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
  TEMPLATES_SHOWN,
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

  it("«Всё»: the recent inserts, the eight main blocks with «все N →», the diagrams, the container", () => {
    const recent = recentItems(["diagram:mindmap", "block:queue"], []);
    const sections = tabSections("all", { recent, assets: [], agent: false });
    expect(sections.map((s) => [s.title, s.layout, s.columns])).toEqual([
      ["Недавние", "chips", 4],
      ["Блоки", "tiles", 4],
      ["Диаграммы", "chips", 3],
      ["Контейнер", "chips", 1],
    ]);
    const blocks = sections[1];
    expect(blocks?.items).toHaveLength(MAIN_BLOCKS.length);
    expect(blocks?.items.map((item) => describeItem(item).title)).toEqual([
      "Сервис",
      "База данных",
      "Очередь",
      "Хранилище",
      "Балансировщик",
      "Сервер",
      "Пользователь",
      "Внешняя система",
    ]);
    expect(blocks?.link).toEqual({ label: `все ${CATALOG.length} →`, tab: "blocks" });
    expect(sections[2]?.items.map((item) => describeItem(item).title)).toEqual([
      "Последовательность",
      "Карта мыслей",
      "Модель данных",
    ]);
    expect(sections[2]?.link?.item).toEqual({ kind: "import" });
    // Under a chip: a recent insert's kind, a diagram's hint, the container's settings.
    expect(sections[0]?.items.map((item) => chipSubtitle(item, "recent"))).toEqual([
      "диаграмма",
      "блок",
    ]);
    expect(chipSubtitle({ kind: "diagram", diagram: "sequence" }, "diagrams")).toBe(
      "участники и сообщения",
    );
    expect(sections[3]?.items.map((item) => chipSubtitle(item, "container"))).toEqual([
      "для блоков; зона, шифрование, ряды и тримап — в свойствах",
    ]);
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

  it("«Диаграммы»: the project's templates after them, the first six, by their kind", () => {
    const templates = Array.from({ length: 8 }, (_, i) => ({
      ...PAYMENT,
      id: `t${i}`,
      name: `Сценарий ${i}`,
    }));
    const sections = tabSections("diagrams", { recent: [], assets: [], agent: false, templates });
    const last = sections.at(-1);
    expect([last?.title, last?.layout, last?.columns]).toEqual(["Шаблоны проекта", "chips", 3]);
    expect(last?.items).toHaveLength(TEMPLATES_SHOWN);
    expect(last?.items[0] && chipSubtitle(last.items[0], "templates")).toBe("последовательность");
    expect(last?.items[0] && describeItem(last.items[0])).toEqual({
      title: "Сценарий 0",
      subtitle: "последовательность · 4 участника",
      tag: "шаблон",
    });
    expect(tabSections("diagrams", { recent: [], assets: [], agent: false }).at(-1)?.title).toBe(
      "Ещё способы",
    );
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

const PAYMENT = {
  page: "p1",
  id: "seq",
  kind: "sequence" as const,
  name: "Репликация Postgres",
  count: 4,
};

describe("the search", () => {
  it("groups components, blocks, icons, then templates (spec 1.3)", () => {
    const found = searchPalette("баз", {
      components: [{ id: "c1", name: "База клиентов", form: "database", tint: "#336791" }],
      assets: [{ id: "a1", name: "База.svg" }],
      iconify: [],
      templates: [
        { ...PAYMENT, name: "Репликация базы" },
        { ...PAYMENT, id: "map", kind: "mindmap", name: "Карта работ" },
      ],
    });
    expect(found.map((group) => group.title)).toEqual([
      "Компоненты проекта",
      "Блоки",
      "Иконки",
      "Шаблоны",
    ]);
    const template = found[3]?.rows[0];
    expect([template?.title, template?.subtitle, template?.tag, template?.marks]).toEqual([
      "Репликация базы",
      "последовательность · 4 участника",
      "шаблон",
      [[11, 14]],
    ]);
    expect(found[3]?.rows).toHaveLength(1);
  });

  it("lists a few of Iconify's icons beside other results, one per name", () => {
    const iconify = [
      "logos:postgresql",
      "devicon:postgresql",
      "skill-icons:postgresql-dark",
      "devicon:postgresql-wordmark",
      "simple-icons:postgresql",
    ];
    const beside = searchPalette("postgres", {
      assets: [],
      iconify,
      templates: [{ ...PAYMENT, name: "Postgres" }],
    });
    const icons = beside.find((group) => group.title === "Иконки");
    expect(icons?.rows.map((row) => row.item)).toEqual([
      { kind: "iconify", icon: "logos:postgresql" },
      { kind: "iconify", icon: "skill-icons:postgresql-dark" },
    ]);
    expect(icons?.rows).toHaveLength(ICONIFY_BESIDE);
    expect(icons?.rows[0]?.marks).toEqual([[0, 8]]);
    // Alone (nothing else found): up to a group's rows.
    const alone = searchPalette("postgresql-d", { assets: [], iconify }, "icons");
    expect(alone[0]?.rows.length).toBeGreaterThan(ICONIFY_BESIDE);
  });

  it("finds no technology blocks: «postgres» gives icons only", () => {
    const assets = [
      { id: "a1", name: "logos:postgresql.svg" },
      { id: "a2", name: "nginx.png" },
    ];
    const found = searchPalette("postgres", {
      assets,
      iconify: ["logos:postgresql", "devicon:postgresql-wordmark"],
      sets: { devicon: "Devicon" },
    });
    expect(found.map((group) => group.title)).toEqual(["Иконки"]);
    expect(titles("greenplum", NONE)).toEqual([]);
    expect(titles("kafka", NONE, "blocks")).toEqual([]);
    // The project's icon first; an Iconify icon already saved is not offered again.
    expect(found[0]?.rows.map((row) => [row.title, row.item.kind, row.tag])).toEqual([
      ["postgresql", "icon", "иконка"],
      ["postgresql-wordmark", "iconify", "иконка"],
    ]);
    expect(found[0]?.rows[1]?.subtitle).toBe("иконка для любого блока · Devicon");
  });

  it("finds diagrams by name and by alias", () => {
    expect(titles("карта")).toContainEqual(["Шаблоны", ["Карта мыслей"]]);
    expect(titles("sequence")).toContainEqual(["Шаблоны", ["Последовательность"]]);
    expect(titles("ddl")).toContainEqual(["Шаблоны", ["Модель данных"]]);
    const [diagram] = searchPalette("модель", NONE).filter((g) => g.title === "Шаблоны");
    expect(diagram?.rows[0]?.marks).toEqual([[0, 6]]);
    expect(diagram?.rows[0]?.tag).toBe("диаграмма");
  });

  it("marks what matched in a block's name and says what it is", () => {
    const [blocks] = searchPalette("Серв", NONE);
    const row = blocks?.rows[0];
    expect(row?.title).toBe("Сервис");
    expect(row?.tag).toBe("блок");
    expect(row?.marks).toEqual([[0, 4]]);
    expect(row?.subtitle).toBe("обычный блок");
    expect(row?.tint).toBe(TINTS.blue);
    // Found by an alias: it is named.
    const [byAlias] = searchPalette("бд", NONE);
    expect(byAlias?.rows[0]?.title).toBe("База данных");
    expect(byAlias?.rows[0]?.subtitle).toBe("обычный блок · «бд»");
  });

  it("a section narrows the search to its own kind", () => {
    expect(titles("сервис", NONE, "blocks").map(([title]) => title)).toEqual(["Блоки"]);
    expect(titles("карта", NONE, "icons")).toEqual([]);
    expect(titles("postgres", NONE, "components")).toEqual([]);
    expect(titles("", NONE)).toEqual([]);
  });

  it("nothing found offers a plain block, the agent (when on) and an upload", () => {
    expect(titles("vault")).toEqual([]);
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
  const block = (id: string) => catalogBlock(id) as NonNullable<ReturnType<typeof catalogBlock>>;

  it("go by their keys (a drag's payload, a recent insert) and back", () => {
    const assets = [{ id: "a1", name: "kafka.svg" }];
    const items: PaletteItem[] = [
      { kind: "block", block: block("database") },
      { kind: "diagram", diagram: "mindmap" },
      { kind: "icon", asset: { id: "a1", name: "kafka.svg" } },
      { kind: "iconify", icon: "logos:kafka" },
      { kind: "named", name: "vault" },
    ];
    for (const item of items) expect(itemFromKey(itemKey(item), assets)).toEqual(item);
    // Gone or unknown.
    expect(itemFromKey("icon:gone", assets)).toBeNull();
    expect(itemFromKey("block:nope", assets)).toBeNull();
    // A technology the catalog once had.
    expect(itemFromKey("block:postgresql", assets)).toBeNull();
    expect(itemFromKey("diagram:gantt", assets)).toBeNull();
    expect(itemFromKey("iconify:<script>", assets)).toBeNull();
  });

  it("are badged in their style preset's tone, a neutral one by default", () => {
    // Infrastructure blue, people and «Внешняя система» neutral, a flowchart
    // step in its tone.
    expect(blockTint(block("service"))).toBe(TINTS.blue);
    expect(blockTint(block("user"))).toBe(TINTS.gray);
    expect(blockTint(block("external"))).toBe(TINTS.gray);
    expect(blockTint(block("process"))).toBe(TINTS.blue);
    expect(blockTint(block("decision"))).toBe(TINTS.yellow);
    expect(blockSubtitle(block("router"))).toBe("сеть");
    expect(blockSubtitle(block("database"))).toBe("обычный блок");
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
    keys = pushRecent(keys, "block:queue");
    keys = pushRecent(keys, "diagram:sequence");
    keys = pushRecent(keys, "block:queue");
    keys = pushRecent(keys, "named:vault");
    expect(keys).toEqual(["block:queue", "diagram:sequence"]);
    for (let i = 0; i < 20; i++) keys = pushRecent(keys, `icon:${i}`);
    expect(keys).toHaveLength(RECENT_KEPT);
    expect(keys[0]).toBe("icon:19");
  });

  it("are read back safely and resolved (what is gone left out, four shown)", () => {
    expect(parseRecent("x")).toEqual([]);
    expect(parseRecent(["block:queue", 3, null])).toEqual(["block:queue"]);
    // The technologies the catalog once listed are dropped when read.
    expect(parseRecent(["block:kafka", "block:cache", "diagram:sequence"])).toEqual([
      "block:cache",
      "diagram:sequence",
    ]);
    const items = recentItems(
      ["icon:gone", "block:queue", "diagram:sequence", "block:cache", "block:server", "block:user"],
      [],
    );
    expect(items.map((item) => describeItem(item).title)).toEqual([
      "Очередь",
      "Последовательность",
      "Кэш",
      "Сервер",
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
    expect(found.map((group) => group.title)).toEqual(["Компоненты проекта"]);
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
