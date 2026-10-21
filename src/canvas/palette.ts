// The «+ Вставить» palette (pure): its sections and what each lists, the
// search over everything — catalog blocks, then icons (the project's, then
// Iconify's), then diagrams —, what it offers when nothing is found, the
// user's recent inserts and the keyboard over what is listed.
import {
  CATALOG,
  type CatalogBlock,
  type CatalogMatch,
  catalogBlock,
  catalogGroups,
  catalogMatch,
  foldText,
  searchCatalog,
} from "./catalog";
import { iconFitsShape, SHAPES, type ShapeId } from "./shapes";
import { BUILT_IN_PRESETS } from "./style";

export const PALETTE_TABS = [
  { id: "all", name: "Всё" },
  { id: "blocks", name: "Блоки" },
  { id: "diagrams", name: "Диаграммы" },
  { id: "components", name: "Компоненты" },
  { id: "icons", name: "Иконки" },
] as const;
export type PaletteTab = (typeof PALETTE_TABS)[number]["id"];

// Tab / ⇧Tab: the next or the previous section, round.
export function cycleTab(tab: PaletteTab, step: 1 | -1): PaletteTab {
  const at = PALETTE_TABS.findIndex((item) => item.id === tab);
  const next = (at + step + PALETTE_TABS.length) % PALETTE_TABS.length;
  return (PALETTE_TABS[next] as (typeof PALETTE_TABS)[number]).id;
}

// Where a palette item dragged onto the canvas is carried (its `itemKey`).
export const INSERT_DRAG_TYPE = "application/x-scribble-insert";

// --- what can be put in ---

// Badge colours: a style preset's middle tone (its border), shown at 16 % on
// the popover (`color-mix`), so it reads in both themes.
export const TINTS = {
  gray: "#a8a09b",
  blue: "#7fa0da",
  green: "#6fb08c",
  orange: "#e39a62",
  yellow: "#d2ae3c",
  purple: "#a28ae0",
} as const;

export const PALETTE_DIAGRAMS = [
  {
    id: "sequence",
    name: "Последовательность",
    // Under its name in «Всё», and on its card in «Диаграммы».
    hint: "участники и сообщения",
    card: "участники и сообщения",
    tint: TINTS.purple,
    aliases: ["sequence", "sequence diagram", "диаграмма последовательности", "сообщения", "uml"],
  },
  {
    id: "mindmap",
    name: "Карта мыслей",
    hint: "ветки от центра",
    card: "7 структур, своя у ветки",
    tint: TINTS.green,
    aliases: ["mindmap", "mind map", "майндмэп", "ментальная карта", "интеллект-карта", "ветки"],
  },
  {
    id: "datamodel",
    name: "Модель данных",
    hint: "таблицы и связи",
    card: "таблицы и связи колонок",
    tint: TINTS.orange,
    aliases: [
      "data model",
      "er",
      "erd",
      "er-диаграмма",
      "таблица",
      "таблицы",
      "table",
      "ddl",
      "схема данных",
      "database schema",
    ],
  },
] as const;
export type PaletteDiagram = (typeof PALETTE_DIAGRAMS)[number]["id"];

export function diagramInfo(id: PaletteDiagram): (typeof PALETTE_DIAGRAMS)[number] {
  return PALETTE_DIAGRAMS.find((d) => d.id === id) as (typeof PALETTE_DIAGRAMS)[number];
}

// A library image of the project.
export interface PaletteAsset {
  id: string;
  name: string;
}

// A component of the project (components.ts): put in as an instance.
export interface PaletteComponent {
  id: string;
  name: string;
  // Its master's form and border colour, for its badge.
  form: ShapeId;
  tint: string;
}

export type PaletteItem =
  | { kind: "component"; component: PaletteComponent }
  | { kind: "container" }
  // A catalog block: its form, style, name and icon.
  | { kind: "block"; block: CatalogBlock }
  // «Блок «vault»»: a plain block with that name.
  | { kind: "named"; name: string }
  | { kind: "diagram"; diagram: PaletteDiagram }
  // A block with an icon of the project's library, or of Iconify (saved to
  // the library first).
  | { kind: "icon"; asset: PaletteAsset }
  | { kind: "iconify"; icon: string }
  // Opens the agent's window.
  | { kind: "agent"; text: string }
  // Uploads an icon (SVG, PNG) to the library; a block `name` gets it.
  | { kind: "upload"; name: string }
  // Opens the diagram import (Mermaid, PlantUML, draw.io).
  | { kind: "import" }
  // «Из выделения»: a hint, nothing to choose.
  | { kind: "selection" };

export function itemKey(item: PaletteItem): string {
  switch (item.kind) {
    case "component":
      return `component:${item.component.id}`;
    case "container":
      return "container";
    case "block":
      return `block:${item.block.id}`;
    case "named":
      return `named:${item.name}`;
    case "diagram":
      return `diagram:${item.diagram}`;
    case "icon":
      return `icon:${item.asset.id}`;
    case "iconify":
      return `iconify:${item.icon}`;
    case "upload":
      return `upload:${item.name}`;
    default:
      return item.kind;
  }
}

// What a key stands for (a drag's payload, a recent insert); null when it
// is gone (an icon deleted from the library, a component deleted) or unknown.
export function itemFromKey(
  key: string,
  assets: readonly PaletteAsset[],
  components: readonly PaletteComponent[] = [],
): PaletteItem | null {
  const at = key.indexOf(":");
  const kind = at < 0 ? key : key.slice(0, at);
  const rest = at < 0 ? "" : key.slice(at + 1);
  switch (kind) {
    case "container":
      return { kind: "container" };
    case "component": {
      const component = components.find((entry) => entry.id === rest);
      return component ? { kind: "component", component } : null;
    }
    case "block": {
      const block = catalogBlock(rest);
      return block ? { kind: "block", block } : null;
    }
    case "named":
      return rest.trim() ? { kind: "named", name: rest.trim() } : null;
    case "diagram":
      return PALETTE_DIAGRAMS.some((d) => d.id === rest)
        ? { kind: "diagram", diagram: rest as PaletteDiagram }
        : null;
    case "icon": {
      const asset = assets.find((a) => a.id === rest);
      return asset ? { kind: "icon", asset } : null;
    }
    case "iconify":
      return /^[\w-]+:[\w-]+$/.test(rest) ? { kind: "iconify", icon: rest } : null;
    default:
      return null;
  }
}

// Whether an item can be chosen (and gets the highlight).
export const choosable = (item: PaletteItem) => item.kind !== "selection";

// --- blocks ---

// «Всё»: the main generic blocks.
export const MAIN_BLOCKS = [
  "service",
  "database",
  "queue",
  "storage",
  "balancer",
  "server",
  "user",
  "external",
] as const;

export function mainBlocks(): CatalogBlock[] {
  return MAIN_BLOCKS.map((id) => catalogBlock(id) as CatalogBlock);
}

// A block's badge colour: its style preset's border (a neutral one for the
// default style).
export function blockTint(block: CatalogBlock): string {
  const preset = block.preset ? BUILT_IN_PRESETS.find((p) => p.id === block.preset) : undefined;
  const color = preset?.style.strokeColor;
  return color && preset?.id !== "solid-default" ? color : TINTS.gray;
}

// Under a block's name: what it is and what it brings («база данных · иконка
// и стиль из каталога»); a generic block's group («обычный блок» for the main
// ones); the alias it was found by, when not by its name.
export function blockSubtitle(block: CatalogBlock, alias?: string): string {
  let words: string;
  if (block.generic) {
    words = block.group === "Основные" ? "обычный блок" : block.group.toLowerCase();
  } else {
    const brings =
      block.icon && block.preset
        ? "иконка и стиль из каталога"
        : block.icon
          ? "иконка из каталога"
          : "стиль из каталога";
    words = `${block.subtitle ?? block.group.toLowerCase()} · ${brings}`;
  }
  return alias ? `${words} · «${alias}»` : words;
}

// --- icons ---

// The words of a library image's name: no extension, no Iconify set
// («logos:postgresql.svg» → «postgresql»).
export function iconTitle(name: string): string {
  const base = name.replace(/\.(svg|png)$/i, "");
  const colon = base.indexOf(":");
  return colon >= 0 ? base.slice(colon + 1) : base;
}

// The form of a block made for an icon: the catalog block its name stands
// for, else a library form whose words it has, else «Сервис».
export function iconKind(name: string): ShapeId {
  const words = iconTitle(name).replace(/[-_]+/g, " ");
  const block = catalogMatch(words);
  if (block) return block.kind;
  return (
    SHAPES.find((shape) => shape.category !== "basic" && iconFitsShape(words, shape))?.id ??
    "service"
  );
}

// --- rows (search results and actions) ---

type Marks = [number, number][];

// An item's words where it is listed: its name, what it is or does, the
// kind word on the right.
export function describeItem(item: PaletteItem): { title: string; subtitle: string; tag: string } {
  switch (item.kind) {
    case "component":
      return {
        title: item.component.name,
        subtitle: "компонент проекта · вставляется ссылкой",
        tag: "компонент",
      };
    case "container":
      return { title: "Контейнер", subtitle: "нарисуйте рамку вокруг блоков", tag: "контейнер" };
    case "block":
      return { title: item.block.name, subtitle: blockSubtitle(item.block), tag: "блок" };
    case "named":
      return {
        title: `Блок «${item.name}»`,
        subtitle: "обычный блок — тип и иконку можно выбрать потом",
        tag: "блок",
      };
    case "diagram": {
      const info = diagramInfo(item.diagram);
      return { title: info.name, subtitle: info.hint, tag: "диаграмма" };
    }
    case "icon":
      return { title: iconTitle(item.asset.name), subtitle: "иконка проекта", tag: "иконка" };
    case "iconify":
      return {
        title: iconTitle(item.icon),
        subtitle: "иконка для любого блока",
        tag: "иконка",
      };
    case "agent":
      return { title: "Попросить агента", subtitle: `«${item.text}»`, tag: "" };
    case "upload":
      return {
        title: "Загрузить иконку",
        subtitle: "SVG или PNG — попадёт в «Иконки проекта»",
        tag: "",
      };
    case "import":
      return {
        title: "Из текста",
        subtitle: "Mermaid, PlantUML, DDL — или просто Ctrl V",
        tag: "",
      };
    case "selection":
      return {
        title: "Из выделения",
        subtitle: "выделите блоки → «Превратить в…» в мини-панели",
        tag: "",
      };
  }
}

export interface PaletteRow {
  key: string;
  item: PaletteItem;
  title: string;
  // Character ranges of the title set in bold.
  marks: Marks;
  subtitle: string;
  // On the right: «блок», «иконка», «диаграмма».
  tag: string;
  tint: string;
}

export interface ResultGroup {
  title: "Компоненты проекта" | "Блоки" | "Иконки" | "Диаграммы";
  rows: PaletteRow[];
}

export function blockRow(match: CatalogMatch): PaletteRow {
  const item: PaletteItem = { kind: "block", block: match.block };
  return {
    key: itemKey(item),
    item,
    title: match.block.name,
    marks: match.marks,
    subtitle: blockSubtitle(match.block, match.alias),
    tag: "блок",
    tint: blockTint(match.block),
  };
}

// Where `query` (folded) is in `title`: the start of a word first, else
// anywhere; null when it is not.
function titleMarks(title: string, query: string): Marks | null {
  const q = foldText(query);
  if (!q) return null;
  const folded = foldText(title);
  // foldText keeps the length for one-line titles (lower case, ё → е).
  const words = [...folded.matchAll(/[\p{L}\p{N}]+/gu)];
  const word = words.find((w) => folded.startsWith(q, w.index ?? 0));
  const at = word ? (word.index ?? 0) : folded.indexOf(q);
  return at >= 0 ? [[at, at + q.length]] : null;
}

export function componentRow(component: PaletteComponent, marks: Marks = []): PaletteRow {
  const item: PaletteItem = { kind: "component", component };
  return { key: itemKey(item), item, ...describeItem(item), marks, tint: component.tint };
}

export function iconRow(asset: PaletteAsset, marks: Marks = []): PaletteRow {
  const item: PaletteItem = { kind: "icon", asset };
  return {
    key: itemKey(item),
    item,
    title: iconTitle(asset.name),
    marks,
    subtitle: "иконка проекта · для любого блока",
    tag: "иконка",
    tint: TINTS.gray,
  };
}

export function iconifyRow(icon: string, set?: string): PaletteRow {
  const item: PaletteItem = { kind: "iconify", icon };
  const [prefix = "", name = ""] = icon.split(":");
  return {
    key: itemKey(item),
    item,
    title: name,
    marks: [],
    subtitle: `иконка для любого блока · ${set ?? prefix}`,
    tag: "иконка",
    tint: TINTS.gray,
  };
}

export function diagramRow(id: PaletteDiagram, marks: Marks = []): PaletteRow {
  const info = diagramInfo(id);
  const item: PaletteItem = { kind: "diagram", diagram: id };
  return {
    key: itemKey(item),
    item,
    title: info.name,
    marks,
    subtitle: info.hint,
    tag: "диаграмма",
    tint: info.tint,
  };
}

// At most this many rows a group in the results.
export const GROUP_ROWS = 6;

export interface SearchSources {
  // The project's components.
  components?: readonly PaletteComponent[];
  // The project's library.
  assets: readonly PaletteAsset[];
  // Iconify's icons for the query ("prefix:name"), best first, and their
  // sets' names.
  iconify: readonly string[];
  sets?: Readonly<Record<string, string>>;
}

// What a query finds, grouped (spec 1.2–1.5): the project's components by
// name, catalog blocks, icons (the project's by name, then Iconify's not
// saved to it yet), diagrams by name or alias. `tab` narrows it to its own
// kind («Всё»: everything).
export function searchPalette(
  query: string,
  sources: SearchSources,
  tab: PaletteTab = "all",
): ResultGroup[] {
  const q = foldText(query);
  if (!q) return [];
  const groups: ResultGroup[] = [];
  if (tab === "all" || tab === "components") {
    const rows = (sources.components ?? [])
      .flatMap((component) => {
        const marks = titleMarks(component.name, q);
        return marks ? [componentRow(component, marks)] : [];
      })
      .slice(0, GROUP_ROWS);
    if (rows.length > 0) groups.push({ title: "Компоненты проекта", rows });
  }
  if (tab === "all" || tab === "blocks") {
    const rows = searchCatalog(query, GROUP_ROWS).map(blockRow);
    if ("контейнер container".includes(q)) {
      const item: PaletteItem = { kind: "container" };
      rows.unshift({
        key: "container",
        item,
        ...describeItem(item),
        marks: [],
        tint: TINTS.purple,
      });
    }
    if (rows.length > 0) groups.push({ title: "Блоки", rows });
  }
  if (tab === "all" || tab === "icons") {
    const own = sources.assets.flatMap((asset) => {
      const marks = titleMarks(iconTitle(asset.name), q);
      return marks ? [iconRow(asset, marks)] : [];
    });
    const saved = new Set(sources.assets.map((asset) => asset.name.replace(/\.svg$/i, "")));
    const found = sources.iconify
      .filter((icon) => !saved.has(icon))
      .map((icon) => iconifyRow(icon, sources.sets?.[icon.split(":")[0] ?? ""]));
    const rows = [...own, ...found].slice(0, GROUP_ROWS);
    if (rows.length > 0) groups.push({ title: "Иконки", rows });
  }
  if (tab === "all" || tab === "diagrams") {
    const rows = PALETTE_DIAGRAMS.flatMap((diagram) => {
      const marks = titleMarks(diagram.name, q);
      if (marks) return [diagramRow(diagram.id, marks)];
      const alias = q.length > 1 && diagram.aliases.some((a) => foldText(a).startsWith(q));
      return alias ? [diagramRow(diagram.id)] : [];
    });
    if (rows.length > 0) groups.push({ title: "Диаграммы", rows });
  }
  return groups;
}

// Nothing found («Можно так»): a plain block with that name, asking the agent
// (when it is on) and uploading an icon.
export function emptyActions(query: string, agent: boolean): PaletteRow[] {
  const name = query.trim();
  const named: PaletteItem = { kind: "named", name };
  const ask: PaletteItem = { kind: "agent", text: `добавь ${name} на схему` };
  const upload: PaletteItem = { kind: "upload", name };
  return [
    {
      key: itemKey(named),
      item: named,
      title: `Блок «${name}»`,
      marks: [],
      subtitle: "обычный блок — тип и иконку можно выбрать потом",
      tag: "",
      tint: TINTS.gray,
    },
    ...(agent
      ? [
          {
            key: itemKey(ask),
            item: ask,
            title: "Спросить агента",
            marks: [],
            subtitle: `«${ask.text}»`,
            tag: "",
            tint: TINTS.purple,
          },
        ]
      : []),
    {
      key: itemKey(upload),
      item: upload,
      title: "Загрузить иконку",
      marks: [],
      subtitle: "SVG или PNG — попадёт в «Иконки проекта»",
      tag: "",
      tint: TINTS.gray,
    },
  ];
}

// --- sections (no query) ---

export interface PaletteSection {
  id: string;
  title: string;
  // A grid of tiles (a glyph over the name), of chips (a badge beside the
  // name: recent inserts, the main blocks), rows, the diagrams' cards.
  layout: "tiles" | "chips" | "rows" | "cards";
  items: PaletteItem[];
  // A link on the heading: «все 90 →» (the «Блоки» tab), «из текста
  // Mermaid →» (the import).
  link?: { label: string; tab?: PaletteTab; item?: PaletteItem };
}

export interface SectionSources {
  components?: readonly PaletteComponent[];
  // Recent inserts, resolved (`recentItems`).
  recent: readonly PaletteItem[];
  assets: readonly PaletteAsset[];
  agent: boolean;
}

// What a section shows before anything is typed.
export function tabSections(tab: PaletteTab, sources: SectionSources): PaletteSection[] {
  const diagrams = PALETTE_DIAGRAMS.map((d): PaletteItem => ({ kind: "diagram", diagram: d.id }));
  switch (tab) {
    case "all":
      return [
        ...(sources.recent.length > 0
          ? [
              {
                id: "recent",
                title: "Недавние",
                layout: "chips" as const,
                items: sources.recent.slice(0, RECENT_SHOWN),
              },
            ]
          : []),
        {
          id: "blocks",
          title: "Блоки",
          layout: "chips",
          items: [
            ...mainBlocks().map((block): PaletteItem => ({ kind: "block", block })),
            { kind: "container" },
          ],
          link: { label: `все ${CATALOG.length} →`, tab: "blocks" },
        },
        {
          id: "diagrams",
          title: "Диаграммы",
          layout: "rows",
          items: diagrams,
          link: { label: "из текста Mermaid →", item: { kind: "import" } },
        },
      ];
    case "blocks":
      return catalogGroups().map((group) => ({
        id: group.name,
        title: group.name,
        layout: "tiles",
        items: [
          ...group.blocks.map((block): PaletteItem => ({ kind: "block", block })),
          ...(group.name === "Основные" ? [{ kind: "container" as const }] : []),
        ],
      }));
    case "diagrams":
      return [
        { id: "diagrams", title: "", layout: "cards", items: diagrams },
        {
          id: "ways",
          title: "Ещё способы",
          layout: "rows",
          items: [
            { kind: "import" },
            { kind: "selection" },
            ...(sources.agent
              ? [{ kind: "agent" as const, text: "нарисуй последовательность оплаты" }]
              : []),
          ],
        },
      ];
    case "components":
      return sources.components?.length
        ? [
            {
              id: "components",
              title: "Компоненты проекта",
              layout: "rows",
              items: sources.components.map(
                (component): PaletteItem => ({ kind: "component", component }),
              ),
            },
          ]
        : [];
    case "icons":
      return [
        {
          id: "icons",
          title: "Иконки проекта",
          layout: "tiles",
          items: [
            ...sources.assets.map((asset): PaletteItem => ({ kind: "icon", asset })),
            { kind: "upload", name: "" },
          ],
        },
      ];
    default:
      return [];
  }
}

// What the keyboard goes through, in order.
export function chooseOrder(sections: readonly PaletteSection[]): PaletteItem[] {
  return sections.flatMap((section) => section.items).filter(choosable);
}

// ↑ / ↓ over `count` items, round; 0 when there are none.
export function moveActive(active: number, count: number, step: 1 | -1): number {
  return count > 0 ? (active + step + count) % count : 0;
}

// --- recent inserts (this user, this browser) ---

export const RECENT_SHOWN = 4;
export const RECENT_KEPT = 8;

// What was inserted last, newest first, no repeats. Only what can be put in
// again from its key: blocks, diagrams, icons, components.
export function pushRecent(keys: readonly string[], key: string): string[] {
  if (key !== "container" && !/^(block|diagram|icon|iconify|component):/.test(key))
    return [...keys];
  return [key, ...keys.filter((other) => other !== key)].slice(0, RECENT_KEPT);
}

export function parseRecent(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((key): key is string => typeof key === "string").slice(0, RECENT_KEPT)
    : [];
}

export function recentItems(
  keys: readonly string[],
  assets: readonly PaletteAsset[],
  components: readonly PaletteComponent[] = [],
): PaletteItem[] {
  return keys
    .map((key) => itemFromKey(key, assets, components))
    .filter((item): item is PaletteItem => item !== null)
    .slice(0, RECENT_SHOWN);
}
