// SQL DDL ⇄ a data model (pure). Reads PostgreSQL — a pg_dump schema too:
// CREATE TABLE with its columns, types («numeric(14,2)», «timestamp with
// time zone», arrays), inline and table PRIMARY KEY / UNIQUE / REFERENCES /
// FOREIGN KEY, ALTER TABLE … ADD [CONSTRAINT] PRIMARY KEY / UNIQUE / FOREIGN
// KEY / COLUMN, quoted names, comments — and MySQL, SQLite and MS SQL where
// it is cheap (backticks and brackets, AUTO_INCREMENT, KEY lines, GO).
// Everything else (CREATE INDEX, COMMENT ON, SET, functions, COPY data, CHECK
// …) is read past and listed as skipped. Errors are line-numbered, in
// Russian, with a hint. Writes readable PostgreSQL back.
import {
  type DataColumn,
  type DataModelParse,
  type DataModelSource,
  type DataTable,
  findColumn,
  findTable,
  quote,
  relationsFromKeys,
  type SkippedPart,
} from "./data-model";
import { type DiagramError, plural } from "./model";

// --- tokens ---

type Kind = "word" | "ident" | "string" | "number" | "punct";

interface Token {
  kind: Kind;
  // As written; a quoted name or a string without its quotes.
  text: string;
  // Upper case (to compare keywords).
  up: string;
  line: number;
}

const WORD_START = /[A-Za-z_\u0080-￿]/;
const WORD_PART = /[A-Za-z0-9_$\u0080-￿]/;

interface Split {
  statements: Token[][];
  errors: DiagramError[];
}

// The statements of a script, as tokens: split at «;», at a «GO» line, and
// before a CREATE or ALTER right after a closing «)» (a missing «;»).
// Comments, psql's «\» commands and COPY … FROM stdin data are dropped. An
// unclosed string, name or comment stops it with an error.
function splitStatements(text: string): Split {
  const statements: Token[][] = [];
  const errors: DiagramError[] = [];
  let current: Token[] = [];
  let depth = 0;
  let line = 1;
  let i = 0;
  // Nothing but blanks yet on this line.
  let lineStart = true;
  const finish = () => {
    if (current.length > 0) statements.push(current);
    current = [];
    depth = 0;
  };
  const push = (kind: Kind, value: string, at = line) => {
    current.push({ kind, text: value, up: value.toUpperCase(), line: at });
    lineStart = false;
  };
  // The statement cut short is dropped.
  const fail = (at: number, message: string, hint: string) => {
    errors.push({ line: at, message: `Строка ${at}: ${message}`, hint });
    current = [];
  };
  // Moves `i` past `to` (exclusive), counting lines.
  const advance = (to: number) => {
    for (let k = i; k < to; k++) if (text[k] === "\n") line++;
    i = to;
  };
  // After «COPY … FROM stdin;» the data runs up to a «\.» line.
  const skipCopyData = () => {
    const words = current.filter((t) => t.kind === "word").map((t) => t.up);
    const from = words.indexOf("FROM");
    if (words[0] !== "COPY" || from < 0 || words[from + 1] !== "STDIN") return;
    const match = /\n[ \t]*\\\.[ \t]*(\r?\n|$)/.exec(text.slice(i));
    advance(match ? i + match.index + match[0].length : text.length);
    lineStart = true;
  };
  while (i < text.length) {
    const ch = text[i] as string;
    const next = text[i + 1] ?? "";
    if (ch === "\n") {
      line++;
      i++;
      lineStart = true;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "-" && next === "-") {
      const stop = text.indexOf("\n", i);
      i = stop < 0 ? text.length : stop;
      continue;
    }
    if (ch === "/" && next === "*") {
      // Block comments nest in PostgreSQL.
      const start = line;
      let nest = 0;
      let k = i;
      for (; k < text.length; k++) {
        if (text[k] === "/" && text[k + 1] === "*") {
          nest++;
          k++;
        } else if (text[k] === "*" && text[k + 1] === "/") {
          nest--;
          k++;
          if (nest === 0) break;
        }
      }
      if (nest > 0) {
        fail(start, "не закрыт комментарий", "Добавьте «*/».");
        break;
      }
      advance(k + 1);
      continue;
    }
    if (ch === "\\" && lineStart) {
      // A psql command (\connect, \restrict…).
      const stop = text.indexOf("\n", i);
      i = stop < 0 ? text.length : stop;
      continue;
    }
    if (ch === "'") {
      // E'…' strings take backslash escapes.
      const last = current.at(-1);
      const escapes = last?.kind === "word" && last.up === "E" && /[Ee]/.test(text[i - 1] ?? "");
      if (escapes) current.pop();
      const start = line;
      let value = "";
      let k = i + 1;
      let closed = false;
      for (; k < text.length; k++) {
        const c = text[k] as string;
        if (escapes && c === "\\") {
          value += text[k + 1] ?? "";
          k++;
        } else if (c === "'") {
          if (text[k + 1] === "'") {
            value += "'";
            k++;
          } else {
            closed = true;
            break;
          }
        } else value += c;
      }
      if (!closed) {
        fail(start, "не закрыта строка", "Закройте кавычку «'».");
        break;
      }
      advance(k + 1);
      push("string", value, start);
      continue;
    }
    if (ch === '"' || ch === "`" || (ch === "[" && /[A-Za-z_]/.test(next))) {
      // A quoted name: "…", `…` (MySQL), […] (MS SQL; on one line).
      const close = ch === "[" ? "]" : ch;
      const start = line;
      let value = "";
      let k = i + 1;
      let closed = false;
      for (; k < text.length; k++) {
        const c = text[k] as string;
        if (c === close) {
          if (close !== "]" && text[k + 1] === close) {
            value += close;
            k++;
          } else {
            closed = true;
            break;
          }
        } else if (close === "]" && c === "\n") break;
        else value += c;
      }
      if (!closed && close === "]") {
        push("punct", "[");
        i++;
        continue;
      }
      if (!closed) {
        fail(start, "не закрыто имя в кавычках", `Закройте кавычку «${close}».`);
        break;
      }
      advance(k + 1);
      push("ident", value, start);
      continue;
    }
    if (ch === "$") {
      const tag = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(i, i + 66))?.[0];
      if (tag) {
        const stop = text.indexOf(tag, i + tag.length);
        if (stop < 0) {
          fail(line, `не закрыт блок «${tag}»`, `Добавьте закрывающий «${tag}».`);
          break;
        }
        const start = line;
        const value = text.slice(i + tag.length, stop);
        advance(stop + tag.length);
        push("string", value, start);
        continue;
      }
    }
    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(next))) {
      const number = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(text.slice(i))?.[0] ?? ch;
      push("number", number);
      i += number.length;
      continue;
    }
    if (WORD_START.test(ch)) {
      let k = i + 1;
      while (k < text.length && WORD_PART.test(text[k] as string)) k++;
      const word = text.slice(i, k);
      const up = word.toUpperCase();
      const atLineStart = lineStart;
      i = k;
      // A «GO» line (MS SQL) ends a batch.
      if (up === "GO" && atLineStart && /^[ \t]*(\r?\n|$)/.test(text.slice(i))) {
        finish();
        continue;
      }
      if ((up === "CREATE" || up === "ALTER") && depth === 0 && current.at(-1)?.text === ")") {
        finish();
      }
      push("word", word);
      continue;
    }
    i++;
    if (ch === ";") {
      lineStart = false;
      skipCopyData();
      finish();
      continue;
    }
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    push("punct", ch);
  }
  finish();
  return { statements, errors };
}

class Cursor {
  i = 0;
  readonly tokens: readonly Token[];

  constructor(tokens: readonly Token[]) {
    this.tokens = tokens;
  }

  get done(): boolean {
    return this.i >= this.tokens.length;
  }

  peek(offset = 0): Token | undefined {
    return this.tokens[this.i + offset];
  }

  next(): Token | undefined {
    return this.tokens[this.i++];
  }

  is(up: string, offset = 0): boolean {
    const t = this.peek(offset);
    return t?.kind === "word" && t.up === up;
  }

  isPunct(ch: string, offset = 0): boolean {
    const t = this.peek(offset);
    return t?.kind === "punct" && t.text === ch;
  }

  eat(...ups: string[]): boolean {
    if (!ups.every((up, k) => this.is(up, k))) return false;
    this.i += ups.length;
    return true;
  }

  // The tokens inside the «(…)» the cursor is on, the cursor then after it;
  // null (cursor unmoved) when it is not closed.
  group(): Token[] | null {
    if (!this.isPunct("(")) return null;
    let depth = 0;
    for (let k = this.i; k < this.tokens.length; k++) {
      const t = this.tokens[k] as Token;
      if (t.kind !== "punct") continue;
      if (t.text === "(") depth++;
      if (t.text === ")" && --depth === 0) {
        const inner = this.tokens.slice(this.i + 1, k);
        this.i = k + 1;
        return inner;
      }
    }
    return null;
  }
}

const isName = (t: Token | undefined): t is Token => t?.kind === "word" || t?.kind === "ident";

// Split at the commas outside parentheses.
function splitTop(tokens: readonly Token[]): Token[][] {
  const parts: Token[][] = [[]];
  let depth = 0;
  for (const t of tokens) {
    if (t.kind === "punct" && t.text === "(") depth++;
    if (t.kind === "punct" && t.text === ")") depth--;
    if (depth === 0 && t.kind === "punct" && t.text === ",") parts.push([]);
    else parts.at(-1)?.push(t);
  }
  return parts.filter((part) => part.length > 0);
}

// Tokens back to text: «14,2», «'a','b'», «10 char».
function groupText(tokens: readonly Token[]): string {
  let out = "";
  let prev: Token | undefined;
  for (const t of tokens) {
    const value =
      t.kind === "string"
        ? `'${t.text.replace(/'/g, "''")}'`
        : t.kind === "ident"
          ? `"${t.text}"`
          : t.text;
    const spaced = prev && prev.kind !== "punct" && t.kind !== "punct";
    out += (spaced ? " " : "") + value;
    prev = t;
  }
  return out;
}

// [db.]schema.name.
function qualified(c: Cursor): { name: string; schema?: string } | null {
  if (!isName(c.peek())) return null;
  const parts = [(c.next() as Token).text];
  while (c.isPunct(".") && isName(c.peek(1))) {
    c.next();
    parts.push((c.next() as Token).text);
  }
  const name = parts.at(-1) as string;
  const schema = parts.at(-2);
  return schema === undefined ? { name } : { name, schema };
}

// «(a, b DESC, …)»: the names in it.
function columnList(c: Cursor): string[] | null {
  const group = c.group();
  if (!group) return null;
  return splitTop(group)
    .map((part) => part[0])
    .filter(isName)
    .map((t) => t.text);
}

// Words that end a column's type.
const TYPE_STOP = new Set([
  "CONSTRAINT",
  "NOT",
  "NULL",
  "PRIMARY",
  "REFERENCES",
  "UNIQUE",
  "CHECK",
  "DEFAULT",
  "COLLATE",
  "GENERATED",
  "IDENTITY",
  "AUTO_INCREMENT",
  "AUTOINCREMENT",
  "COMMENT",
  "ON",
  "CHARSET",
  "AS",
  "KEY",
]);

// Words that end a DEFAULT's expression.
const EXPRESSION_STOP = new Set([
  "CONSTRAINT",
  "NOT",
  "NULL",
  "PRIMARY",
  "REFERENCES",
  "UNIQUE",
  "CHECK",
  "COLLATE",
  "GENERATED",
  "COMMENT",
  "ON",
  "AUTO_INCREMENT",
  "AUTOINCREMENT",
]);

// Words that name a skipped statement after its first («CREATE UNIQUE
// INDEX», «COMMENT ON TABLE»).
const LABEL_WORDS = new Set([
  "OR",
  "REPLACE",
  "UNIQUE",
  "INDEX",
  "SEQUENCE",
  "VIEW",
  "MATERIALIZED",
  "FUNCTION",
  "PROCEDURE",
  "TRIGGER",
  "TYPE",
  "EXTENSION",
  "SCHEMA",
  "DOMAIN",
  "ON",
  "COLUMN",
  "TABLE",
  "DATABASE",
  "ROLE",
  "USER",
  "POLICY",
  "RULE",
  "AGGREGATE",
  "CAST",
  "PUBLICATION",
  "CONSTRAINT",
  "EVENT",
  "SERVER",
  "TEMP",
  "TEMPORARY",
]);

function statementLabel(tokens: readonly Token[]): string {
  const words: string[] = [];
  for (const t of tokens) {
    if (t.kind !== "word" || (words.length > 0 && !LABEL_WORDS.has(t.up))) break;
    words.push(t.up);
    if (words.length === 3) break;
  }
  return words.join(" ") || quote((tokens[0] as Token).text, 20);
}

interface Reference {
  table: string;
  schema?: string;
  columns?: string[];
}

// A foreign key waiting for every table to be read.
interface Pending {
  table: DataTable;
  columns: string[];
  ref: Reference;
  line: number;
}

class Reader {
  tables: DataTable[] = [];
  errors: DiagramError[] = [];
  skipped: SkippedPart[] = [];
  pending: Pending[] = [];

  error(line: number, message: string, hint?: string) {
    this.errors.push({ line, message: `Строка ${line}: ${message}`, ...(hint && { hint }) });
  }

  skip(line: number, what: string) {
    this.skipped.push({ line, what });
  }

  statement(tokens: Token[]) {
    const c = new Cursor(tokens);
    const line = (tokens[0] as Token).line;
    if (c.eat("CREATE")) {
      c.eat("OR", "REPLACE");
      if (!c.eat("GLOBAL")) c.eat("LOCAL");
      if (!c.eat("TEMPORARY") && !c.eat("TEMP")) c.eat("UNLOGGED");
      if (c.eat("TABLE")) return this.createTable(c, line);
    } else if (c.eat("ALTER", "TABLE")) {
      return this.alterTable(c, line);
    }
    this.skip(line, statementLabel(tokens));
  }

  createTable(c: Cursor, line: number) {
    const ifNotExists = c.eat("IF", "NOT", "EXISTS");
    const name = qualified(c);
    if (!name) {
      this.error(
        line,
        "после CREATE TABLE нет имени таблицы",
        "Пишите «CREATE TABLE имя (колонка тип, …)».",
      );
      return;
    }
    if (!c.isPunct("(")) {
      // PARTITION OF, AS SELECT, OF type.
      const rest = c.peek();
      this.skip(line, `CREATE TABLE ${name.name}${rest?.kind === "word" ? ` ${rest.up}` : ""}`);
      return;
    }
    const open = (c.peek() as Token).line;
    const body = c.group();
    if (!body) {
      this.error(
        open,
        `не закрыта скобка в CREATE TABLE «${name.name}»`,
        "Список колонок кончается «)» перед «;».",
      );
      return;
    }
    const twin = this.tables.find(
      (t) => t.name.toLowerCase() === name.name.toLowerCase() && sameSchema(t.schema, name.schema),
    );
    if (twin) {
      if (ifNotExists) this.skip(line, `CREATE TABLE IF NOT EXISTS ${name.name}`);
      else this.error(line, `таблица «${name.name}» уже объявлена`, "Уберите повтор.");
      return;
    }
    const table: DataTable = { ...name, columns: [] };
    this.tables.push(table);
    for (const element of splitTop(body)) this.element(table, element);
  }

  element(table: DataTable, tokens: Token[]) {
    const c = new Cursor(tokens);
    const first = tokens[0] as Token;
    const line = first.line;
    if (first.kind === "word") {
      switch (first.up) {
        case "CONSTRAINT":
        case "PRIMARY":
        case "UNIQUE":
        case "FOREIGN":
        case "CHECK":
          return this.tableConstraint(c, table, line);
        case "EXCLUDE":
          if (c.is("USING", 1) || c.isPunct("(", 1)) return this.skip(line, "EXCLUDE");
          break;
        case "KEY":
        case "INDEX":
        case "FULLTEXT":
        case "SPATIAL":
          if (mysqlIndex(c)) return this.skip(line, `${first.up} ${table.name}`);
          break;
        case "LIKE":
          return this.skip(line, `LIKE в ${table.name}`);
        case "PERIOD":
          if (c.is("FOR", 1)) return this.skip(line, "PERIOD FOR");
          break;
      }
    }
    if (isName(first)) return this.column(table, c);
    this.error(line, `не понял «${quote(groupText(tokens))}» в таблице «${table.name}»`);
  }

  column(table: DataTable, c: Cursor) {
    const nameToken = c.next() as Token;
    const name = nameToken.text;
    const line = nameToken.line;
    const type = readType(c);
    if (!type) {
      if (c.is("AS")) return this.skip(line, `вычисляемая колонка ${name}`);
      this.error(line, `у колонки «${name}» нет типа`, "Пишите «имя тип», например «id bigint».");
      return;
    }
    if (findColumn(table, name)) {
      this.error(line, `колонка «${name}» уже есть в таблице «${table.name}»`);
      return;
    }
    const column: DataColumn = { name, type };
    table.columns.push(column);
    while (!c.done) {
      const t = c.next() as Token;
      if (t.kind === "punct" && t.text === "(") {
        c.i--;
        skipGroup(c);
        continue;
      }
      if (t.kind !== "word") continue;
      switch (t.up) {
        case "CONSTRAINT":
          if (isName(c.peek()) && !CONSTRAINT_WORDS.has((c.peek() as Token).up)) c.next();
          break;
        case "NOT":
          if (c.eat("NULL")) column.nullable = false;
          break;
        case "PRIMARY":
          c.eat("KEY");
          column.pk = true;
          break;
        case "UNIQUE":
          c.eat("KEY");
          column.unique = true;
          break;
        case "REFERENCES": {
          const ref = readReference(c);
          if (ref) this.pending.push({ table, columns: [name], ref, line: t.line });
          break;
        }
        case "DEFAULT":
          skipExpression(c);
          break;
        case "CHECK":
          c.group();
          this.skip(t.line, `CHECK ${name}`);
          break;
        case "COLLATE":
          qualified(c);
          break;
        case "GENERATED":
          while (!c.done && !c.is("AS")) c.next();
          c.eat("AS");
          if (c.eat("IDENTITY")) c.group();
          else {
            c.group();
            if (!c.eat("STORED")) c.eat("VIRTUAL");
          }
          break;
        case "COMMENT":
          if (c.peek()?.kind === "string") c.next();
          break;
        case "ON":
          if (c.eat("UPDATE") || c.eat("DELETE")) skipExpression(c);
          break;
        case "CHARACTER":
          if (c.eat("SET")) c.next();
          break;
        case "CHARSET":
          c.next();
          break;
      }
    }
  }

  tableConstraint(c: Cursor, table: DataTable, line: number) {
    if (c.eat("CONSTRAINT") && isName(c.peek()) && !CONSTRAINT_WORDS.has((c.peek() as Token).up)) {
      c.next();
    }
    if (c.eat("PRIMARY")) {
      c.eat("KEY");
      if (!c.eat("CLUSTERED")) c.eat("NONCLUSTERED");
      for (const column of this.columns(c, table, line, "PRIMARY KEY")) column.pk = true;
      return;
    }
    if (c.eat("UNIQUE")) {
      if (!c.eat("KEY")) c.eat("INDEX");
      if (!c.eat("CLUSTERED")) c.eat("NONCLUSTERED");
      if (isName(c.peek()) && c.isPunct("(", 1)) c.next();
      if (!c.eat("NULLS", "NOT", "DISTINCT")) c.eat("NULLS", "DISTINCT");
      const columns = this.columns(c, table, line, "UNIQUE");
      if (columns.length === 1) (columns[0] as DataColumn).unique = true;
      else if (columns.length > 1) {
        this.skip(line, `UNIQUE (${columns.map((col) => col.name).join(", ")})`);
      }
      return;
    }
    if (c.eat("FOREIGN")) {
      c.eat("KEY");
      const columns = this.columns(c, table, line, "FOREIGN KEY");
      if (columns.length === 0) return;
      if (!c.eat("REFERENCES")) {
        this.error(
          line,
          "после FOREIGN KEY нет REFERENCES",
          "Например: FOREIGN KEY (a) REFERENCES t (id).",
        );
        return;
      }
      const ref = readReference(c);
      if (!ref) {
        this.error(line, "после REFERENCES нет имени таблицы");
        return;
      }
      if (ref.columns && ref.columns.length !== columns.length) {
        this.error(
          line,
          `в FOREIGN KEY ${plural(columns.length, "колонка", "колонки", "колонок")}, а в REFERENCES — ${ref.columns.length}`,
          "Колонок должно быть поровну.",
        );
        return;
      }
      this.pending.push({ table, columns: columns.map((col) => col.name), ref, line });
      return;
    }
    if (c.is("CHECK") || c.is("EXCLUDE")) {
      this.skip(line, `${(c.peek() as Token).up} ${table.name}`);
      return;
    }
    const rest = c.tokens.slice(c.i);
    this.error(line, `не понял ограничение «${quote(groupText(rest))}» в таблице «${table.name}»`);
  }

  // A constraint's column list, each found in the table (an error names a
  // missing one).
  columns(c: Cursor, table: DataTable, line: number, what: string): DataColumn[] {
    const names = columnList(c);
    if (!names || names.length === 0) {
      this.error(line, `у ${what} нет списка колонок`, `Пишите «${what} (колонка, …)».`);
      return [];
    }
    const found: DataColumn[] = [];
    for (const name of names) {
      const column = findColumn(table, name);
      if (!column) {
        this.error(line, `в таблице «${table.name}» нет колонки «${name}»`);
        return [];
      }
      found.push(column);
    }
    return found;
  }

  alterTable(c: Cursor, line: number) {
    c.eat("IF", "EXISTS");
    c.eat("ONLY");
    const name = qualified(c);
    if (!name) {
      this.error(line, "после ALTER TABLE нет имени таблицы");
      return;
    }
    if (c.isPunct("*")) c.next();
    const table = findTable(this.tables, { table: name.name, schema: name.schema });
    for (const action of splitTop(c.tokens.slice(c.i))) {
      const a = new Cursor(action);
      const at = (action[0] as Token).line;
      if (a.eat("ADD")) {
        const constraint =
          a.is("CONSTRAINT") ||
          a.is("PRIMARY") ||
          a.is("UNIQUE") ||
          a.is("FOREIGN") ||
          a.is("CHECK") ||
          a.is("EXCLUDE");
        if (!table) {
          this.error(
            at,
            `таблица «${name.name}» не объявлена`,
            "ALTER TABLE должен идти после CREATE TABLE этой таблицы.",
          );
          return;
        }
        if (constraint) this.tableConstraint(a, table, at);
        else {
          a.eat("COLUMN");
          a.eat("IF", "NOT", "EXISTS");
          if (isName(a.peek())) this.column(table, a);
        }
        continue;
      }
      const words = action
        .slice(0, 2)
        .filter((t) => t.kind === "word")
        .map((t) => t.up);
      this.skip(at, `ALTER TABLE ${name.name} ${words.join(" ")}`.trim());
    }
  }

  // Foreign keys, once every table is read: the referenced table (see
  // `findTable`) and its columns — its primary key when none are named.
  // A table not in the script keeps the names as written.
  resolve() {
    for (const p of this.pending) {
      const target = findTable(this.tables, p.ref, p.table.schema);
      let columns = p.ref.columns;
      if (!columns) {
        const keys = target?.columns.filter((col) => col.pk).map((col) => col.name) ?? [];
        if (keys.length === 0 || keys.length !== p.columns.length) {
          this.skip(p.line, `REFERENCES ${p.ref.table}: колонка не указана`);
          continue;
        }
        columns = keys;
      }
      if (target) {
        const found = columns.map((name) => findColumn(target, name));
        const missing = columns.find((_, k) => !found[k]);
        if (missing !== undefined) {
          this.error(p.line, `в таблице «${target.name}» нет колонки «${missing}»`);
          continue;
        }
        columns = found.map((col) => (col as DataColumn).name);
      }
      const schema = target ? target.schema : p.ref.schema;
      p.columns.forEach((name, k) => {
        const column = findColumn(p.table, name) as DataColumn;
        if (column.fk) {
          this.skip(p.line, `второй внешний ключ колонки ${column.name}`);
          return;
        }
        column.fk = {
          table: target ? target.name : p.ref.table,
          ...(schema !== undefined && { schema }),
          column: columns[k] as string,
        };
      });
    }
    for (const table of this.tables) {
      for (const column of table.columns) if (column.pk) delete column.nullable;
    }
  }
}

const CONSTRAINT_WORDS = new Set([
  "PRIMARY",
  "UNIQUE",
  "FOREIGN",
  "CHECK",
  "EXCLUDE",
  "NOT",
  "NULL",
]);

const sameSchema = (a: string | undefined, b: string | undefined) =>
  (a ?? "").toLowerCase() === (b ?? "").toLowerCase();

// A MySQL index line («KEY idx (a)», «INDEX (a)»), not a column named «key»
// («key varchar(255)»: a number in its parentheses).
function mysqlIndex(c: Cursor): boolean {
  let k = 1;
  if (isName(c.peek(k)) && !c.isPunct("(", k)) k++;
  if (c.is("USING", k)) return true;
  return c.isPunct("(", k) && isName(c.peek(k + 1));
}

// A column's type: words, «(…)», «[…]», «schema.type».
function readType(c: Cursor): string {
  const parts: string[] = [];
  const append = (text: string) => {
    parts[parts.length - 1] = `${parts.at(-1) ?? ""}${text}`;
  };
  while (!c.done) {
    const t = c.peek() as Token;
    if (t.kind === "word" && (TYPE_STOP.has(t.up) || (t.up === "CHARACTER" && c.is("SET", 1)))) {
      break;
    }
    if (t.kind === "punct") {
      if (parts.length === 0) break;
      if (t.text === "(") {
        const group = c.group();
        if (!group) break;
        append(`(${groupText(group)})`);
        continue;
      }
      if (t.text === "[") {
        const close = c.tokens.findIndex((u, k) => k > c.i && u.kind === "punct" && u.text === "]");
        if (close < 0) break;
        append(`[${groupText(c.tokens.slice(c.i + 1, close))}]`);
        c.i = close + 1;
        continue;
      }
      if (t.text === "." && isName(c.peek(1))) {
        c.next();
        append(`.${(c.next() as Token).text}`);
        continue;
      }
      break;
    }
    if (t.kind !== "word" && t.kind !== "ident") break;
    parts.push(t.text);
    c.next();
  }
  return parts.join(" ");
}

// REFERENCES [schema.]table [(columns)] [MATCH …] [ON DELETE|UPDATE …]
// [[NOT] DEFERRABLE] [INITIALLY …].
function readReference(c: Cursor): Reference | null {
  const name = qualified(c);
  if (!name) return null;
  const columns = c.isPunct("(") ? (columnList(c) ?? undefined) : undefined;
  for (;;) {
    if (c.eat("MATCH")) c.next();
    else if (c.is("ON") && (c.is("DELETE", 1) || c.is("UPDATE", 1))) {
      c.i += 2;
      if (c.eat("NO", "ACTION") || c.eat("CASCADE") || c.eat("RESTRICT")) continue;
      if (c.eat("SET", "NULL") || c.eat("SET", "DEFAULT")) {
        if (c.isPunct("(")) c.group();
      }
    } else if (c.eat("DEFERRABLE") || c.eat("NOT", "DEFERRABLE")) continue;
    else if (c.eat("INITIALLY")) c.next();
    else if (c.eat("NOT", "VALID") || c.eat("NOT", "ENFORCED") || c.eat("ENFORCED")) continue;
    else break;
  }
  return {
    table: name.name,
    ...(name.schema !== undefined && { schema: name.schema }),
    ...(columns && { columns }),
  };
}

// A DEFAULT's expression: its first term, then up to the next constraint.
function skipExpression(c: Cursor) {
  if (c.isPunct("(")) c.group();
  else {
    c.next();
    if (c.isPunct("(")) c.group();
  }
  while (!c.done) {
    const t = c.peek() as Token;
    if (t.kind === "word" && EXPRESSION_STOP.has(t.up)) break;
    if (t.kind === "punct" && t.text === "(") skipGroup(c);
    else c.next();
  }
}

// Past the «(…)» the cursor is on, or past the «(» when it is not closed.
function skipGroup(c: Cursor) {
  if (!c.group()) c.next();
}

// The tables of a DDL script (see the top). Relations come from the foreign
// keys; a primary key column has no `nullable`.
export function parseDdl(text: string): DataModelParse {
  const { statements, errors } = splitStatements(text);
  const reader = new Reader();
  reader.errors.push(...errors);
  for (const statement of statements) reader.statement(statement);
  reader.resolve();
  if (reader.tables.length === 0 && reader.errors.length === 0) {
    reader.errors.push({
      line: 1,
      message: "В тексте нет CREATE TABLE",
      hint: "Вставьте определения таблиц: CREATE TABLE имя (колонка тип, …);",
    });
  }
  return {
    model: { tables: reader.tables, relations: relationsFromKeys(reader.tables) },
    errors: reader.errors.sort((a, b) => a.line - b.line),
    skipped: reader.skipped.sort((a, b) => a.line - b.line),
  };
}

// --- writing ---

// PostgreSQL's reserved words, and the ones the reader takes as a line's
// keyword: quoted when they are names.
const RESERVED = new Set(
  (
    "all analyse analyze and any array as asc asymmetric both case cast check collate column " +
    "constraint create current_catalog current_date current_role current_time current_timestamp " +
    "current_user default deferrable desc distinct do else end except false fetch for foreign " +
    "from grant group having in initially intersect into lateral leading limit localtime " +
    "localtimestamp not null offset on only or order placing primary references returning " +
    "select session_user some symmetric table then to trailing true union unique user using " +
    "variadic when where window with key index fulltext spatial like exclude period go"
  ).split(" "),
);

// A name as PostgreSQL needs it: bare when lower case and plain, else quoted.
export function sqlName(name: string): string {
  return /^[a-z_][a-z0-9_$]*$/.test(name) && !RESERVED.has(name)
    ? name
    : `"${name.replace(/"/g, '""')}"`;
}

const tableName = (t: { name: string; schema?: string }) =>
  t.schema !== undefined ? `${sqlName(t.schema)}.${sqlName(t.name)}` : sqlName(t.name);

// The model as PostgreSQL: a CREATE TABLE per table in order, a one-column
// primary key and NOT NULL / UNIQUE on their columns, a composite primary
// key and the foreign keys as table constraints — a key to a table further
// on as ALTER TABLE at the end, so the script runs as it is. Relations
// without a key are noted in comments. A column without a type gets «text».
export function toDdl(model: DataModelSource): string {
  const blocks: string[] = [];
  const later: string[] = [];
  model.tables.forEach((table, index) => {
    const keys = table.columns.filter((col) => col.pk);
    const lines = table.columns.map((col) => {
      let line = `    ${sqlName(col.name)} ${col.type.trim() || "text"}`;
      if (col.pk && keys.length === 1) line += " PRIMARY KEY";
      if (col.nullable === false && !col.pk) line += " NOT NULL";
      if (col.unique && !(col.pk && keys.length === 1)) line += " UNIQUE";
      return line;
    });
    if (keys.length > 1)
      lines.push(`    PRIMARY KEY (${keys.map((k) => sqlName(k.name)).join(", ")})`);
    for (const col of table.columns) {
      if (!col.fk) continue;
      const target = findTable(model.tables, col.fk, table.schema);
      const ref = tableName({ name: col.fk.table, schema: col.fk.schema });
      const key = `FOREIGN KEY (${sqlName(col.name)}) REFERENCES ${ref} (${sqlName(col.fk.column)})`;
      if (target && model.tables.indexOf(target) > index) {
        later.push(`ALTER TABLE ${tableName(table)} ADD ${key};`);
      } else lines.push(`    ${key}`);
    }
    blocks.push(`CREATE TABLE ${tableName(table)} (\n${lines.join(",\n")}\n);`);
  });
  if (later.length > 0) blocks.push(later.join("\n"));
  const loose = model.relations.filter((r) => r.from.column === undefined);
  if (loose.length > 0) {
    blocks.push(
      loose
        .map(
          (r) =>
            `-- Связь без внешнего ключа: ${r.from.table} ${r.cardinality} ${r.to.table}${r.label ? ` «${r.label}»` : ""}`,
        )
        .join("\n"),
    );
  }
  return `${blocks.join("\n\n")}\n`;
}

// --- detection ---

const DDL_START =
  /^(create|alter|set|select|drop|begin|start|comment|grant|revoke|use|pragma|\\[a-z]+)\b/i;
const CREATE_TABLE =
  /\bcreate\s+(?:or\s+replace\s+)?(?:(?:global|local)\s+)?(?:(?:temp|temporary|unlogged)\s+)?table\s+(?:if\s+not\s+exists\s+)?(?:"[^"\n]*"|`[^`\n]*`|\[[^\]\n]*\]|[\w$]+)(?:\s*\.\s*(?:"[^"\n]*"|`[^`\n]*`|\[[^\]\n]*\]|[\w$]+))*\s*\(/i;

// Whether a text looks like a DDL script (a cheap check for a paste): it
// starts, past comments, with an SQL statement and has a CREATE TABLE.
export function looksLikeDdl(text: string): boolean {
  const head = text
    .slice(0, 200_000)
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .trimStart();
  return DDL_START.test(head) && CREATE_TABLE.test(head);
}
