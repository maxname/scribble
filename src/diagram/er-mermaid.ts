// Mermaid `erDiagram` ⇄ a data model (pure). Reads entity blocks
// (`NAME { type name PK, FK "comment" }`, quoted names, `id[Alias]`),
// relationships with crow's-foot markers (`A ||--o{ B : places`) or their
// words (`A one or more to zero or many B`); front matter, `%%` comments,
// directions, titles and styles are read past. A Mermaid FK attribute does
// not say what it refers to: a comment «references table.column» does (the
// writer adds one), else the relationship line it belongs to — by its label,
// by its name («customer_id» → customer), or as the only one left — and the
// other entity's key. Errors are line-numbered, in Russian, with a hint.
import {
  type Cardinality,
  columnKey,
  type DataColumn,
  type DataModelParse,
  type DataModelSource,
  type DataRelation,
  type DataTable,
  findColumn,
  findTable,
  oneToOne,
  quote,
  relationsFromKeys,
  type SkippedPart,
} from "./data-model";
import type { DiagramError } from "./model";

// --- reading ---

// How many on one side: exactly one, zero or one, zero or more, one or more.
type Card = "one" | "zero-one" | "many" | "one-many";

const CARDS: [string, Card][] = [
  ["|o", "zero-one"],
  ["o|", "zero-one"],
  ["||", "one"],
  ["}o", "many"],
  ["o{", "many"],
  ["}|", "one-many"],
  ["|{", "one-many"],
  ["one or zero", "zero-one"],
  ["zero or one", "zero-one"],
  ["one or more", "one-many"],
  ["one or many", "one-many"],
  ["many(1)", "one-many"],
  ["1+", "one-many"],
  ["zero or more", "many"],
  ["zero or many", "many"],
  ["many(0)", "many"],
  ["0+", "many"],
  ["only one", "one"],
  ["1", "one"],
];
const CARD_OF = new Map(CARDS);
const literal = (text: string) => text.replace(/[|{}()+.]/g, "\\$&");
const CARD = CARDS.map(([text]) => literal(text)).join("|");
const LINK = String.raw`--|\.\.|\.-|-\.|optionally to|to`;
const NAME = String.raw`"[^"]*"|[\p{L}\p{N}_][\p{L}\p{N}_-]*`;
const ALIAS = String.raw`\[\s*(?:"[^"]*"|[^\]]*)\]`;

const RELATION = new RegExp(
  `^(${NAME})\\s*(${ALIAS})?\\s*(${CARD})\\s*(${LINK})\\s*(${CARD})\\s*(${NAME})\\s*(${ALIAS})?\\s*(?::\\s*(.*))?$`,
  "iu",
);
const LOOKS_RELATION = /(\|\||\|o|o\||\}o|o\{|\}\||\|\{)|\s(optionally\s+)?to\s/i;
const ENTITY = new RegExp(`^(${NAME})\\s*(${ALIAS})?\\s*(\\{.*)?$`, "u");
const KEY = String.raw`(?:PK|FK|UK)(?![\p{L}\p{N}_])`;
const ATTRIBUTE = new RegExp(
  `\\s*([^\\s"{}]+)\\s+(\\*?[^\\s",{}]+)((?:\\s+${KEY}(?:\\s*,\\s*${KEY})*)?)(?:\\s+"([^"]*)")?`,
  "iuy",
);
const REFERENCE = /^(?:references|ref|→|->)\s+(\S+)\.([^.\s]+)$/i;

const many = (card: Card) => card === "many" || card === "one-many";

function cardinality(left: Card, right: Card): Cardinality {
  if (many(left) && many(right)) return "n:n";
  return many(left) || many(right) ? "n:1" : "1:1";
}

const unquote = (text: string) => {
  const t = text.trim();
  return t.length >= 2 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1) : t;
};

// An entity's table name: a quoted «schema.table» has a schema.
function tableOf(id: string, alias: string | undefined): { name: string; schema?: string } {
  if (alias !== undefined) {
    const shown = unquote(alias.trim().slice(1, -1));
    if (shown) return { name: shown };
  }
  if (id.startsWith('"')) {
    const name = unquote(id);
    const parts = name.split(".");
    if (parts.length === 2 && parts[0] && parts[1]) return { name: parts[1], schema: parts[0] };
    return { name };
  }
  return { name: id };
}

// Words that make up multi-word SQL types, written with «_» in Mermaid.
const TYPE_WORDS = new Set(
  (
    "double precision character char varying varchar national nchar bit timestamp time with " +
    "without zone interval year month day hour minute second to unsigned signed zerofill long " +
    "raw large object binary varbinary text blob int integer smallint bigint tinyint mediumint " +
    "float real numeric decimal"
  ).split(" "),
);

// A Mermaid type back to SQL: «numeric(14-2)» → «numeric(14,2)»,
// «timestamp_with_time_zone» → «timestamp with time zone».
export function sqlType(word: string): string {
  let type = word.replace(/\((\d+)-(\d+)\)/g, "($1,$2)");
  const bare = type
    .replace(/\([^)]*\)/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .toLowerCase()
    .split("_");
  if (bare.length > 1 && bare.every((part) => TYPE_WORDS.has(part))) type = type.replace(/_/g, " ");
  return type;
}

// An SQL type as one Mermaid word (see `sqlType`).
export function mermaidType(type: string): string {
  return (
    type
      .trim()
      .replace(/\((\d+)\s*,\s*(\d+)\)/g, "($1-$2)")
      .replace(/["{}]/g, "")
      .replace(/\s+/g, "_") || "text"
  );
}

interface Entity {
  table: DataTable;
  line: number;
}

interface Attribute {
  entity: Entity;
  column: DataColumn;
  line: number;
  // Marked FK.
  key: boolean;
  // From a «references t.c» comment.
  ref?: { table: string; schema?: string; column: string };
  bound: boolean;
}

interface Relationship {
  line: number;
  left: Entity;
  right: Entity;
  leftCard: Card;
  rightCard: Card;
  label?: string;
  bound: boolean;
}

// The data model of a Mermaid erDiagram (see the top).
export function parseMermaidEr(text: string): DataModelParse {
  const errors: DiagramError[] = [];
  const skipped: SkippedPart[] = [];
  const entities = new Map<string, Entity>();
  const tables: DataTable[] = [];
  const attributes: Attribute[] = [];
  const relationships: Relationship[] = [];
  const error = (line: number, message: string, hint?: string) =>
    errors.push({ line, message: `Строка ${line}: ${message}`, ...(hint && { hint }) });
  const result = (): DataModelParse => ({
    model: { tables, relations: [] },
    errors,
    skipped,
  });

  const entity = (id: string, alias: string | undefined, line: number): Entity => {
    const known = entities.get(id);
    if (known) {
      if (alias !== undefined) Object.assign(known.table, tableOf(id, alias));
      return known;
    }
    const table: DataTable = { ...tableOf(id, alias), columns: [] };
    const made = { table, line };
    entities.set(id, made);
    tables.push(table);
    return made;
  };

  // Attributes inside a block; false when the text is not attributes.
  const readAttributes = (target: Entity, content: string, line: number): boolean => {
    let at = 0;
    while (at < content.length && content.slice(at).trim()) {
      ATTRIBUTE.lastIndex = at;
      const m = ATTRIBUTE.exec(content);
      if (!m) return false;
      at = ATTRIBUTE.lastIndex;
      const name = (m[2] as string).replace(/^\*/, "");
      const keys = new Set(
        (m[3] ?? "")
          .split(",")
          .map((k) => k.trim().toUpperCase())
          .filter(Boolean),
      );
      if (findColumn(target.table, name)) {
        error(line, `колонка «${name}» уже есть в «${target.table.name}»`);
        continue;
      }
      const column: DataColumn = {
        name,
        type: sqlType(m[1] as string),
        ...(keys.has("PK") && { pk: true as const }),
        ...(keys.has("UK") && { unique: true as const }),
      };
      target.table.columns.push(column);
      const ref = REFERENCE.exec((m[4] ?? "").trim());
      const attribute: Attribute = {
        entity: target,
        column,
        line,
        key: keys.has("FK"),
        bound: false,
      };
      if (ref) {
        const table = ref[1] as string;
        const dot = table.lastIndexOf(".");
        attribute.ref = {
          table: dot < 0 ? table : table.slice(dot + 1),
          ...(dot > 0 && { schema: table.slice(0, dot) }),
          column: ref[2] as string,
        };
      }
      attributes.push(attribute);
    }
    return true;
  };

  const lines = text.split(/\r?\n/);
  let header = false;
  let frontMatter = false;
  let skipBlock = false;
  let open: Entity | null = null;
  let openLine = 0;
  for (const [index, raw] of lines.entries()) {
    const line = index + 1;
    let s = raw.trim();
    if (!header && s === "---") {
      frontMatter = !frontMatter;
      continue;
    }
    if (frontMatter || !s || s.startsWith("%%")) continue;
    if (!header) {
      if (!/^erDiagram\b/.test(s)) {
        errors.push({
          line,
          message: "Нужна диаграмма erDiagram",
          hint: "Начните с «erDiagram»; другие виды диаграмм здесь не читаются.",
        });
        return result();
      }
      header = true;
      s = s.slice("erDiagram".length).trim();
      if (!s) continue;
    }
    if (skipBlock) {
      if (s.includes("}")) skipBlock = false;
      continue;
    }
    if (open) {
      const close = s.indexOf("}");
      const content = close < 0 ? s : s.slice(0, close);
      if (!readAttributes(open, content, line)) {
        error(
          line,
          `не понял колонку «${quote(content.trim())}»`,
          'Пишите «тип имя [PK|FK|UK] "комментарий"», например «bigint id PK».',
        );
      }
      if (close >= 0) {
        open = null;
        if (s.slice(close + 1).trim())
          error(line, `лишнее после «}»: «${quote(s.slice(close + 1).trim())}»`);
      }
      continue;
    }
    if (s === "}") {
      error(line, "лишняя «}»");
      continue;
    }
    const word = /^[A-Za-z]+/.exec(s)?.[0] ?? "";
    if (/^(direction|title|accTitle|accDescr|classDef|class|style)$/.test(word)) {
      if (word === "accDescr" && s.includes("{") && !s.includes("}")) skipBlock = true;
      skipped.push({ line, what: word });
      continue;
    }
    const relation = RELATION.exec(s);
    if (relation) {
      const left = entity(relation[1] as string, relation[2], line);
      const right = entity(relation[6] as string, relation[7], line);
      const label = unquote(relation[8] ?? "");
      relationships.push({
        line,
        left,
        right,
        leftCard: CARD_OF.get((relation[3] as string).toLowerCase()) ?? "one",
        rightCard: CARD_OF.get((relation[5] as string).toLowerCase()) ?? "one",
        ...(label && { label }),
        bound: false,
      });
      continue;
    }
    const declared = ENTITY.exec(s);
    if (declared) {
      const target = entity(declared[1] as string, declared[2], line);
      const block = declared[3];
      if (block !== undefined) {
        const rest = block.slice(1);
        const close = rest.indexOf("}");
        const content = close < 0 ? rest : rest.slice(0, close);
        if (!readAttributes(target, content, line)) {
          error(line, `не понял колонку «${quote(content.trim())}»`);
        }
        if (close < 0) {
          open = target;
          openLine = line;
        }
      }
      continue;
    }
    if (LOOKS_RELATION.test(s)) {
      error(
        line,
        `не понял связь «${quote(s)}»`,
        "Например: «CUSTOMER ||--o{ ORDER : places»; концы — ||, |o, }o, }| слева и ||, o|, o{, |{ справа.",
      );
    } else {
      error(
        line,
        `не понял строку «${quote(s)}»`,
        "Ждём сущность «ИМЯ {» с колонками, связь «A ||--o{ B : подпись» или «}».",
      );
    }
  }
  if (!header) {
    errors.push({ line: 1, message: "Нужна диаграмма erDiagram", hint: "Начните с «erDiagram»." });
    return result();
  }
  if (open) {
    error(openLine, `не закрыт блок «${open.table.name}»`, "Добавьте «}» после его колонок.");
  }

  // Foreign keys named in comments.
  for (const a of attributes) {
    if (!a.ref) continue;
    const target = findTable(tables, a.ref, a.entity.table.schema);
    const schema = target ? target.schema : a.ref.schema;
    a.column.fk = {
      table: target ? target.name : a.ref.table,
      ...(schema !== undefined && { schema }),
      column: (target && findColumn(target, a.ref.column)?.name) ?? a.ref.column,
    };
  }
  const labels = bindRelationships(relationships, attributes);
  for (const a of attributes) {
    if (a.key && !a.column.fk) {
      skipped.push({
        line: a.line,
        what: `FK ${a.entity.table.name}.${a.column.name}: не найдено, на что ссылается`,
      });
    }
  }
  const loose: DataRelation[] = relationships
    .filter((r) => !r.bound)
    .map((r) => {
      const card = cardinality(r.leftCard, r.rightCard);
      // «n:1» runs from the many side.
      const [from, to] =
        card === "n:1" && !many(r.leftCard) ? [r.right, r.left] : [r.left, r.right];
      return {
        from: end(from.table),
        to: end(to.table),
        cardinality: card,
        ...(r.label && { label: r.label }),
      };
    });
  return {
    model: { tables, relations: [...relationsFromKeys(tables, labels), ...loose] },
    errors,
    skipped: skipped.sort((x, y) => x.line - y.line),
  };
}

const end = (table: DataTable) => ({
  table: table.name,
  ...(table.schema !== undefined && { schema: table.schema }),
});

// Each relationship line that stands for a foreign key gets its column:
// first keys named in comments, then FK attributes by the line's label, by
// their name («customer_id», «customerId» for CUSTOMER), then the only one
// left in the entity. A bound line's markers say whether the key is unique
// (1:1) and NOT NULL (exactly one on the other side). Returns the bound
// lines' labels by `columnKey` (a label that is the column's name is not
// kept).
function bindRelationships(
  relationships: Relationship[],
  attributes: Attribute[],
): Map<string, string> {
  const labels = new Map<string, string>();
  type Side = { many: Entity; one: Entity; oneCard: Card };
  const sides = (r: Relationship): Side[] => {
    const card = cardinality(r.leftCard, r.rightCard);
    if (card === "n:n") return [];
    if (card === "n:1") {
      return many(r.rightCard)
        ? [{ many: r.right, one: r.left, oneCard: r.leftCard }]
        : [{ many: r.left, one: r.right, oneCard: r.rightCard }];
    }
    return [
      { many: r.right, one: r.left, oneCard: r.leftCard },
      { many: r.left, one: r.right, oneCard: r.rightCard },
    ];
  };
  const bind = (r: Relationship, a: Attribute, side: Side) => {
    r.bound = true;
    a.bound = true;
    const { table } = a.entity;
    if (cardinality(r.leftCard, r.rightCard) === "1:1" && !oneToOne(table, a.column)) {
      a.column.unique = true;
    }
    if (side.oneCard === "one" && !a.column.pk) a.column.nullable = false;
    if (r.label && r.label.toLowerCase() !== a.column.name.toLowerCase()) {
      labels.set(columnKey(table, a.column.name), r.label);
    }
  };
  // The column a key to `table` refers to: its one-column primary key, else
  // its «id».
  const keyOf = (table: DataTable) => {
    const keys = table.columns.filter((c) => c.pk);
    return keys.length === 1 ? keys[0] : findColumn(table, "id");
  };
  const tableWords = (table: DataTable) => {
    const name = table.name.toLowerCase().replace(/-/g, "_");
    const single = name
      .replace(/(ies)$/, "y")
      .replace(/(ses|xes|ches|shes)$/, (m) => m.slice(0, -2));
    const singular = single.endsWith("s") && !single.endsWith("ss") ? single.slice(0, -1) : single;
    return [...new Set([name, singular])];
  };
  const named = (a: Attribute, one: Entity) => {
    const column = a.column.name.toLowerCase().replace(/-/g, "_");
    const key = keyOf(one.table)?.name.toLowerCase();
    return tableWords(one.table).some(
      (w) =>
        column === `${w}_id` ||
        column === `${w}id` ||
        (key !== undefined && (column === `${w}_${key}` || column === `${w}${key}`)),
    );
  };
  type Rule = (a: Attribute, side: Side, r: Relationship) => boolean;
  const passes: { explicit: boolean; rule: Rule }[] = [
    { explicit: true, rule: (a, side) => a.column.fk?.table === side.one.table.name },
    {
      explicit: false,
      rule: (a, _side, r) => !!r.label && a.column.name.toLowerCase() === r.label.toLowerCase(),
    },
    { explicit: false, rule: (a, side) => named(a, side.one) },
    {
      explicit: false,
      rule: (_a, side) =>
        attributes.filter((b) => b.entity === side.many && b.key && !b.bound && !b.column.fk)
          .length === 1 &&
        relationships.filter((r) => !r.bound && sides(r).some((s) => s.many === side.many))
          .length === 1,
    },
  ];
  for (const { explicit, rule } of passes) {
    for (const r of relationships) {
      if (r.bound) continue;
      for (const side of sides(r)) {
        const candidates = attributes.filter(
          (b) =>
            b.entity === side.many &&
            !b.bound &&
            (explicit
              ? b.column.fk !== undefined && same(b.column.fk.schema, side.one.table.schema)
              : b.key && !b.column.fk) &&
            rule(b, side, r),
        );
        // The one the line's label names first.
        const a =
          candidates.find((b) => b.column.name.toLowerCase() === r.label?.toLowerCase()) ??
          candidates[0];
        if (!a) continue;
        if (!explicit) {
          const target = keyOf(side.one.table);
          if (!target) continue;
          a.column.fk = {
            table: side.one.table.name,
            ...(side.one.table.schema !== undefined && { schema: side.one.table.schema }),
            column: target.name,
          };
        }
        bind(r, a, side);
        break;
      }
    }
  }
  return labels;
}

const same = (a: string | undefined, b: string | undefined) =>
  (a ?? "").toLowerCase() === (b ?? "").toLowerCase();

// --- writing ---

const PLAIN = /^[\p{L}_][\p{L}\p{N}_-]*$/u;

function entityName(table: { name: string; schema?: string }): string {
  const full = table.schema !== undefined ? `${table.schema}.${table.name}` : table.name;
  return table.schema === undefined && PLAIN.test(table.name)
    ? table.name
    : `"${full.replace(/"/g, "'")}"`;
}

const attributeName = (name: string) => {
  const plain = name.replace(/[^\p{L}\p{N}_-]/gu, "_");
  return /^[\p{L}_]/u.test(plain) ? plain : `_${plain}`;
};

const labelText = (label: string) =>
  /^[\p{L}\p{N}_-]+$/u.test(label) ? label : `"${label.replace(/"/g, "'")}"`;

// The model as a Mermaid erDiagram: an entity block per table (an entity
// alone when it has no columns), types as one word (`mermaidType`), keys,
// a «references table.column» comment on each foreign key; then a
// relationship per relation — a key's from the referenced table (exactly
// one or zero-or-one by NOT NULL) to zero-or-more (zero-or-one for 1:1),
// labelled with its words or the column's name; a key to a table outside
// the model gets no line (its comment keeps it).
export function toMermaidEr(model: DataModelSource): string {
  const out = ["erDiagram"];
  for (const table of model.tables) {
    if (table.columns.length === 0) {
      out.push(`    ${entityName(table)}`);
      continue;
    }
    out.push(`    ${entityName(table)} {`);
    for (const column of table.columns) {
      const keys = [column.pk && "PK", column.fk && "FK", column.unique && "UK"].filter(Boolean);
      let line = `        ${mermaidType(column.type)} ${attributeName(column.name)}`;
      if (keys.length > 0) line += ` ${keys.join(", ")}`;
      if (column.fk) {
        const target =
          column.fk.schema !== undefined
            ? `${column.fk.schema}.${column.fk.table}`
            : column.fk.table;
        line += ` "references ${target}.${column.fk.column}"`;
      }
      out.push(line);
    }
    out.push("    }");
  }
  for (const relation of model.relations) {
    const from = findTable(model.tables, relation.from);
    const to = findTable(model.tables, relation.to, from?.schema);
    if (!from || !to) continue;
    const label = labelText(relation.label ?? relation.from.column ?? "");
    if (relation.from.column !== undefined) {
      const column = findColumn(from, relation.from.column);
      const one = column && (column.pk || column.nullable === false) ? "||" : "|o";
      const manySide = relation.cardinality === "1:1" ? "o|" : "o{";
      out.push(`    ${entityName(to)} ${one}--${manySide} ${entityName(from)} : ${label}`);
    } else if (relation.cardinality === "n:1") {
      out.push(`    ${entityName(to)} ||--o{ ${entityName(from)} : ${label}`);
    } else {
      const marks = relation.cardinality === "1:1" ? "||--||" : "}o--o{";
      out.push(`    ${entityName(from)} ${marks} ${entityName(to)} : ${label}`);
    }
  }
  return `${out.join("\n")}\n`;
}

// Whether a text is a Mermaid erDiagram (a cheap check for a paste): its
// first line past front matter and «%%» comments.
export function looksLikeMermaidEr(text: string): boolean {
  const head = text
    .replace(/^﻿/, "")
    .replace(/^\s*---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, "")
    .replace(/^(\s*%%[^\n]*(\n|$))*/, "")
    .trimStart();
  return /^erDiagram\b/.test(head);
}
