// The block catalog (pure) for the «+ Вставить» palette and the smart block:
// the library's forms as blocks («Сервис», «База данных», «Внешняя система»…),
// each in its palette section, with a style preset where its kind has a tone
// (the flowchart's). Found by name, alias (Russian, English, short forms),
// word, first letters («бд» → «База данных») or a part of the name, «ё» as
// «е», and typed in the wrong keyboard layout too («ыукмшсу» → service).
// No technologies (PostgreSQL, Kafka…): a block gets its logo from the
// project's icons, by the user's decision.
import type { ShapeKind } from "./shapes";

export interface CatalogBlock {
  id: string;
  // What the user sees: «Сервис», «База данных».
  name: string;
  // Other names it is found by: Russian and English, short forms («бд»,
  // «db»). Lower case.
  aliases: string[];
  // The palette's section.
  group: CatalogGroup;
  // The library form it is drawn with.
  kind: ShapeKind;
  // A built-in style preset id (`BUILT_IN_PRESETS`); absent: the user's
  // default style.
  preset?: string;
}

// The palette's sections, in order.
export const CATALOG_GROUPS = ["Основные", "Сеть", "Люди и устройства", "Блок-схема"] as const;
export type CatalogGroup = (typeof CATALOG_GROUPS)[number];

const group = (name: CatalogGroup, entries: Omit<CatalogBlock, "group">[]): CatalogBlock[] =>
  entries.map((entry) => ({ ...entry, group: name }));

// One block per library form (and «Внешняя система»).
export const CATALOG: readonly CatalogBlock[] = [
  ...group("Основные", [
    {
      id: "service",
      name: "Сервис",
      kind: "service",
      aliases: [
        "service",
        "микросервис",
        "microservice",
        "приложение",
        "application",
        "app",
        "апи",
        "api",
        "бэкенд",
        "бекенд",
        "backend",
        "веб-приложение",
        "web app",
        "модуль",
      ],
    },
    {
      id: "database",
      name: "База данных",
      kind: "database",
      aliases: ["бд", "субд", "база", "db", "database", "dbms", "rdbms", "sql"],
    },
    {
      id: "queue",
      name: "Очередь",
      kind: "queue",
      aliases: [
        "queue",
        "mq",
        "message queue",
        "очередь сообщений",
        "брокер",
        "broker",
        "шина",
        "bus",
        "топик",
        "topic",
      ],
    },
    {
      id: "storage",
      name: "Хранилище",
      kind: "storage",
      aliases: [
        "storage",
        "файлы",
        "files",
        "файловое хранилище",
        "объектное хранилище",
        "object storage",
        "bucket",
        "бакет",
        "диск",
        "disk",
        "nas",
        "blob",
      ],
    },
    {
      id: "cache",
      name: "Кэш",
      kind: "cache",
      aliases: ["кеш", "cache", "кэширование", "in-memory"],
    },
    {
      id: "server",
      name: "Сервер",
      kind: "server",
      aliases: [
        "server",
        "хост",
        "host",
        "vm",
        "вм",
        "виртуальная машина",
        "virtual machine",
        "bare metal",
        "железо",
      ],
    },
    {
      id: "balancer",
      name: "Балансировщик",
      kind: "balancer",
      aliases: [
        "balancer",
        "load balancer",
        "балансировщик нагрузки",
        "балансер",
        "lb",
        "ingress",
        "прокси",
        "proxy",
        "reverse proxy",
      ],
    },
    {
      id: "user",
      name: "Пользователь",
      kind: "user",
      aliases: [
        "user",
        "юзер",
        "человек",
        "person",
        "клиент",
        "client",
        "актор",
        "actor",
        "оператор",
        "operator",
        "сотрудник",
        "employee",
      ],
    },
    {
      id: "external",
      name: "Внешняя система",
      kind: "service",
      preset: "solid-gray",
      aliases: [
        "external",
        "external system",
        "внешний сервис",
        "external service",
        "смежная система",
        "сторонняя система",
        "third party",
        "партнёр",
        "partner",
        "интеграция",
        "integration",
        "контрагент",
      ],
    },
    {
      id: "cloud",
      name: "Облако",
      kind: "cloud",
      aliases: [
        "cloud",
        "облачный провайдер",
        "aws",
        "azure",
        "gcp",
        "yandex cloud",
        "яндекс облако",
        "vk cloud",
      ],
    },
    {
      // Not «Контейнер»: that is the box holding blocks.
      id: "container",
      name: "Контейнер приложения",
      kind: "container",
      aliases: ["container", "контейнер", "pod", "под", "образ", "image"],
    },
  ]),
  ...group("Сеть", [
    { id: "router", name: "Роутер", kind: "router", aliases: ["router", "маршрутизатор"] },
    { id: "switch", name: "Коммутатор", kind: "switch", aliases: ["switch", "свитч", "свич"] },
    {
      id: "internet",
      name: "Интернет",
      kind: "internet",
      aliases: ["internet", "сеть", "network", "web", "www", "веб", "внешняя сеть"],
    },
    {
      id: "firewall",
      name: "Файрвол",
      kind: "firewall",
      aliases: [
        "firewall",
        "межсетевой экран",
        "мсэ",
        "брандмауэр",
        "фаервол",
        "waf",
        "ngfw",
        "iptables",
      ],
    },
  ]),
  ...group("Люди и устройства", [
    {
      id: "users",
      name: "Группа пользователей",
      kind: "users",
      aliases: [
        "users",
        "пользователи",
        "люди",
        "people",
        "команда",
        "team",
        "группа",
        "group",
        "клиенты",
        "customers",
        "отдел",
      ],
    },
    {
      id: "computer",
      name: "Компьютер",
      kind: "computer",
      aliases: [
        "computer",
        "пк",
        "pc",
        "desktop",
        "десктоп",
        "монитор",
        "рабочая станция",
        "workstation",
        "арм",
        "браузер",
        "browser",
      ],
    },
    { id: "laptop", name: "Ноутбук", kind: "laptop", aliases: ["laptop", "notebook", "ноут"] },
    {
      id: "phone",
      name: "Телефон",
      kind: "phone",
      aliases: [
        "phone",
        "mobile",
        "смартфон",
        "smartphone",
        "мобильный",
        "мобильное приложение",
        "mobile app",
        "ios",
        "android",
        "планшет",
        "tablet",
      ],
    },
  ]),
  ...group("Блок-схема", [
    {
      id: "process",
      name: "Шаг",
      kind: "process",
      preset: "solid-blue",
      aliases: ["процесс", "process", "действие", "action", "step", "этап"],
    },
    {
      id: "decision",
      name: "Решение",
      kind: "decision",
      preset: "solid-yellow",
      aliases: ["decision", "условие", "condition", "ромб", "если", "if", "развилка", "ветвление"],
    },
    {
      id: "document",
      name: "Документ",
      kind: "document",
      preset: "solid-gray",
      aliases: ["document", "отчёт", "report", "файл", "file", "doc"],
    },
    {
      id: "terminator",
      name: "Начало и конец",
      kind: "terminator",
      preset: "solid-gray",
      aliases: ["начало", "конец", "старт", "стоп", "start", "end", "stop", "terminator"],
    },
    {
      id: "manual-input",
      name: "Ручной ввод",
      kind: "manual-input",
      preset: "solid-gray",
      aliases: ["manual input", "ввод", "input", "ввод данных", "форма", "form"],
    },
  ]),
];

const BY_ID = new Map(CATALOG.map((block) => [block.id, block]));

export function catalogBlock(id: string): CatalogBlock | undefined {
  return BY_ID.get(id);
}

export interface CatalogSection {
  name: CatalogGroup;
  blocks: CatalogBlock[];
}

// The palette's «Блоки» tab: the sections in order.
export function catalogGroups(): CatalogSection[] {
  return CATALOG_GROUPS.map((name) => ({
    name,
    blocks: CATALOG.filter((block) => block.group === name),
  }));
}

// --- text ---

// Lower case, «ё» as «е», single spaces.
export function foldText(text: string): string {
  return text.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
}

// Letters and digits only («веб-приложение» → «вебприложение»).
const compact = (folded: string) => folded.replace(/[^\p{L}\p{N}]+/gu, "");

const wordsOf = (folded: string) => [...folded.matchAll(/[\p{L}\p{N}]+/gu)];

// The same keys on the other layout: Russian ЙЦУКЕН ↔ US QWERTY.
const US = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
const RU = "йцукенгшщзхъфывапролджэячсмитьбюё";
const RU_TO_US = new Map([...RU].map((ch, i) => [ch, US[i] as string]));
const US_TO_RU = new Map([...US].map((ch, i) => [ch, RU[i] as string]));

// The query as if typed on the other layout («ыукмшсу» → «service»,
// «cthdbc» → «сервис»); null when it has letters of both scripts or none.
export function swapLayout(query: string): string | null {
  const text = query.toLowerCase();
  const cyrillic = /[а-яё]/.test(text);
  const latin = /[a-z]/.test(text);
  if (cyrillic === latin) return null;
  const map = cyrillic ? RU_TO_US : US_TO_RU;
  return [...text].map((ch) => map.get(ch) ?? ch).join("");
}

// --- search ---

export interface CatalogMatch {
  block: CatalogBlock;
  // Character ranges of the name to set in bold.
  marks: [number, number][];
  // The alias it was found by, when not by its name.
  alias?: string;
}

interface Keys {
  name: string;
  nameCompact: string;
  words: RegExpExecArray[];
  aliases: { text: string; folded: string; compact: string }[];
}

const KEYS = new Map<CatalogBlock, Keys>(
  CATALOG.map((block) => {
    const name = foldText(block.name);
    return [
      block,
      {
        name,
        nameCompact: compact(name),
        words: wordsOf(name),
        aliases: block.aliases.map((text) => {
          const folded = foldText(text);
          return { text, folded, compact: compact(folded) };
        }),
      },
    ];
  }),
);

// The range of `name` holding its letters and digits number `from`…`to`
// (exclusive) — for marks found on the compact form.
function compactRange(name: string, from: number, to: number): [number, number] {
  let count = 0;
  let start = 0;
  for (let i = 0; i < name.length; i++) {
    if (!/[\p{L}\p{N}]/u.test(name[i] as string)) continue;
    if (count === from) start = i;
    count++;
    if (count === to) return [start, i + 1];
  }
  return [start, name.length];
}

// Tiers, best first: the exact name, the name's start, an alias (exact,
// then its start), a word inside the name, first letters, a part of the
// name or an alias.
const EXACT = 7;
const NAME_PREFIX = 6;
const ALIAS = 5;
const WORD = 4;
const INITIALS = 3;
const PART = 2;

interface Score {
  tier: number;
  // Within a tier: an exact alias before an alias's start, a part of the
  // name before a part of an alias.
  sub: number;
  marks: [number, number][];
  alias?: string;
}

// `q` is folded and not empty.
function scoreBlock(keys: Keys, q: string): Score | null {
  // Without its signs («node js» is «Node.js»), from two characters on.
  const letters = compact(q);
  const qc = letters.length > 1 ? letters : "";
  if (keys.name === q || (qc !== "" && keys.nameCompact === qc)) {
    return { tier: EXACT, sub: 0, marks: [[0, keys.name.length]] };
  }
  if (keys.name.startsWith(q)) return { tier: NAME_PREFIX, sub: 0, marks: [[0, q.length]] };
  if (qc !== "" && keys.nameCompact.startsWith(qc)) {
    return { tier: NAME_PREFIX, sub: 0, marks: [compactRange(keys.name, 0, qc.length)] };
  }
  let alias: Score | null = null;
  for (const a of keys.aliases) {
    if (a.folded === q || (qc !== "" && a.compact === qc)) {
      return { tier: ALIAS, sub: 1, marks: [], alias: a.text };
    }
    if (!alias && (a.folded.startsWith(q) || (qc !== "" && a.compact.startsWith(qc)))) {
      alias = { tier: ALIAS, sub: 0, marks: [], alias: a.text };
    }
  }
  if (alias) return alias;
  for (const word of keys.words.slice(1)) {
    const at = word.index ?? 0;
    if (keys.name.startsWith(q, at)) return { tier: WORD, sub: 0, marks: [[at, at + q.length]] };
  }
  const initials = q.replace(/\s+/g, "");
  if (initials.length > 1 && initials.length <= keys.words.length) {
    if ([...initials].every((ch, i) => keys.words[i]?.[0].startsWith(ch))) {
      const marks = keys.words
        .slice(0, initials.length)
        .map((w): [number, number] => [w.index ?? 0, (w.index ?? 0) + 1]);
      return { tier: INITIALS, sub: 0, marks };
    }
  }
  const at = keys.name.indexOf(q);
  if (at >= 0) return { tier: PART, sub: 1, marks: [[at, at + q.length]] };
  if (qc !== "" && keys.nameCompact.includes(qc)) {
    const from = keys.nameCompact.indexOf(qc);
    return { tier: PART, sub: 1, marks: [compactRange(keys.name, from, from + qc.length)] };
  }
  for (const a of keys.aliases) {
    if (a.folded.includes(q) || (qc !== "" && a.compact.includes(qc))) {
      return { tier: PART, sub: 0, marks: [], alias: a.text };
    }
  }
  return null;
}

// Higher keys first.
function compareKeys(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (b[i] ?? 0) - (a[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

// Blocks for a query, best first (see the tiers above), ties in the
// catalog's order. What the query finds as typed comes first, then what it
// finds typed on the other layout (tried from two characters on: «ыукмшсу»
// is «service»). An empty query gives the whole catalog.
export function searchCatalog(query: string, limit = Number.POSITIVE_INFINITY): CatalogMatch[] {
  const q = foldText(query);
  if (!q) return CATALOG.slice(0, limit).map((block) => ({ block, marks: [] }));
  // Not a swap that starts with a sign («бд» → «,l»).
  const swapped = q.length > 1 ? swapLayout(q) : null;
  const variants = swapped && /^[\p{L}\p{N}]/u.test(swapped) ? [q, foldText(swapped)] : [q];
  const scored: { match: CatalogMatch; key: number[] }[] = [];
  for (const [index, block] of CATALOG.entries()) {
    const keys = KEYS.get(block) as Keys;
    let best: { score: Score; key: number[] } | null = null;
    for (const [v, variant] of variants.entries()) {
      const score = scoreBlock(keys, variant);
      if (!score) continue;
      const key = [v === 0 ? 1 : 0, score.tier, score.sub, -index];
      if (!best || compareKeys(key, best.key) < 0) best = { score, key };
    }
    if (!best) continue;
    const { marks, alias } = best.score;
    scored.push({ match: { block, marks, ...(alias && { alias }) }, key: best.key });
  }
  return scored
    .sort((a, b) => compareKeys(a.key, b.key))
    .slice(0, limit)
    .map((s) => s.match);
}

// --- the smart block ---

// Common words that name a block only as its whole name: «Интернет» is the
// internet, «Интернет-магазин» is not; «Клиент» is a user, «HTTP client»
// is not.
const LOOSE = new Set(
  [
    "база",
    "сеть",
    "network",
    "web",
    "веб",
    "www",
    "интернет",
    "internet",
    "клиент",
    "client",
    "клиенты",
    "customers",
    "группа",
    "group",
    "команда",
    "team",
    "люди",
    "people",
    "отдел",
    "человек",
    "person",
    "оператор",
    "operator",
    "сотрудник",
    "employee",
    "под",
    "образ",
    "image",
    "файлы",
    "files",
    "файл",
    "file",
    "диск",
    "disk",
    "форма",
    "form",
    "ввод",
    "input",
    "начало",
    "конец",
    "старт",
    "стоп",
    "start",
    "end",
    "stop",
    "если",
    "if",
    "условие",
    "condition",
    "действие",
    "action",
    "этап",
    "step",
    "шаг",
    "процесс",
    "process",
    "решение",
    "decision",
    "документ",
    "document",
    "doc",
    "отчёт",
    "report",
    "ромб",
    "монитор",
    "браузер",
    "browser",
    "desktop",
    "хост",
    "host",
    "железо",
    "интеграция",
    "integration",
    "партнёр",
    "partner",
    "контрагент",
    "bucket",
    "blob",
    "sql",
  ].map(foldText),
);

interface MatchKeys {
  // Name and aliases as words joined by single spaces, and compact.
  words: Set<string>;
  compact: Set<string>;
}

const MATCH_KEYS = new Map<CatalogBlock, MatchKeys>(
  CATALOG.map((block) => {
    const texts = [block.name, ...block.aliases].map(foldText);
    return [
      block,
      {
        words: new Set(
          texts.map((t) =>
            wordsOf(t)
              .map((w) => w[0])
              .join(" "),
          ),
        ),
        compact: new Set(texts.map(compact).filter(Boolean)),
      },
    ];
  }),
);

function matchWords(tokens: readonly string[]): CatalogBlock | null {
  if (tokens.length === 0) return null;
  const whole = tokens.join(" ");
  let best: { block: CatalogBlock; key: number[] } | null = null;
  for (const [index, block] of CATALOG.entries()) {
    const keys = MATCH_KEYS.get(block) as MatchKeys;
    let key: number[] | null = null;
    if (keys.words.has(whole) || keys.compact.has(tokens.join(""))) {
      key = [2, tokens.length, 0, -index];
    } else {
      // A word or a run of up to three words in it.
      for (let n = Math.min(3, tokens.length - 1); n >= 1 && !key; n--) {
        for (let start = 0; start + n <= tokens.length && !key; start++) {
          const run = tokens.slice(start, start + n);
          const words = run.join(" ");
          if (LOOSE.has(words)) continue;
          if (keys.words.has(words) || (n > 1 && keys.compact.has(run.join("")))) {
            key = [1, n, -start, -index];
          }
        }
      }
    }
    if (key && (!best || compareKeys(key, best.key) < 0)) best = { block, key };
  }
  return best?.block ?? null;
}

// The block a typed block name stands for, when it says so plainly: the
// whole name is a block's name or alias («БД» → База данных), or a word or a
// run of words in it is («БД заказов» → База данных, «Мобильное приложение»
// → Телефон) — more words before fewer, earlier before later; common
// words count only as the whole name (`LOOSE`). Null when nothing is a
// confident match: no guessing from a part of a word. The name as if typed
// on the other layout is tried last.
export function catalogMatch(name: string): CatalogBlock | null {
  const folded = foldText(name);
  const found = matchWords(wordsOf(folded).map((w) => w[0]));
  if (found) return found;
  const swapped = swapLayout(folded);
  return swapped ? matchWords(wordsOf(foldText(swapped)).map((w) => w[0])) : null;
}
