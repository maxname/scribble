import type { RawNode } from "../../shared/preview.ts";

// The open page as text for the agent: frames with their content (indented),
// then the connections between blocks, the groups and what is selected. Ids
// are kept so the agent can name elements back (@[id]).

// More than this many elements are summarized by a count.
export const MAX_DESCRIBED_NODES = 1500;
const MAX_LABEL = 160;

const TYPE_NAMES: Record<string, string> = {
  frame: "фрейм",
  rect: "прямоугольник",
  ellipse: "эллипс",
  triangle: "треугольник",
  shape: "фигура",
  sticker: "стикер (заметка поверх схемы, не печатается)",
  sequence: "диаграмма последовательности",
  mindmap: "карта мыслей",
  datamodel: "модель данных",
  table: "таблица",
  zone: "зона безопасности",
  container: "контейнер",
  lanes: "дорожки",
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

// Server-side description reads the stored model directly. Frontend layout
// modules depend on the bundler and must not be loaded by the Node server.
function dataModelText(value: unknown): string[] {
  const record = (v: unknown): Record<string, unknown> =>
    typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
  const rows = (v: unknown) => (Array.isArray(v) ? v.map(record) : []);
  const raw = record(value);
  const tables = rows(raw.tables).slice(0, 100);
  const relations = rows(raw.relations);
  const quote = (v: unknown) => `"${str(v).replace(/"/g, '""')}"`;
  const name = (table: Record<string, unknown>) =>
    `${table.schema ? `${quote(table.schema)}.` : ""}${quote(table.name)}`;
  const out: string[] = [];
  for (const entry of tables) {
    const table = record(entry.table);
    const columns = rows(table.columns).slice(0, 200);
    const keys = columns.filter((column) => column.pk === true);
    const lines = columns.map((column) => {
      const relation = relations.find(
        (r) => record(r.from).table === entry.id && record(r.from).column === column.id,
      );
      return `  ${quote(column.name)} ${str(column.type) || "text"}${column.pk === true && keys.length === 1 ? " PRIMARY KEY" : relation?.cardinality === "1:1" ? " UNIQUE" : ""}`;
    });
    if (keys.length > 1)
      lines.push(`  PRIMARY KEY (${keys.map((column) => quote(column.name)).join(", ")})`);
    for (const column of columns) {
      const fk = record(column.fk);
      const target = tables.find((t) => t.id === fk.table);
      const targetTable = record(target?.table);
      const targetColumn = rows(targetTable.columns).find((c) => c.id === fk.column);
      if (target && targetColumn)
        lines.push(
          `  FOREIGN KEY (${quote(column.name)}) REFERENCES ${name(targetTable)} (${quote(targetColumn.name)})`,
        );
    }
    out.push(
      `CREATE TABLE ${name(table)} (`,
      ...lines.map((line, i) => `${line}${i < lines.length - 1 ? "," : ""}`),
      ");",
    );
  }
  return out;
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

function shapeLine(node: RawNode, alias: (id: string) => string): string {
  const kind = node.type === "shape" && str(node.kind) ? ` ${str(node.kind)}` : "";
  const parts = [
    `${alias(String(node.id))} · ${TYPE_NAMES[str(node.type)] ?? str(node.type)}${kind}`,
    label(node),
    `(${Math.round(num(node.x))}, ${Math.round(num(node.y))}, ${Math.round(num(node.width))}×${Math.round(num(node.height))})`,
  ];
  const fillStyle = str(node.fillStyle);
  if (fillStyle && fillStyle !== "none") parts.push(`заливка ${colour(node.fillColor)}`);
  if (node.strokeStyle === "none") parts.push("без границы");
  else if (node.strokeColor && node.strokeColor !== "ink")
    parts.push(`граница ${colour(node.strokeColor)}`);
  if (Array.isArray(node.icons) && node.icons.length > 0) parts.push(`иконок ${node.icons.length}`);
  if (node.type === "frame") parts.push(...sheetParts(node));
  return parts.filter(Boolean).join(" ");
}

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

export function describePage(
  pageName: string,
  nodes: readonly RawNode[],
  selection: readonly string[] = [],
): string {
  const byId = new Map(nodes.map((node) => [String(node.id), node]));
  const short = shortIds([...byId.keys()]);
  const alias = (id: string) => short.get(id) ?? id;
  const shapes = nodes.filter((node) => node.type !== "line");
  const lines = nodes.filter((node) => node.type === "line");
  const children = new Map<string, RawNode[]>();
  const roots: RawNode[] = [];
  for (const node of shapes) {
    const parent = str(node.parent);
    // A parent that is missing, not a frame, or a cycle leaves the node on the page.
    const holder = parent && byId.get(parent)?.type;
    const ok =
      parent && (holder === "frame" || holder === "container") && !inCycle(byId, String(node.id));
    if (ok) {
      const list = children.get(parent) ?? [];
      list.push(node);
      children.set(parent, list);
    } else {
      roots.push(node);
    }
  }

  const out: string[] = [`Страница «${pageName}». Координаты в px: x, y, ширина×высота.`];
  if (nodes.length === 0) {
    out.push("Страница пустая.");
    return out.join("\n");
  }
  let budget = MAX_DESCRIBED_NODES;
  let skipped = 0;
  const walk = (list: readonly RawNode[], depth: number) => {
    for (const node of list) {
      if (budget <= 0) {
        skipped++;
      } else {
        budget--;
        out.push(`${"  ".repeat(depth)}- ${shapeLine(node, alias)}`);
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
          for (const line of content) out.push(`${pad}| ${line}`);
        }
      }
      walk(children.get(String(node.id)) ?? [], depth + 1);
    }
  };
  out.push("", "Элементы (порядок — снизу вверх):");
  walk(roots, 0);

  if (lines.length > 0) {
    out.push("", "Линии:");
    const end = (id: string | null, x: unknown, y: unknown) => {
      const node = id ? byId.get(id) : undefined;
      return node
        ? `${alias(String(id))}${label(node) ? ` ${label(node, END_LABEL)}` : ""}`
        : `точка (${Math.round(num(x))}, ${Math.round(num(y))})`;
    };
    for (const line of lines) {
      if (budget <= 0) {
        skipped++;
        continue;
      }
      budget--;
      const arrows = [line.startArrow, line.endArrow].some((a) => a && a !== "none")
        ? ` стрелки ${str(line.startArrow) || "none"}/${str(line.endArrow) || "none"}`
        : "";
      const style =
        line.strokeStyle && line.strokeStyle !== "solid" ? ` ${str(line.strokeStyle)}` : "";
      out.push(
        `- ${alias(String(line.id))}: ${end(bound(line.startBinding), line.x1, line.y1)} → ${end(bound(line.endBinding), line.x2, line.y2)}${label(line) ? ` подпись ${label(line)}` : " без подписи"}${arrows}${style}`,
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
