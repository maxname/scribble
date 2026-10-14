// The shape library (pure): block drawings beyond rectangle, ellipse and
// triangle — infrastructure, network, devices and people, flowchart. A block
// of type "shape" draws its `kind` in its box with the block's own fill,
// border, text and icons. Drawings come from the design (the sheet's 120×80
// SVG) or are built for the box, so caps, depths and roundings keep their
// size when the block is stretched; pictograms (people, devices, round and
// isometric ones) keep their proportions in the middle of the box.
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
    size: [96, 80],
  },
  {
    id: "server",
    name: "Сервер",
    category: "infra",
    aliases: ["server", "хост", "host", "vm", "виртуальная машина"],
    size: [96, 64],
  },
  {
    id: "service",
    name: "Сервис",
    category: "infra",
    aliases: ["service", "микросервис", "приложение", "app", "api"],
    size: [80, 64],
  },
  {
    id: "queue",
    name: "Очередь",
    category: "infra",
    aliases: ["queue", "kafka", "rabbitmq", "rabbit", "брокер", "mq", "nats", "шина"],
    size: [128, 48],
  },
  {
    id: "cache",
    name: "Кэш",
    category: "infra",
    aliases: ["кеш", "cache", "redis", "memcached", "бд", "данные"],
    size: [80, 80],
  },
  {
    id: "storage",
    name: "Хранилище",
    category: "infra",
    aliases: ["storage", "s3", "minio", "bucket", "файлы", "бд", "данные", "объектное"],
    size: [96, 80],
  },
  {
    id: "cloud",
    name: "Облако",
    category: "infra",
    aliases: ["cloud", "aws", "azure", "gcp", "yandex cloud"],
    size: [112, 64],
  },
  {
    id: "container",
    name: "Контейнер",
    category: "infra",
    aliases: ["container", "docker", "pod", "kubernetes", "k8s"],
    size: [80, 80],
  },
  {
    id: "router",
    name: "Роутер",
    category: "network",
    aliases: ["router", "маршрутизатор"],
    size: [96, 64],
  },
  {
    id: "balancer",
    name: "Балансировщик",
    category: "network",
    aliases: ["balancer", "load balancer", "lb", "nginx", "haproxy", "ingress"],
    size: [64, 64],
  },
  {
    id: "firewall",
    name: "Файрвол",
    category: "network",
    aliases: ["firewall", "межсетевой экран", "брандмауэр", "waf"],
    size: [96, 64],
  },
  {
    id: "switch",
    name: "Коммутатор",
    category: "network",
    aliases: ["switch", "свитч"],
    size: [128, 48],
  },
  {
    id: "internet",
    name: "Интернет",
    category: "network",
    aliases: ["internet", "сеть", "web", "www", "глобус"],
    size: [64, 64],
  },
  {
    id: "computer",
    name: "Компьютер",
    category: "devices",
    aliases: ["пк", "pc", "desktop", "монитор", "рабочая станция"],
    size: [80, 64],
  },
  {
    id: "laptop",
    name: "Ноутбук",
    category: "devices",
    aliases: ["laptop", "notebook"],
    size: [112, 64],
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
    size: [64, 64],
  },
  {
    id: "users",
    name: "Группа",
    category: "devices",
    aliases: ["users", "люди", "команда", "пользователи", "team"],
    size: [96, 64],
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

// Flowchart shapes keep their label inside; every other shape is a picture
// with its label under it, like a block (the sheet's «В схеме»).
const LABEL_INSIDE = new Set<ShapeKind>([
  "process",
  "decision",
  "document",
  "terminator",
  "manual-input",
]);

export function labelBelow(kind: ShapeKind): boolean {
  return !LABEL_INSIDE.has(kind);
}

// --- geometry ---
//
// One system for all (the sheet «Лист фигур»): a soft volume — the top face
// lighter than the fill, the side darker —, details in the border colour,
// thin white highlights and a faint shadow on the ground. Colours come from
// the block: its fill, its border and the two tones made from them.

// What a mark is filled with: the block's fill, its lighter top face, its
// darker side, the border colour, white.
export type ShapeTone = "fill" | "top" | "side" | "border" | "white";

export interface ShapeMark {
  paths: Subpath[];
  // Not filled when absent; an open path is filled as if it were closed.
  fill?: ShapeTone;
  // A "fill" mark runs from the top tone at the top to the fill at the bottom.
  gradient?: boolean;
  // Outlined in the border colour (the default), white (a highlight), or not.
  stroke?: "border" | "white" | "none";
  // Stroke opacity (default 1) and width (× the block's border width).
  alpha?: number;
  width?: number;
  // The outer contour: outlined in the block's border style, gives the
  // silhouette (line anchors, hit tests).
  body?: boolean;
}

export interface ShapeDrawing {
  // In order: later marks cover earlier ones.
  marks: ShapeMark[];
  // The ellipse on the ground under the shape.
  shadow: { x: number; y: number; rx: number; ry: number };
}

const channel = (color: number, shift: number) => (color >> shift) & 0xff;
// `a` brought `t` of the way to `b` (0xrrggbb).
export const mixRgb = (a: number, b: number, t: number) =>
  [16, 8, 0].reduce(
    (out, shift) =>
      out | (Math.round(channel(a, shift) + (channel(b, shift) - channel(a, shift)) * t) << shift),
    0,
  );

// The tones of a shape (0xrrggbb): the top face is the fill brought 60% to
// white, the side the fill brought a third of the way to the border.
export function shapeTones(fill: number, border: number): Record<ShapeTone, number> {
  return {
    fill,
    top: mixRgb(fill, 0xffffff, 0.6),
    side: mixRgb(fill, border, 0.32),
    border,
    white: 0xffffff,
  };
}

// --- the drawings ---

// Drawn in the sheet's 120×80 viewBox; "fit" ones keep their proportions in
// the middle of the box (pictograms), "stretch" ones are mapped onto it.
interface DesignMark extends Omit<ShapeMark, "paths"> {
  d: string;
}

interface Design {
  fit: boolean;
  marks: DesignMark[];
  // The shadow's half width ÷ the drawing's width.
  shadow: number;
}

const face = (d: string, fill: ShapeTone = "fill", gradient = false): DesignMark => ({
  d,
  fill,
  gradient,
  body: true,
});
const panel = (d: string, fill: ShapeTone, alpha: number, width = 0.83): DesignMark => ({
  d,
  fill,
  alpha,
  width,
});
const detail = (d: string, alpha: number, width = 0.83): DesignMark => ({ d, alpha, width });
const shine = (d: string, alpha = 0.75, width = 2): DesignMark => ({
  d,
  stroke: "white",
  alpha,
  width,
});
const dot = (cx: number, cy: number, r: number): DesignMark => ({
  d: ellipsePath(cx, cy, r),
  fill: "border",
  stroke: "none",
});
const ring = (cx: number, cy: number, r: number): DesignMark => ({
  d: ellipsePath(cx, cy, r),
  fill: "white",
  width: 1.07,
});

// The router's four arrows, drawn flat on its top face.
function routerArrows(): DesignMark[] {
  const at = (x: number, y: number) => `${(60 + x).toFixed(2)} ${(30 + y * 0.42).toFixed(2)}`;
  const arrows: [number, number, number, number, [number, number][]][] = [
    [
      -4.95,
      -4.95,
      -12.73,
      -12.73,
      [
        [-19.09, -19.09],
        [-8.84, -16.62],
        [-16.62, -8.84],
      ],
    ],
    [
      4.95,
      4.95,
      12.73,
      12.73,
      [
        [19.09, 19.09],
        [8.84, 16.62],
        [16.62, 8.84],
      ],
    ],
    [
      19.09,
      -19.09,
      12.73,
      -12.73,
      [
        [6.36, -6.36],
        [16.62, -8.84],
        [8.84, -16.62],
      ],
    ],
    [
      -19.09,
      19.09,
      -12.73,
      12.73,
      [
        [-6.36, 6.36],
        [-16.62, 8.84],
        [-8.84, 16.62],
      ],
    ],
  ];
  return arrows.flatMap(([x1, y1, x2, y2, head]) => [
    detail(`M${at(x1, y1)}L${at(x2, y2)}`, 1, 1.6),
    { d: `M${head.map(([x, y]) => at(x, y)).join("L")}Z`, fill: "border", width: 0.67 },
  ]);
}

// A person (the user's drawing), scaled about its feet and moved aside.
function person(dx: number, scale: number, body: ShapeTone, head: ShapeTone): DesignMark[] {
  const at = (x: number, y: number) =>
    `${(60 + (x - 60) * scale + dx).toFixed(2)} ${(74 + (y - 74) * scale).toFixed(2)}`;
  return [
    face(
      `M${at(34, 72)}C${at(34, 54)} ${at(46, 46)} ${at(60, 46)}C${at(74, 46)} ${at(86, 54)} ${at(86, 72)}Z`,
      body,
    ),
    face(ellipsePath(60 + dx, 74 + (29 - 74) * scale, 13 * scale), head),
  ];
}

const DESIGNS: Partial<Record<ShapeKind, Design>> = {
  cache: {
    fit: true,
    shadow: 0.42,
    marks: [
      detail(
        "M27 26H34M86 26H93M27 40H34M86 40H93M27 54H34M86 54H93M46 9V14M46 66V71M60 9V14M60 66V71M74 9V14M74 66V71",
        0.8,
        1,
      ),
      face(rectPath(34, 14, 52, 52, 9), "fill", true),
      detail(rectPath(40, 20, 40, 40, 6), 0.4),
      { d: "M63 24L51 43H59.5L56 57L69 37H60.5Z", fill: "border", width: 0.67 },
    ],
  },
  cloud: {
    fit: false,
    shadow: 0.39,
    marks: [
      face(
        "M32 64C17 64 14 45 29 41C28 25 47 17 58 25C64 13 86 15 88 32C103 32 107 52 94 60C91 63 89 64 85 64Z",
        "fill",
        true,
      ),
      shine("M38 37C40 31 47 28 53 30", 0.85),
    ],
  },
  container: {
    fit: true,
    shadow: 0.53,
    marks: [
      face("M28 22L60 36V72L28 58Z"),
      face("M60 36L92 22V58L60 72Z", "side"),
      face("M60 8L92 22L60 36L28 22Z", "top"),
      detail("M36 29.5V57.5M44 33V61M52 36.5V64.5M68 36.5V64.5M76 33V61M84 29.5V57.5", 0.45),
    ],
  },
  router: {
    fit: true,
    shadow: 0.5,
    marks: [
      face("M20 30V46A40 14 0 0 0 100 46V30", "side"),
      detail("M26 50Q60 63 94 50", 0.35),
      face(ellipsePath(60, 30, 40, 14), "top"),
      ...routerArrows(),
    ],
  },
  balancer: {
    fit: true,
    shadow: 0.47,
    marks: [
      face(ellipsePath(60, 40, 30), "fill", true),
      detail(ellipsePath(60, 40, 23), 0.35),
      detail("M40 40H52M52 40C60 40 62 29 72 29M52 40H74M52 40C60 40 62 51 72 51", 1, 1.33),
      dot(40, 40, 3),
      ring(75, 29, 3),
      ring(76, 40, 3),
      ring(75, 51, 3),
    ],
  },
  internet: {
    fit: true,
    shadow: 0.47,
    marks: [
      face(ellipsePath(60, 40, 30), "fill", true),
      detail(ellipsePath(60, 40, 13, 30), 0.55),
      detail("M30 40H90M34 25H86M34 55H86M60 10V70", 0.45),
      shine("M41 22C45 18 50 16 55 15.5", 0.85),
    ],
  },
  computer: {
    fit: true,
    shadow: 0.32,
    marks: [
      face("M52 58L49 69H71L68 58Z", "side"),
      detail("M44 70H76", 1, 1.33),
      face(rectPath(22, 10, 76, 48, 5)),
      panel(rectPath(27, 15, 66, 36, 2.5), "top", 0.5),
      detail("M33 22H47M33 28H57M33 34H50", 0.35, 1.33),
    ],
  },
  laptop: {
    fit: true,
    shadow: 0.48,
    marks: [
      face(rectPath(28, 12, 64, 44, 4)),
      panel(rectPath(33, 17, 54, 34, 2), "top", 0.5),
      face("M14 58H106L100 66Q99 67 97 67H23Q21 67 20 66Z", "side"),
      detail("M52 58Q53 61 56 61H64Q67 61 68 58", 0.6),
      detail("M38 24H52M38 30H60", 0.35, 1.33),
    ],
  },
  phone: {
    fit: true,
    shadow: 0.53,
    marks: [
      face(rectPath(43, 5, 34, 68, 8)),
      panel(rectPath(47, 13, 26, 50, 3), "top", 0.5),
      detail("M55 9H65", 1, 1.2),
      dot(60, 68, 2),
    ],
  },
  user: { fit: true, shadow: 0.54, marks: person(0, 1, "fill", "top") },
  users: {
    fit: true,
    shadow: 0.47,
    marks: [
      ...person(-17, 0.82, "side", "fill"),
      ...person(17, 0.82, "side", "fill"),
      ...person(0, 1, "fill", "top"),
    ],
  },
  decision: {
    fit: false,
    shadow: 0.31,
    marks: [
      face("M60 7L108 40L60 73L12 40Z", "fill", true),
      detail("M60 15L96 40L60 65L24 40Z", 0.35),
    ],
  },
  document: {
    fit: false,
    shadow: 0.48,
    marks: [
      face("M18 10H88L102 24V62C88 54 76 72 60 66C44 60 34 72 18 65Z", "fill", true),
      panel("M88 10V20Q88 24 92 24H102", "side", 1, 1),
    ],
  },
  "manual-input": {
    fit: false,
    shadow: 0.5,
    marks: [face("M16 28L104 14V64H16Z", "fill", true), shine("M24 33L96 21.5", 0.9, 1.33)],
  },
};

// The shadow's half width ÷ the width, for shapes built for the box.
const BUILT_SHADOW: Partial<Record<ShapeKind, number>> = {
  database: 0.475,
  storage: 0.42,
  queue: 0.44,
  server: 0.53,
  firewall: 0.53,
  switch: 0.52,
  service: 0.44,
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

const parsedDesigns = new Map<ShapeKind, { marks: ShapeMark[]; frame: Box }>();
function parsedDesign(kind: ShapeKind) {
  let parsed = parsedDesigns.get(kind);
  if (!parsed) {
    const design = DESIGNS[kind] as Design;
    const marks = design.marks.map(({ d, ...rest }) => ({ ...rest, paths: parsePath(d) }));
    parsed = { marks, frame: boundsOf(marks.flatMap((mark) => mark.paths)) };
    parsedDesigns.set(kind, parsed);
  }
  return parsed;
}

// Where the drawing goes in the block's box: a pictogram keeps its
// proportions, centred; everything else fills the box.
export function drawingBox(kind: ShapeKind, box: Box): Box {
  if (!DESIGNS[kind]?.fit) return box;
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

function fromDesign(kind: ShapeKind, box: Box): ShapeMark[] {
  const { marks, frame } = parsedDesign(kind);
  const target = drawingBox(kind, box);
  const map = (p: Point) => ({
    x: target.x + ((p.x - frame.x) / frame.width) * target.width,
    y: target.y + ((p.y - frame.y) / frame.height) * target.height,
  });
  return marks.map((mark) => ({
    ...mark,
    paths: mark.paths.map((path) => ({ points: path.points.map(map), closed: path.closed })),
  }));
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// A cylinder standing up: the cap's height stays modest when stretched.
function cylinderCap(box: Box): number {
  return clamp(box.height * 0.14, 3, Math.min(14, box.width * 0.3));
}

const mark = (d: string, rest: Omit<ShapeMark, "paths"> = {}): ShapeMark => ({
  paths: parsePath(d),
  ...rest,
});

// A box seen from the front, its top and right side receding: the side, the
// top and the front, and the front's rectangle (for what is drawn on it).
function box3d(box: Box, dx: number, dy: number): { marks: ShapeMark[]; front: Box } {
  const { x, y, width: w, height: h } = box;
  const front = { x, y: y + dy, width: w - dx, height: h - dy };
  const fr = front.x + front.width;
  return {
    front,
    marks: [
      mark(`M${fr} ${front.y}L${x + w} ${y}V${y + h - dy}L${fr} ${y + h}Z`, {
        fill: "side",
        body: true,
      }),
      mark(`M${x} ${front.y}L${x + dx} ${y}H${x + w}L${fr} ${front.y}Z`, {
        fill: "top",
        body: true,
      }),
      mark(
        rectPath(
          front.x,
          front.y,
          front.width,
          front.height,
          Math.min(2, front.width / 8, front.height / 8),
        ),
        { fill: "fill", body: true },
      ),
    ],
  };
}

// Shapes built for the box (null: drawn from the design).
function built(kind: ShapeKind, box: Box): ShapeMark[] | null {
  const { x, y, width: w, height: h } = box;
  const x1 = x + w;
  const y1 = y + h;
  const cx = x + w / 2;
  const cy = y + h / 2;
  switch (kind) {
    case "database": {
      const ry = cylinderCap(box);
      const top = y + ry;
      const bottom = y1 - ry;
      const span = bottom - top;
      return [
        mark(`M${x} ${top}V${bottom}A${w / 2} ${ry} 0 0 0 ${x1} ${bottom}V${top}`, {
          fill: "fill",
          body: true,
        }),
        ...[1 / 3, 2 / 3].map((k) =>
          mark(`M${x} ${top + span * k}A${w / 2} ${ry} 0 0 0 ${x1} ${top + span * k}`, {
            alpha: 0.55,
            width: 0.83,
          }),
        ),
        mark(`M${x + w * 0.1} ${top + span * 0.2}V${top + span * 0.88}`, {
          stroke: "white",
          alpha: 0.75,
          width: 2,
        }),
        mark(ellipsePath(cx, top, w / 2, ry), { fill: "top", body: true }),
      ];
    }
    case "storage": {
      const ry = clamp(h * 0.13, 3, Math.min(12, w * 0.15));
      const ry2 = ry * 0.875;
      const inset = w * 0.111;
      const top = y + ry;
      const bottom = y1 - ry2;
      const span = bottom - top;
      const band = { l: x + inset * 0.34, r: x1 - inset * 0.34, y: top + span * 0.34 };
      return [
        mark(
          `M${x} ${top}L${x + inset} ${bottom}A${w / 2 - inset} ${ry2} 0 0 0 ${x1 - inset} ${bottom}L${x1} ${top}`,
          { fill: "fill", body: true },
        ),
        mark(
          `M${band.l} ${band.y}A${(band.r - band.l) / 2} ${ry * 0.94} 0 0 0 ${band.r} ${band.y}`,
          {
            alpha: 0.55,
            width: 0.83,
          },
        ),
        mark(`M${x + w * 0.125} ${top + span * 0.17}L${x + w * 0.194} ${top + span * 0.89}`, {
          stroke: "white",
          alpha: 0.75,
          width: 2,
        }),
        mark(ellipsePath(cx, top, w / 2, ry), { fill: "top", body: true }),
        mark(ellipsePath(cx, top, w * 0.36, ry * 0.56), { alpha: 0.45, width: 0.83 }),
      ];
    }
    case "queue": {
      const arrow = Math.min(h * 0.2, w * 0.08);
      const gap = Math.min(h * 0.11, w * 0.04);
      const pill = w - arrow - gap;
      const slotH = h * 0.5;
      const slotW = Math.min(slotH * 0.61, pill / 6);
      const from = x + h / 3;
      const room = Math.max(slotW * 2, pill - h / 3 - h * 0.53);
      const n = clamp(Math.round((room + slotW * 0.45) / (slotW * 1.45)), 2, 12);
      const step = (room - slotW) / (n - 1);
      return [
        mark(rectPath(x, y, pill, h, Math.min(h / 2, pill / 2)), {
          fill: "fill",
          gradient: true,
          body: true,
        }),
        ...Array.from({ length: n }, (_, i) =>
          mark(rectPath(from + i * step, y + h / 4, slotW, slotH, slotW * 0.27), {
            fill: i === n - 1 ? "border" : "top",
            alpha: 0.7,
            width: 0.83,
          }),
        ),
        mark(`M${x1 - arrow} ${y + h * 0.25}L${x1} ${cy}L${x1 - arrow} ${y + h * 0.75}`, {
          width: 1.33,
        }),
      ];
    }
    case "server": {
      const dx = Math.min(w * 0.184, h * 0.25);
      const { marks, front } = box3d(box, dx, dx * 0.714);
      const fh = front.height;
      const n = fh >= 30 ? 3 : fh >= 18 ? 2 : 1;
      const gap = fh * 0.087;
      const bayH = (fh * 0.76 - (n - 1) * gap) / n;
      const bx = front.x + front.width * 0.097;
      const bw = front.width * 0.806;
      const bays = Array.from({ length: n }, (_, i) => {
        const by = front.y + fh * 0.13 + i * (bayH + gap);
        const my = by + bayH / 2;
        return [
          mark(rectPath(bx, by, bw, bayH, Math.min(2.5, bayH / 3)), {
            fill: "top",
            alpha: 0.6,
            width: 0.83,
          }),
          mark(ellipsePath(bx + bw * 0.86, my, Math.min(1.8, bayH * 0.2)), {
            fill: "border",
            stroke: "none",
          }),
          mark(`M${bx + bw * 0.1} ${my}H${bx + bw * 0.48}`, { alpha: 0.45, width: 0.83 }),
        ];
      });
      return [...marks, ...bays.flat()];
    }
    case "firewall": {
      const dx = Math.min(w * 0.184, h * 0.26);
      const { marks, front } = box3d(box, dx, dx * 0.714);
      const rows = 4;
      const rh = front.height / rows;
      const brick = rh * 1.82;
      const right = front.x + front.width;
      let d = "";
      for (let r = 1; r < rows; r++) d += `M${front.x} ${front.y + rh * r}H${right}`;
      for (let r = 0; r < rows; r++) {
        for (let jx = front.x + brick * (r % 2 ? 0.3 : 0.8); jx < right - 2; jx += brick) {
          d += `M${jx} ${front.y + rh * r}V${front.y + rh * (r + 1)}`;
        }
      }
      return [...marks, mark(d, { alpha: 0.5, width: 0.83 })];
    }
    case "switch": {
      const dx = Math.min(w * 0.136, h * 0.4);
      const { marks, front } = box3d(box, dx, dx * 0.83);
      const port = front.height * 0.3;
      const portW = port * 0.92;
      const pad = front.width * 0.075;
      const room = front.width - 2 * pad;
      const n = Math.max(2, Math.floor((room - portW) / (port * 1.4)) + 1);
      const step = (room - portW) / (n - 1);
      const ports = Array.from({ length: n }, (_, i) => {
        const px = front.x + pad + i * step;
        return [
          mark(rectPath(px, front.y + front.height * 0.35, portW, port, Math.min(1, portW / 4)), {
            fill: "top",
            alpha: 0.7,
            width: 0.67,
          }),
          mark(
            ellipsePath(px + portW / 2, front.y + front.height * 0.2, Math.max(0.6, port * 0.15)),
            {
              fill: "border",
              stroke: "none",
            },
          ),
        ];
      });
      return [...marks, ...ports.flat()];
    }
    case "service": {
      const s = Math.min(h * 0.29, w * 0.25);
      const hexagon = (k: number) => {
        const at = (px: number, py: number) => `${cx + (px - cx) * k} ${cy + (py - cy) * k}`;
        return `M${at(x + s, y)}L${at(x1 - s, y)}L${at(x1, cy)}L${at(x1 - s, y1)}L${at(x + s, y1)}L${at(x, cy)}Z`;
      };
      return [
        mark(hexagon(1), { fill: "fill", gradient: true, body: true }),
        mark(hexagon(0.56), { alpha: 0.5, width: 0.83 }),
        mark(ellipsePath(cx, cy, Math.min(w, h) * 0.086), { fill: "border", stroke: "none" }),
      ];
    }
    case "process": {
      const r = Math.min(h * 0.19, w / 4, 12);
      return [
        mark(rectPath(x, y, w, h, r), { fill: "fill", gradient: true, body: true }),
        mark(`M${x + r * 0.9} ${y + Math.max(3, r * 0.6)}H${x1 - r * 0.9}`, {
          stroke: "white",
          alpha: 0.9,
          width: 1.33,
        }),
      ];
    }
    case "terminator": {
      const r = Math.min(h, w) / 2;
      return [
        mark(rectPath(x, y, w, h, r), { fill: "fill", gradient: true, body: true }),
        mark(`M${x + r * 0.78} ${y + h * 0.15}H${x1 - r * 0.78}`, {
          stroke: "white",
          alpha: 0.9,
          width: 1.33,
        }),
      ];
    }
    default:
      return null;
  }
}

export function shapeDrawing(kind: ShapeKind, box: Box): ShapeDrawing {
  const marks = built(kind, box) ?? fromDesign(kind, box);
  const drawn = drawingBox(kind, box);
  const ratio = DESIGNS[kind]?.shadow ?? BUILT_SHADOW[kind] ?? 0.47;
  return {
    marks,
    shadow: {
      x: drawn.x + drawn.width / 2,
      y: drawn.y + drawn.height + clamp(drawn.height * 0.04, 1.5, 3),
      rx: drawn.width * ratio,
      ry: clamp(drawn.height * 0.05, 2, 3.5),
    },
  };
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
// hit testing and the shadow: the body itself when it is one path, else the
// hull round its parts (a server's front, top and side).
// Asked for on every line end and hit test: kept per kind and box.
const silhouettes = new Map<string, Point[]>();
const SILHOUETTE_LIMIT = 4000;

export function shapeSilhouette(kind: ShapeKind, box: Box): Point[] {
  const key = `${kind}:${box.x}:${box.y}:${box.width}:${box.height}`;
  const known = silhouettes.get(key);
  if (known) return known;
  const body = shapeDrawing(kind, box)
    .marks.filter((mark) => mark.body)
    .flatMap((mark) => mark.paths);
  const outline =
    body.length === 1
      ? (body[0] as Subpath).points
      : convexHull(body.flatMap((path) => path.points));
  if (silhouettes.size >= SILHOUETTE_LIMIT) {
    silhouettes.delete(silhouettes.keys().next().value as string);
  }
  silhouettes.set(key, outline);
  return outline;
}

// Where the label wraps (before padding): under the picture, or the clear
// area inside a flowchart shape.
export function shapeTextArea(kind: ShapeKind, box: Box): Box {
  const { x, y, width: w, height: h } = box;
  if (labelBelow(kind)) {
    // Right under the drawing (a pictogram may not fill the box's height).
    const drawn = drawingBox(kind, box);
    const width = Math.max(w + 2 * GRID * 2, 128);
    return {
      x: x + w / 2 - width / 2,
      y: drawn.y + drawn.height + 4,
      width,
      height: Math.max(h, 64),
    };
  }
  switch (kind) {
    case "terminator":
      return { x: x + h / 4, y, width: Math.max(1, w - h / 2), height: h };
    case "decision":
      return { x: x + w / 4, y: y + h / 4, width: w / 2, height: h / 2 };
    case "document":
      return { x, y, width: w, height: h * 0.8 };
    case "manual-input":
      return { x, y: y + h * 0.25, width: w, height: h * 0.75 };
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
