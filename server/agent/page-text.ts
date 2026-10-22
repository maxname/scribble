import { CONTAINER_COLORS, isContainerZone, ZONE_NAMES } from "../../shared/containers.ts";
import { parseErModel, toErDdl } from "../../shared/er-model.ts";
import type { ProjectPageBlocks } from "../../shared/page-blocks.ts";
import type { RawNode } from "../../shared/preview.ts";

// The open page as text for the agent: frames (sheets, always on the page)
// with their containers and blocks nested under what holds them, then the
// connections between blocks, the groups and what is selected. Ids are kept
// so the agent can name elements back (@[id]).

// More than this many elements are summarized by a count.
export const MAX_DESCRIBED_NODES = 1500;
const MAX_LABEL = 160;

const TYPE_NAMES: Record<string, string> = {
  frame: "фрейм",
  rect: "прямоугольник",
  ellipse: "эллипс",
  triangle: "треугольник",
  shape: "фигура",
  text: "текст (надпись без рамки, к нему не ведут линии)",
  sticker: "стикер (заметка поверх схемы, не печатается)",
  sequence: "диаграмма последовательности",
  mindmap: "карта мыслей",
  datamodel: "модель данных",
  container: "контейнер",
  steps: "описание шагов",
  callout: "выноска",
};

// Short names for a sequence diagram's participants, as the editor writes
// them in Mermaid (src/canvas/sequence-text.ts `aliases` — keep in step).
function aliases(names: readonly string[]): string[] {
  const taken = new Set<string>();
  return names.map((full) => {
    const name = full.trim();
    let alias = /^[\p{L}_][\p{L}\p{N}_]*$/u.test(name)
      ? name
      : name
          .split(/[^\p{L}\p{N}]+/u)
          .filter(Boolean)
          .map((word) => word[0]?.toUpperCase())
          .join("") || "P";
    if (!/^[\p{L}_]/u.test(alias)) alias = `P${alias}`;
    let unique = alias;
    for (let n = 2; taken.has(unique.toLowerCase()); n++) unique = `${alias}${n}`;
    taken.add(unique.toLowerCase());
    return unique;
  });
}

const ARROWS: Record<string, string> = { sync: "->>", reply: "-->>", async: "-)" };

// A sequence diagram's scenario as Mermaid (the agent edits it as text).
function sequenceText(value: unknown): string[] {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const people = (Array.isArray(raw.participants) ? raw.participants : []) as Record<
    string,
    unknown
  >[];
  const names = aliases(people.map((p) => str(p.name)));
  const alias = new Map(people.map((p, i) => [str(p.id), names[i] as string]));
  const out = ["sequenceDiagram"];
  if (raw.numbered !== false) out.push("  autonumber");
  people.forEach((p, i) => {
    const name = names[i] as string;
    const keyword = p.kind === "actor" ? "actor" : "participant";
    out.push(
      name === str(p.name) ? `  ${keyword} ${name}` : `  ${keyword} ${name} as ${str(p.name)}`,
    );
  });
  let depth = 1;
  for (const item of (Array.isArray(raw.items) ? raw.items : []) as Record<string, unknown>[]) {
    const pad = "  ".repeat(depth);
    if (item.type === "message") {
      out.push(
        `${pad}${alias.get(str(item.from))}${ARROWS[str(item.kind)] ?? "->>"}${alias.get(str(item.to))}: ${str(item.text)}`,
      );
    } else if (item.type === "note")
      out.push(`${pad}Note over ${alias.get(str(item.over))}: ${str(item.text)}`);
    else if (item.type === "divider") out.push(`${pad}%% == ${str(item.text)} ==`);
    else if (item.type === "start") {
      out.push(`${pad}${str(item.op)} ${str(item.text)}`.trimEnd());
      depth++;
    } else if (item.type === "else")
      out.push(`${"  ".repeat(depth - 1)}else ${str(item.text)}`.trimEnd());
    else if (item.type === "end") {
      depth = Math.max(1, depth - 1);
      out.push(`${"  ".repeat(depth)}end`);
    }
  }
  return out;
}

// A block of another page, looked up in the project's block index
// (shared/page-blocks.ts): its name and its page's (null: not there).
export type BlockElsewhere = (page: string, block: string) => { name: string; page: string } | null;

// The lookup over a project's block index (none when it lists no page).
export function blockElsewhere(index: readonly ProjectPageBlocks[]): BlockElsewhere | undefined {
  if (index.length === 0) return undefined;
  const pages = new Map(index.map((page) => [page.id, page]));
  return (pageId, blockId) => {
    const page = pages.get(pageId);
    const block = page?.blocks.find((candidate) => candidate.id === blockId);
    return page && block ? { name: block.name || "без имени", page: page.name } : null;
  };
}

// The participants standing for blocks of other pages: «участник «A» → блок
// «X» на странице «Y»», or that the link is lost.
function crossPageParticipants(value: unknown, elsewhere?: BlockElsewhere): string[] {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const people = (Array.isArray(raw.participants) ? raw.participants : []) as Record<
    string,
    unknown
  >[];
  return people.flatMap((p) => {
    const page = str(p.refPage);
    const block = str(p.ref);
    if (!page || !block || !elsewhere) return [];
    const found = elsewhere(page, block);
    return found
      ? [`участник «${str(p.name)}» → блок «${found.name}» на странице «${found.page}»`]
      : [`участник «${str(p.name)}» → блок другой страницы (связь потеряна)`];
  });
}

// A mind map as its outline.
function mindmapText(value: unknown): string[] {
  const raw = (typeof value === "object" && value !== null ? value : {}) as { root?: unknown };
  const out: string[] = [];
  const walk = (node: unknown, depth: number) => {
    if (typeof node !== "object" || node === null || out.length > 400) return;
    const n = node as Record<string, unknown>;
    out.push(
      depth === 0
        ? `# ${str(n.text)}`
        : `${"  ".repeat(depth - 1)}- ${n.done ? "[x] " : ""}${str(n.text)}`,
    );
    for (const child of Array.isArray(n.children) ? n.children : []) walk(child, depth + 1);
  };
  walk(raw.root, 0);
  return out;
}

// A data model as the SQL its card shows (shared/er-model.ts `toErDdl`):
// tables, keys, and what keys cannot say — relations without a key column,
// many-to-many ones — as «-- Связь:» lines, so a model the agent writes back
// keeps them. At most MAX_MODEL_LINES lines: past them the agent is told the
// model is too big to be rewritten whole.
export const MAX_MODEL_LINES = 400;
export function dataModelText(value: unknown): string[] {
  const lines = toErDdl(parseErModel(value, () => ({})))
    .text.replace(/\n+$/, "")
    .split("\n");
  if (lines.length === 1 && lines[0] === "") return ["-- Пустая модель: таблиц нет."];
  if (lines.length <= MAX_MODEL_LINES) return lines;
  return [
    ...lines.slice(0, MAX_MODEL_LINES),
    `-- …и ещё ${lines.length - MAX_MODEL_LINES} строк: модель слишком большая, чтобы переписать её целиком.`,
  ];
}

const str = (value: unknown) => (typeof value === "string" ? value : "");
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

function label(node: RawNode, max = MAX_LABEL): string {
  const text = str(node.text).replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text.length > max ? `«${text.slice(0, max)}…»` : `«${text}»`;
}

// Line ends repeat their block's name only briefly (the block's own line has it).
const END_LABEL = 32;

function colour(value: unknown): string {
  const text = str(value);
  return text === "ink" ? "чёрный" : text === "paper" ? "белый" : text;
}

// A node's line: its id, type, words and box, how it looks, and `extra`
// (what it is in the page's structure: a container's settings, a bundle).
function shapeLine(node: RawNode, alias: (id: string) => string, extra: string[] = []): string {
  const kind = node.type === "shape" && str(node.kind) ? ` ${str(node.kind)}` : "";
  const parts = [
    `${alias(String(node.id))} · ${TYPE_NAMES[str(node.type)] ?? str(node.type)}${kind}`,
    label(node),
    `(${Math.round(num(node.x))}, ${Math.round(num(node.y))}, ${Math.round(num(node.width))}×${Math.round(num(node.height))})`,
  ];
  // A text is words alone: their size and weight.
  if (node.type === "text") {
    parts.push(`${Math.round(num(node.fontSize)) || 14} px`);
    if (node.bold === true) parts.push("жирный");
  }
  // A container's look is its settings (in `extra`), not its style.
  if (node.type !== "container" && node.type !== "text") {
    const fillStyle = str(node.fillStyle);
    if (fillStyle && fillStyle !== "none") parts.push(`заливка ${colour(node.fillColor)}`);
    if (node.strokeStyle === "none") parts.push("без границы");
    else if (node.strokeColor && node.strokeColor !== "ink")
      parts.push(`граница ${colour(node.strokeColor)}`);
  }
  if (Array.isArray(node.icons) && node.icons.length > 0) parts.push(`иконок ${node.icons.length}`);
  if (node.type === "frame") parts.push(...sheetParts(node));
  parts.push(...extra);
  return parts.filter(Boolean).join(" ");
}

// A container's settings (src/canvas/container.ts `parseContainer` — keep in
// step): its zone, encryption at its border, colour and border, and how its
// child containers are laid out — «Ряды» in their order (top to bottom), a
// treemap by what (with «Вручную» each child says its weight).
const TREEMAP_BY: Record<string, string> = {
  blocks: "по числу блоков",
  edges: "по числу связей",
  manual: "по весу",
};
function containerParts(node: RawNode, rows: readonly string[]): string[] {
  const settings = record(node.container) ?? {};
  const encryption = record(settings.encryption) ?? {};
  const parts: string[] = [];
  if (isContainerZone(settings.zone)) parts.push(`зона ${ZONE_NAMES[settings.zone]}`);
  if (encryption.on === true) {
    parts.push(`шифрование на границе ${encryption.protocol === "mTLS" ? "mTLS" : "TLS"}`);
  }
  if (settings.ownColor === true && typeof settings.color === "string") {
    const color = settings.color.toLowerCase();
    const named = CONTAINER_COLORS.find((option) => option.value === color);
    parts.push(`цвет ${named ? named.name.toLowerCase() : color}`);
  }
  if (settings.border === "dashed") parts.push("граница пунктиром");
  else if (settings.border === "none") parts.push("без границы");
  if (settings.layout === "rows") {
    parts.push(rows.length > 0 ? `ряды сверху вниз: ${rows.join(", ")}` : "ряды");
  } else if (settings.layout === "treemap") {
    parts.push(`тримап ${TREEMAP_BY[str(settings.treemapWeight)] ?? TREEMAP_BY.blocks}`);
  }
  return parts;
}

// What can gather a bundle of links (src/canvas/bundle.ts `isBundleBlock`).
const BUNDLE_BLOCKS = new Set(["rect", "ellipse", "triangle", "shape"]);

// The bundles of links on the page (src/canvas/bundle.ts `bundleMembers` —
// keep in step): by block, its links — lines naming it in `bundle`, one end
// on it and the other on another node — and how many run out of it; fewer
// than two links is no bundle.
function pageBundles(
  lines: readonly RawNode[],
  byId: ReadonlyMap<string, RawNode>,
): Map<string, { links: string[]; out: number }> {
  const bundles = new Map<string, { links: string[]; out: number }>();
  for (const line of lines) {
    const block = str(line.bundle);
    if (!block || !BUNDLE_BLOCKS.has(str(byId.get(block)?.type))) continue;
    const from = bound(line.startBinding);
    const to = bound(line.endBinding);
    const other = from === block ? to : to === block ? from : null;
    const end = other ? str(byId.get(other)?.type) : "";
    if (!other || other === block || !end || end === "line" || end === "sticker") continue;
    const entry = bundles.get(block) ?? { links: [], out: 0 };
    entry.links.push(String(line.id));
    if (from === block) entry.out++;
    bundles.set(block, entry);
  }
  for (const [block, entry] of bundles) if (entry.links.length < 2) bundles.delete(block);
  return bundles;
}

const BUNDLE_MODES: Record<string, string> = { bus: "шина", tree: "шина", metro: "метро" };
const linksWord = (n: number) =>
  n % 10 === 1 && n % 100 !== 11
    ? "связь"
    : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
      ? "связи"
      : "связей";

// The sheet a frame is (src/canvas/frames.ts, stamp.ts, legend.ts — keep in
// step): its format, print margins, stamp and legend.
const FORMAT_NAMES: Record<string, string> = {
  a5: "A5",
  a4: "A4",
  a3: "A3",
  a2: "A2",
  a1: "A1",
  letter: "Letter",
  slide169: "слайд 16:9",
  slide43: "слайд 4:3",
};
const STAMP_STATUS: Record<string, string> = {
  draft: "черновик",
  review: "на согласовании",
  approved: "согласовано",
  archived: "в архиве",
};
const record = (value: unknown) =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

function sheetParts(frame: RawNode): string[] {
  const parts: string[] = [];
  const format = FORMAT_NAMES[str(frame.format)];
  if (format) {
    const landscape =
      frame.orientation === "landscape" ||
      (frame.orientation === undefined && str(frame.format).startsWith("slide"));
    const turned = landscape ? "альбомный" : "книжный";
    parts.push(`лист ${format} ${turned}`);
  }
  if (typeof frame.printMargins === "number") parts.push(`поля ${frame.printMargins} мм`);
  const corner = (value: unknown) => (record(value)?.corner === "left" ? "слева" : "справа");
  const stamp = record(frame.stamp);
  if (stamp) {
    const fields = [
      stamp.line === true ? "строкой" : "",
      str(stamp.title) && `«${str(stamp.title)}»`,
      str(stamp.version) && `v${str(stamp.version)}`,
      STAMP_STATUS[str(stamp.status)] ?? "",
      str(stamp.date),
      str(stamp.author) && `автор ${str(stamp.author)}`,
      str(stamp.approver) && `согласовал ${str(stamp.approver)}`,
    ].filter(Boolean);
    parts.push(`штамп ${corner(stamp)}${fields.length > 0 ? ` (${fields.join(", ")})` : ""}`);
  }
  const legend = record(frame.legend);
  if (legend) {
    const how = [
      legend.view === "brief" ? "краткая" : "",
      legend.repeat === true ? "на каждом листе" : "",
      Array.isArray(legend.rows) ? "строки зафиксированы" : "",
    ].filter(Boolean);
    parts.push(`легенда ${corner(legend)}${how.length > 0 ? ` (${how.join(", ")})` : ""}`);
  }
  return parts;
}

interface Binding {
  nodeId: string;
}
const bound = (value: unknown) =>
  typeof value === "object" && value !== null && typeof (value as Binding).nodeId === "string"
    ? (value as Binding).nodeId
    : null;

// Ids are shortened to their first 8 characters (uuids: 36), which saves a
// good part of the text; the client resolves a reference by that prefix. Ids
// whose prefix is shared keep their full form.
const SHORT_ID = 8;
export function shortIds(ids: readonly string[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const id of ids) {
    const prefix = id.slice(0, SHORT_ID);
    count.set(prefix, (count.get(prefix) ?? 0) + 1);
  }
  return new Map(
    ids.map((id) => {
      const prefix = id.slice(0, SHORT_ID);
      return [id, count.get(prefix) === 1 ? prefix : id];
    }),
  );
}

// The encrypted borders a link crosses: of the containers encrypting their
// border, those holding one of its ends (at any depth) and not the other —
// ends bound to blocks only, a link ending on the container itself does not
// cross it. (The canvas marks crossings by geometry: container.ts
// `containerBoundaryMarks`; nested as they are stored, the two agree.)
function encryptedBorders(
  shapes: readonly RawNode[],
  children: ReadonlyMap<string, readonly RawNode[]>,
): (from: string | null, to: string | null) => { id: string; protocol: string }[] {
  const borders = shapes.flatMap((node) => {
    const encryption = record(record(node.container)?.encryption);
    if (node.type !== "container" || encryption?.on !== true) return [];
    const inside = new Set<string>();
    const take = (id: string) => {
      for (const kid of children.get(id) ?? []) {
        const kidId = String(kid.id);
        if (inside.has(kidId)) continue;
        inside.add(kidId);
        take(kidId);
      }
    };
    take(String(node.id));
    return [
      { id: String(node.id), inside, protocol: encryption.protocol === "mTLS" ? "mTLS" : "TLS" },
    ];
  });
  return (from, to) =>
    from && to
      ? borders.filter(
          ({ id, inside }) => from !== id && to !== id && inside.has(from) !== inside.has(to),
        )
      : [];
}

export function describePage(
  pageName: string,
  stored: readonly RawNode[],
  selection: readonly string[] = [],
  // Blocks of the project's other pages participants may stand for.
  elsewhere?: BlockElsewhere,
  // Components instances show (their masters).
  components: readonly PageComponent[] = [],
): string {
  const nodes = withMasters(stored, components);
  const byId = new Map(nodes.map((node) => [String(node.id), node]));
  const short = shortIds([...byId.keys()]);
  const alias = (id: string) => short.get(id) ?? id;
  const shapes = nodes.filter((node) => node.type !== "line");
  const lines = nodes.filter((node) => node.type === "line");
  const children = new Map<string, RawNode[]>();
  const roots: RawNode[] = [];
  for (const node of shapes) {
    const parent = str(node.parent);
    // Frames stand on the page; a parent that is missing, not a frame or a
    // container, or a cycle leaves the node on the page too.
    const holder = parent && byId.get(parent)?.type;
    const ok =
      node.type !== "frame" &&
      parent &&
      (holder === "frame" || holder === "container") &&
      !inCycle(byId, String(node.id));
    if (ok) {
      const list = children.get(parent) ?? [];
      list.push(node);
      children.set(parent, list);
    } else {
      roots.push(node);
    }
  }
  const bundles = pageBundles(lines, byId);
  const names = new Map(components.map((component) => [component.id, component.name]));
  const bundleOf = new Map<string, string>();
  for (const [block, { links }] of bundles) for (const id of links) bundleOf.set(id, block);

  const out: string[] = [`Страница «${pageName}». Координаты в px: x, y, ширина×высота.`];
  if (nodes.length === 0) {
    out.push("Страница пустая.");
    return out.join("\n");
  }
  // What a node is in the page's structure, after how it looks: a
  // container's settings and rows, a tile's weight, a block's bundle.
  const structure = (node: RawNode): string[] => {
    const id = String(node.id);
    const parts: string[] = [];
    if (node.type === "container") {
      const rows = (children.get(id) ?? [])
        .filter((kid) => kid.type === "container")
        .sort((a, b) => num(a.y) - num(b.y))
        .map((kid) => alias(String(kid.id)));
      parts.push(...containerParts(node, rows));
    }
    const holder = record(byId.get(str(node.parent))?.container);
    if (
      node.type === "container" &&
      holder?.layout === "treemap" &&
      holder.treemapWeight === "manual"
    ) {
      const weight = record(node.container)?.weight;
      parts.push(`вес ${typeof weight === "number" && Number.isFinite(weight) ? weight : 1}`);
    }
    const component = str(node.componentRef) && names.get(str(node.componentRef));
    if (component) parts.push(`компонент «${component}»`);
    const bundle = bundles.get(id);
    if (bundle) {
      const n = bundle.links.length;
      const way = bundle.out === n ? "из блока" : bundle.out === 0 ? "в блок" : "в обе стороны";
      const mode = BUNDLE_MODES[str(record(node.bundle)?.mode)] ?? "шина";
      // Its own words, drawn on its trunk.
      const label = str(record(node.bundle)?.label).trim().replace(/\s+/g, " ");
      parts.push(
        `пучок связей${label ? ` «${label.slice(0, 200)}»` : ""}: ${mode}, ${n} ${linksWord(n)} ${way}`,
      );
    }
    return parts;
  };
  let budget = MAX_DESCRIBED_NODES;
  let skipped = 0;
  const walk = (list: readonly RawNode[], depth: number) => {
    for (const node of list) {
      if (budget <= 0) {
        skipped++;
      } else {
        budget--;
        out.push(`${"  ".repeat(depth)}- ${shapeLine(node, alias, structure(node))}`);
        // Diagrams laid out from text: the text itself.
        const content =
          node.type === "sequence"
            ? sequenceText(node.sequence)
            : node.type === "mindmap"
              ? mindmapText(node.mindmap)
              : node.type === "datamodel"
                ? dataModelText(node.er)
                : null;
        if (content) {
          const pad = "  ".repeat(depth + 1);
          out.push(
            `${pad}${node.type === "sequence" ? "Mermaid:" : node.type === "datamodel" ? "DDL:" : "Конспект:"}`,
          );
          for (const line of content) out.push(`${pad}|${line ? ` ${line}` : ""}`);
        }
        if (node.type === "sequence") {
          const pad = "  ".repeat(depth + 1);
          for (const line of crossPageParticipants(node.sequence, elsewhere)) {
            out.push(`${pad}${line}`);
          }
        }
      }
      walk(children.get(String(node.id)) ?? [], depth + 1);
    }
  };
  out.push("", "Элементы (порядок — снизу вверх):");
  walk(roots, 0);

  if (lines.length > 0) {
    out.push("", "Линии:");
    const named = (id: string) => {
      const node = byId.get(id);
      return `${alias(id)}${node && label(node) ? ` ${label(node, END_LABEL)}` : ""}`;
    };
    const end = (id: string | null, x: unknown, y: unknown) =>
      id && byId.has(id) ? named(id) : `точка (${Math.round(num(x))}, ${Math.round(num(y))})`;
    const crossings = encryptedBorders(shapes, children);
    for (const line of lines) {
      if (budget <= 0) {
        skipped++;
        continue;
      }
      budget--;
      const from = bound(line.startBinding);
      const to = bound(line.endBinding);
      const arrows = [line.startArrow, line.endArrow].some((a) => a && a !== "none")
        ? ` стрелки ${str(line.startArrow) || "none"}/${str(line.endArrow) || "none"}`
        : "";
      const style =
        line.strokeStyle && line.strokeStyle !== "solid" ? ` ${str(line.strokeStyle)}` : "";
      const bundle = bundleOf.get(String(line.id));
      const through = crossings(from, to).map(
        ({ id, protocol }) => ` через шифрованную границу ${named(id)} (${protocol})`,
      );
      out.push(
        `- ${alias(String(line.id))}: ${end(from, line.x1, line.y1)} → ${end(to, line.x2, line.y2)}${label(line) ? ` подпись ${label(line)}` : " без подписи"}${arrows}${style}${bundle ? ` в пучке ${alias(bundle)}` : ""}${through.join("")}`,
      );
    }
  }

  const groups = new Map<string, { name: string; ids: string[] }>();
  for (const node of nodes) {
    if (!Array.isArray(node.groups)) continue;
    for (const group of node.groups as { id?: unknown; name?: unknown }[]) {
      const id = str(group?.id);
      if (!id) continue;
      const entry = groups.get(id) ?? { name: str(group.name), ids: [] };
      entry.ids.push(alias(String(node.id)));
      groups.set(id, entry);
    }
  }
  if (groups.size > 0) {
    out.push("", "Группы:");
    for (const { name, ids } of groups.values()) {
      out.push(`- «${name || "Группа"}»: ${ids.join(", ")}`);
    }
  }

  if (skipped > 0) out.push("", `…и ещё ${skipped} элементов не показаны.`);
  const picked = selection.filter((id) => byId.has(id));
  out.push(
    "",
    picked.length > 0 ? `Выделено: ${picked.map(alias).join(", ")}.` : "Ничего не выделено.",
  );
  return out.join("\n");
}

// A project component as the page text needs it: its name and master block
// (shared/component-master.ts; null: none yet).
export interface PageComponent {
  id: string;
  name: string;
  master: RawNode | null;
}

// Instances (`componentRef`) as the canvas shows them: the master's form,
// words and icons over their own fields (src/canvas/components.ts
// `resolveInstance` — keep in step); instances of components not listed
// keep their own copy.
const MASTER_FIELDS = ["type", "kind", "text", "rich", "icons", "iconLooks"];
function withMasters(nodes: readonly RawNode[], components: readonly PageComponent[]): RawNode[] {
  const masters = new Map(components.map((component) => [component.id, component.master]));
  return nodes.map((node) => {
    const master = typeof node.componentRef === "string" && masters.get(node.componentRef);
    if (!master) return node;
    const shown: RawNode = { ...node };
    for (const key of MASTER_FIELDS) {
      if (master[key] === undefined || master[key] === null) delete shown[key];
      else shown[key] = master[key];
    }
    return shown;
  });
}

function inCycle(byId: Map<string, RawNode>, id: string): boolean {
  const seen = new Set<string>([id]);
  let current = str(byId.get(id)?.parent);
  while (current) {
    if (seen.has(current)) return true;
    seen.add(current);
    current = str(byId.get(current)?.parent);
  }
  return false;
}
