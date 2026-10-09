// The shape library (pure): block outlines beyond rectangle, ellipse and
// triangle — infrastructure, network, devices and people, flowchart. A block
// of type "shape" draws its `kind`'s outline in its box with the block's own
// fill, border, text and icons. Outlines come from the design (120×72 SVG
// paths) or are built for the box, so caps, slants and roundings keep their
// size when the block is stretched; pictograms (people, devices, router,
// internet) keep their proportions in the middle of the box.
import { type Box, GRID, type Point } from "./geometry";
import { ellipsePath, parsePath, rectPath, type Subpath } from "./svg-path";

export const SHAPE_KINDS = [
  "database",
  "server",
  "service",
  "queue",
  "cache",
  "storage",
  "cloud",
  "container",
  "router",
  "balancer",
  "firewall",
  "switch",
  "internet",
  "computer",
  "laptop",
  "phone",
  "user",
  "users",
  "process",
  "decision",
  "document",
  "terminator",
  "manual-input",
] as const;
export type ShapeKind = (typeof SHAPE_KINDS)[number];

// What the library offers: the basic types and the shapes.
export type ShapeId = "rect" | "ellipse" | "triangle" | ShapeKind;

export type ShapeCategory = "basic" | "infra" | "network" | "devices" | "flow";

export const SHAPE_CATEGORIES: { id: ShapeCategory; name: string; short: string }[] = [
  { id: "basic", name: "Основные", short: "Основные" },
  { id: "infra", name: "Инфраструктура", short: "Инфраструктура" },
  { id: "network", name: "Сеть", short: "Сеть" },
  { id: "devices", name: "Устройства и люди", short: "Устройства" },
  { id: "flow", name: "Блок-схема", short: "Блок-схема" },
];

export interface ShapeInfo {
  id: ShapeId;
  name: string;
  category: ShapeCategory;
  // Other words it is found by (lower case).
  aliases: string[];
  // Size of a new block (world px).
  size: [number, number];
}

export const SHAPES: readonly ShapeInfo[] = [
  {
    id: "rect",
    name: "Прямоугольник",
    category: "basic",
    aliases: ["блок", "rect", "box"],
    size: [160, 80],
  },
  {
    id: "ellipse",
    name: "Эллипс",
    category: "basic",
    aliases: ["круг", "овал", "circle", "ellipse"],
    size: [160, 96],
  },
  {
    id: "triangle",
    name: "Треугольник",
    category: "basic",
    aliases: ["triangle"],
    size: [128, 112],
  },
  {
    id: "database",
    name: "База данных",
    category: "infra",
    aliases: [
      "бд",
      "субд",
      "db",
      "database",
      "sql",
      "postgres",
      "postgresql",
      "mysql",
      "oracle",
      "mongo",
      "mongodb",
      "clickhouse",
      "mssql",
      "sqlite",
    ],
    size: [160, 112],
  },
  {
    id: "server",
    name: "Сервер",
    category: "infra",
    aliases: ["server", "хост", "host", "vm", "виртуальная машина"],
    size: [128, 112],
  },
  {
    id: "service",
    name: "Сервис",
    category: "infra",
    aliases: ["service", "микросервис", "приложение", "app", "api"],
    size: [160, 96],
  },
  {
    id: "queue",
    name: "Очередь",
    category: "infra",
    aliases: ["queue", "kafka", "rabbitmq", "rabbit", "брокер", "mq", "nats", "шина"],
    size: [160, 80],
  },
  {
    id: "cache",
    name: "Кэш",
    category: "infra",
    aliases: ["кеш", "cache", "redis", "memcached", "бд", "данные"],
    size: [160, 112],
  },
  {
    id: "storage",
    name: "Хранилище",
    category: "infra",
    aliases: ["storage", "s3", "minio", "bucket", "файлы", "бд", "данные", "объектное"],
    size: [160, 112],
  },
  {
    id: "cloud",
    name: "Облако",
    category: "infra",
    aliases: ["cloud", "aws", "azure", "gcp", "yandex cloud"],
    size: [160, 96],
  },
  {
    id: "container",
    name: "Контейнер",
    category: "infra",
    aliases: ["container", "docker", "pod", "kubernetes", "k8s"],
    size: [96, 96],
  },
  {
    id: "router",
    name: "Роутер",
    category: "network",
    aliases: ["router", "маршрутизатор"],
    size: [80, 80],
  },
  {
    id: "balancer",
    name: "Балансировщик",
    category: "network",
    aliases: ["balancer", "load balancer", "lb", "nginx", "haproxy", "ingress"],
    size: [160, 96],
  },
  {
    id: "firewall",
    name: "Файрвол",
    category: "network",
    aliases: ["firewall", "межсетевой экран", "брандмауэр", "waf"],
    size: [128, 80],
  },
  {
    id: "switch",
    name: "Коммутатор",
    category: "network",
    aliases: ["switch", "свитч"],
    size: [160, 64],
  },
  {
    id: "internet",
    name: "Интернет",
    category: "network",
    aliases: ["internet", "сеть", "web", "www", "глобус"],
    size: [80, 80],
  },
  {
    id: "computer",
    name: "Компьютер",
    category: "devices",
    aliases: ["пк", "pc", "desktop", "монитор", "рабочая станция"],
    size: [96, 80],
  },
  {
    id: "laptop",
    name: "Ноутбук",
    category: "devices",
    aliases: ["laptop", "notebook"],
    size: [112, 80],
  },
  {
    id: "phone",
    name: "Телефон",
    category: "devices",
    aliases: ["phone", "mobile", "смартфон", "мобильный"],
    size: [48, 80],
  },
  {
    id: "user",
    name: "Пользователь",
    category: "devices",
    aliases: ["user", "человек", "клиент", "актор", "actor", "оператор"],
    size: [64, 80],
  },
  {
    id: "users",
    name: "Группа",
    category: "devices",
    aliases: ["users", "люди", "команда", "пользователи", "team"],
    size: [96, 80],
  },
  {
    id: "process",
    name: "Процесс",
    category: "flow",
    aliases: ["process", "действие", "шаг"],
    size: [160, 80],
  },
  {
    id: "decision",
    name: "Решение",
    category: "flow",
    aliases: ["decision", "условие", "ромб", "если", "if"],
    size: [160, 112],
  },
  {
    id: "document",
    name: "Документ",
    category: "flow",
    aliases: ["document", "отчёт", "отчет", "файл"],
    size: [160, 96],
  },
  {
    id: "terminator",
    name: "Начало / конец",
    category: "flow",
    aliases: ["начало", "конец", "старт", "стоп", "terminator", "start", "end"],
    size: [160, 64],
  },
  {
    id: "manual-input",
    name: "Ручной ввод",
    category: "flow",
    aliases: ["ввод", "manual input", "input"],
    size: [160, 96],
  },
];

const INFO = new Map(SHAPES.map((shape) => [shape.id, shape]));

export function shapeInfo(id: ShapeId): ShapeInfo {
  return INFO.get(id) as ShapeInfo;
}

export function isShapeKind(value: unknown): value is ShapeKind {
  return typeof value === "string" && (SHAPE_KINDS as readonly string[]).includes(value);
}

// Pictograms keep their proportions in the middle of the box.
const PICTOGRAMS = new Set<ShapeKind>([
  "router",
  "internet",
  "computer",
  "laptop",
  "phone",
  "user",
  "users",
]);
// Shapes with a drawing inside (and people, devices): the label goes under
// the block instead of over the drawing.
const LABEL_BELOW = new Set<ShapeKind>([
  ...PICTOGRAMS,
  "container",
  "balancer",
  "firewall",
  "switch",
]);

export function labelBelow(kind: ShapeKind): boolean {
  return LABEL_BELOW.has(kind);
}

// --- geometry ---

export interface ShapeDrawing {
  // Filled and outlined, in order (later parts cover earlier ones); a part
  // that is not closed is filled as if it were, outlined open.
  parts: Subpath[];
  // Outlined only (dividers, arrows, ports).
  details: Subpath[];
  // Small dots in the border colour.
  dots: { x: number; y: number; r: number }[];
}

// Design drawings in the 120×72 viewBox (the library sheet).
interface Design {
  parts: string[];
  details?: string;
  dots?: [number, number, number][];
}

const DESIGNS: Partial<Record<ShapeKind, Design>> = {
  cloud: { parts: ["M34 64h54a20 20 0 0 0 4-39.6A28 28 0 0 0 38 18a22 22 0 0 0-4 46z"] },
  container: {
    parts: ["M60 4l42 16v32L60 68 18 52V20z"],
    details: "M18 20l42 16 42-16M60 36v32",
  },
  router: {
    parts: [ellipsePath(60, 36, 30)],
    details: "M60 16v40M40 36h40M55 21l5-5 5 5M55 51l5 5 5-5M45 31l-5 5 5 5M75 31l5 5-5 5",
  },
  balancer: {
    parts: [rectPath(8, 10, 104, 52, 6)],
    details: "M26 36h18M44 36l22-13h22M44 36h44M44 36l22 13h22",
  },
  firewall: {
    parts: [rectPath(10, 8, 100, 56, 3)],
    details:
      "M10 26.7h100M10 45.3h100M43 8v18.7M77 8v18.7M26 26.7v18.6M60 26.7v18.6M94 26.7v18.6M43 45.3V64M77 45.3V64",
  },
  switch: {
    parts: [rectPath(6, 20, 108, 32, 5)],
    details: [17, 32, 47, 62, 77, 92].map((x) => rectPath(x, 31, 9, 9, 1.5)).join(""),
  },
  internet: {
    parts: [ellipsePath(60, 36, 31)],
    details: `${ellipsePath(60, 36, 13, 31)}M31 25h58M31 47h58M60 5v62`,
  },
  computer: {
    parts: [rectPath(18, 4, 84, 48, 4)],
    details: "M50 52l-4 12h28l-4-12M38 66h44",
  },
  laptop: { parts: [rectPath(26, 6, 68, 44, 4), "M12 56h96l-6 10H18z"] },
  phone: { parts: [rectPath(42, 2, 36, 68, 7)], details: "M55 62h10" },
  user: { parts: [ellipsePath(60, 22, 14), "M32 68c0-16 12.5-24 28-24s28 8 28 24z"] },
  users: {
    parts: [
      ellipsePath(80, 20, 11),
      "M60 62c0-12 9-19 20-19s20 7 20 19z",
      ellipsePath(46, 24, 13),
      "M20 68c0-15 11.6-23 26-23s26 8 26 23z",
    ],
  },
  decision: { parts: ["M60 4l52 32-52 32L8 36z"] },
  document: { parts: ["M8 6h104v52c-18 10-34 10-52 2S26 52 8 60z"] },
  "manual-input": { parts: ["M8 24L112 6v60H8z"] },
};

function boundsOf(paths: readonly Subpath[]): Box {
  const points = paths.flatMap((path) => path.points);
  const minX = Math.min(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  return {
    x: minX,
    y: minY,
    width: Math.max(...points.map((p) => p.x)) - minX,
    height: Math.max(...points.map((p) => p.y)) - minY,
  };
}

const parsedDesigns = new Map<ShapeKind, { parts: Subpath[]; details: Subpath[]; frame: Box }>();
function parsedDesign(kind: ShapeKind) {
  let parsed = parsedDesigns.get(kind);
  if (!parsed) {
    const design = DESIGNS[kind] as Design;
    const parts = design.parts.flatMap(parsePath);
    parsed = {
      parts,
      details: design.details ? parsePath(design.details) : [],
      frame: boundsOf(parts),
    };
    parsedDesigns.set(kind, parsed);
  }
  return parsed;
}

// Where a pictogram is drawn in the block's box: its proportions, centred.
export function drawingBox(kind: ShapeKind, box: Box): Box {
  if (!PICTOGRAMS.has(kind)) return box;
  const { frame } = parsedDesign(kind);
  const scale = Math.min(box.width / frame.width, box.height / frame.height);
  const width = frame.width * scale;
  const height = frame.height * scale;
  return {
    x: box.x + (box.width - width) / 2,
    y: box.y + (box.height - height) / 2,
    width,
    height,
  };
}

function fromDesign(kind: ShapeKind, box: Box): ShapeDrawing {
  const { parts, details, frame } = parsedDesign(kind);
  const target = drawingBox(kind, box);
  const map = (p: Point) => ({
    x: target.x + ((p.x - frame.x) / frame.width) * target.width,
    y: target.y + ((p.y - frame.y) / frame.height) * target.height,
  });
  const mapPath = (path: Subpath) => ({ points: path.points.map(map), closed: path.closed });
  return { parts: parts.map(mapPath), details: details.map(mapPath), dots: [] };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// A cylinder standing up: the cap's height stays modest when stretched.
function cylinderCap(box: Box): number {
  return clamp(box.height * 0.14, 3, Math.min(14, box.width * 0.3));
}

export function shapeDrawing(kind: ShapeKind, box: Box): ShapeDrawing {
  const { x, y, width: w, height: h } = box;
  const x1 = x + w;
  const y1 = y + h;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const P = (d: string) => parsePath(d);
  switch (kind) {
    case "database":
    case "cache": {
      const ry = cylinderCap(box);
      const body = P(`M${x} ${y + ry}V${y1 - ry}A${w / 2} ${ry} 0 0 0 ${x1} ${y1 - ry}V${y + ry}`);
      const cap = P(ellipsePath(cx, y + ry, w / 2, ry));
      const details =
        kind === "cache"
          ? [0.62, 0.84].flatMap((f) => {
              const yy = y + ry + (h - 2 * ry) * f - ry;
              return P(`M${x} ${yy}A${w / 2} ${ry} 0 0 0 ${x1} ${yy}`);
            })
          : [];
      return { parts: [...body, ...cap], details, dots: [] };
    }
    case "storage": {
      const ry = clamp(h * 0.1, 3, Math.min(10, w * 0.25));
      const inset = w * 0.083;
      const body = P(`M${x} ${y + ry}L${x1} ${y + ry}L${x1 - inset} ${y1}H${x + inset}Z`);
      return { parts: [...body, ...P(ellipsePath(cx, y + ry, w / 2, ry))], details: [], dots: [] };
    }
    case "queue": {
      const rx = clamp(w * 0.085, 4, Math.min(14, h * 0.4));
      const ry = h / 2;
      const body = P(
        `M${x + rx} ${y}H${x1 - rx}A${rx} ${ry} 0 0 1 ${x1 - rx} ${y1}H${x + rx}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`,
      );
      return { parts: [...body, ...P(ellipsePath(x1 - rx, cy, rx, ry))], details: [], dots: [] };
    }
    case "service": {
      const s = Math.min(h * 0.37, w * 0.25);
      return {
        parts: P(`M${x + s} ${y}H${x1 - s}L${x1} ${cy}L${x1 - s} ${y1}H${x + s}L${x} ${cy}Z`),
        details: [],
        dots: [],
      };
    }
    case "server": {
      const r = Math.min(2.6, h / 12);
      return {
        parts: P(rectPath(x, y, w, h, Math.min(4, w / 4, h / 4))),
        details: P(`M${x} ${y + h / 3}H${x1}M${x} ${y + (2 * h) / 3}H${x1}`),
        dots: [1, 3, 5].map((k) => ({ x: x + Math.min(11, w / 4), y: y + (h * k) / 6, r })),
      };
    }
    case "process":
      return { parts: P(rectPath(x, y, w, h, Math.min(3, w / 4, h / 4))), details: [], dots: [] };
    case "terminator":
      return { parts: P(rectPath(x, y, w, h, Math.min(h, w) / 2)), details: [], dots: [] };
    default:
      return fromDesign(kind, box);
  }
}

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const lower: Point[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower.at(-2) as Point, lower.at(-1) as Point, p) <= 0)
      lower.pop();
    lower.push(p);
  }
  const upper: Point[] = [];
  for (const p of [...sorted].reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2) as Point, upper.at(-1) as Point, p) <= 0)
      upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

// The shape's outer contour, for line ends (anchors on the visible border),
// hit testing and the shadow: the part itself when there is one, else the
// hull round all parts.
export function shapeSilhouette(kind: ShapeKind, box: Box): Point[] {
  const { parts } = shapeDrawing(kind, box);
  if (parts.length === 1) return (parts[0] as Subpath).points;
  return convexHull(parts.flatMap((part) => part.points));
}

// Where the label wraps (before padding): the clear area inside the outline,
// or under the block for pictograms and drawn-in shapes.
export function shapeTextArea(kind: ShapeKind, box: Box): Box {
  const { x, y, width: w, height: h } = box;
  if (LABEL_BELOW.has(kind)) {
    const width = Math.max(w + 2 * GRID * 2, 128);
    return { x: x + w / 2 - width / 2, y: y + h + 4, width, height: Math.max(h, 64) };
  }
  switch (kind) {
    case "database": {
      const ry = cylinderCap(box);
      return { x, y: y + 2 * ry, width: w, height: h - 3 * ry };
    }
    case "cache": {
      const ry = cylinderCap(box);
      const firstArc = y + ry + (h - 2 * ry) * 0.62 - ry;
      return {
        x,
        y: y + 2 * ry,
        width: w,
        height: Math.max(8, firstArc - (y + 2 * ry) + ry * 0.6),
      };
    }
    case "storage": {
      const ry = clamp(h * 0.1, 3, Math.min(10, w * 0.25));
      return { x: x + w * 0.1, y: y + 2 * ry, width: w * 0.8, height: h - 2 * ry };
    }
    case "queue": {
      const rx = clamp(w * 0.085, 4, Math.min(14, h * 0.4));
      return { x: x + rx, y, width: w - 3 * rx, height: h };
    }
    case "service": {
      const s = Math.min(h * 0.37, w * 0.25);
      return { x: x + s * 0.6, y, width: w - s * 1.2, height: h };
    }
    case "server": {
      const left = Math.min(11, w / 4) + 8;
      return { x: x + left, y: y + h / 3, width: w - left - 4, height: h / 3 };
    }
    case "terminator":
      return { x: x + h / 4, y, width: Math.max(1, w - h / 2), height: h };
    case "decision":
      return { x: x + w / 4, y: y + h / 4, width: w / 2, height: h / 2 };
    case "document":
      return { x, y, width: w, height: h * 0.8 };
    case "manual-input":
      return { x, y: y + h * 0.25, width: w, height: h * 0.75 };
    case "cloud":
      return { x: x + w * 0.2, y: y + h * 0.35, width: w * 0.62, height: h * 0.58 };
    default:
      return box;
  }
}

// --- search ---

export interface ShapeMatch {
  shape: ShapeInfo;
  // Character ranges of the name to set in bold.
  marks: [number, number][];
}

// Shapes for a query, best first: a name starting with it, the first letters
// of its words («бд» → «База данных»), the name containing it, then aliases.
export function searchShapes(query: string, shapes: readonly ShapeInfo[] = SHAPES): ShapeMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) return shapes.map((shape) => ({ shape, marks: [] }));
  const scored: { match: ShapeMatch; score: number; index: number }[] = [];
  shapes.forEach((shape, index) => {
    const name = shape.name.toLowerCase();
    let score = 0;
    let marks: [number, number][] = [];
    if (name.startsWith(q)) {
      score = 4;
      marks = [[0, q.length]];
    } else {
      const words = [...name.matchAll(/[\p{L}\p{N}]+/gu)];
      const compact = q.replace(/\s+/g, "");
      if (compact.length > 1 && compact.length <= words.length) {
        const fits = [...compact].every((ch, i) => words[i]?.[0]?.startsWith(ch));
        if (fits) {
          score = 3;
          marks = words.slice(0, compact.length).map((w) => [w.index ?? 0, (w.index ?? 0) + 1]);
        }
      }
      if (!score && name.includes(q)) {
        score = 2;
        const at = name.indexOf(q);
        marks = [[at, at + q.length]];
      }
      if (!score && shape.aliases.some((alias) => alias.startsWith(q) || alias === q)) {
        score = 1;
      }
    }
    if (score) scored.push({ match: { shape, marks }, score, index });
  });
  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map((s) => s.match);
}

// Whether a library image's name fits a shape (for «С иконкой проекта»:
// a PostgreSQL logo goes with «База данных»).
export function iconFitsShape(iconName: string, shape: ShapeInfo): boolean {
  const name = iconName.toLowerCase();
  return shape.aliases.some((alias) => alias.length > 2 && name.includes(alias));
}
