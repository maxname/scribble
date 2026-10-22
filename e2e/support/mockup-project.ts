// The design mockups' «Q4 roadmap» project as a .scribble file
// (output/plans/notes/mockups — ScribbleWorkspace.dc.html, its scenes), for
// the screen-by-screen comparison (e2e/mockup-compare.spec.ts): pages
// «Page 1» and «Milestones», the mockups' eleven library icons and on Page 1
// one frame per scene, as close to the mockup's content as the model allows.
// Written at the current page schema (no conversion on import), so the
// nodes are the app's own shapes: containers, a sequence, a mind map, a data
// model, ports, replicas, badges, steps, a stamp and a legend, a bundle.
//
// Coordinates follow the mockup: a frame's content is placed in the mockup's
// screen px from the frame's top-left, times the frame's `scale` (world px
// per mockup px), so `cameraFor` shows it the way the mockup does.

import { strToU8, zipSync } from "fflate";
import { PAGE_SCHEMA } from "../../shared/page-schema.ts";
import { layoutMindmap, parseMindmap } from "../../src/canvas/mindmap.ts";
import { layoutSequence, parseSequence } from "../../src/canvas/sequence.ts";
import type { StoredNode } from "./api.ts";

// The mockup's library (renderVals `ic`): letters on a tinted square.
export const ICONS = {
  N: { name: "Nginx", bg: "#1F9D55", fg: "#ffffff" },
  PG: { name: "PostgreSQL", bg: "#336791", fg: "#ffffff" },
  AF: { name: "Airflow", bg: "#017CEE", fg: "#ffffff" },
  CH: { name: "ClickHouse", bg: "#F5C518", fg: "#28211D" },
  GL: { name: "GitLab", bg: "#E2432A", fg: "#ffffff" },
  GF: { name: "Grafana", bg: "#F46800", fg: "#ffffff" },
  KC: { name: "Keycloak", bg: "#5A6B7B", fg: "#ffffff" },
  SF: { name: "SFTP", bg: "#C08A16", fg: "#ffffff" },
  OM: { name: "OpenMetadata", bg: "#7147E8", fg: "#ffffff" },
  PR: { name: "Prometheus", bg: "#E6522C", fg: "#ffffff" },
  BI: { name: "Insight", bg: "#B4237A", fg: "#ffffff" },
} as const;
export type IconKey = keyof typeof ICONS;

const iconId = (key: IconKey) => `icon-${key.toLowerCase()}`;

function iconSvg(key: IconKey): string {
  const { bg, fg } = ICONS[key];
  // The mockup's letters are half the sidebar's 20px badge but 7.5px in an
  // 18px tile on the canvas; one picture serves both, so in between.
  const size = 30;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">` +
    `<rect width="64" height="64" rx="16" fill="${bg}"/>` +
    `<text x="32" y="${32 + size * 0.36}" font-family="Arial, Helvetica, sans-serif" ` +
    `font-size="${size}" font-weight="700" fill="${fg}" text-anchor="middle">${key}</text></svg>`
  );
}

// Each frame of Page 1: where it is (world px), its size and how many world
// px a mockup px is.
export interface FramePlace {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
}

const place = (
  id: string,
  name: string,
  x: number,
  y: number,
  scale = 1,
  size: [number, number] = [872, 640],
): FramePlace => ({
  id,
  name,
  x,
  y,
  width: Math.round(size[0] * scale),
  height: Math.round(size[1] * scale),
  scale,
});

// The page overview (1.1) shows the first four in a 2×2 grid at 44%; the
// others lie to the right, out of that view.
export const FRAMES = {
  schema: place("f-schema", "Принципиальная схема размещения", 0, 0),
  payment: place("f-payment", "Оплата заказа", 944, 0),
  roadmap: place("f-roadmap", "Карта работ 2027", 0, 760),
  sales: place("f-sales", "Витрина продаж", 944, 760),
  flow: place("f-flow", "Поток заявки", 2400, 0, 1.5),
  parts: {
    ...place("f-parts", "Принципиальная схема размещения · DEV", 4000, 0, 1587 / 872),
    width: 1587,
    height: 1123,
  },
  check: place("f-check", "Проверка оплаты", 2400, 1300),
  platform: place("f-platform", "Карта платформы", 3400, 1300),
  kafka: place("f-kafka", "Kafka · потребители", 4400, 1300),
  oauth: place("f-oauth", "Вход по OAuth", 5800, 0),
} satisfies Record<string, FramePlace>;
export type FrameKey = keyof typeof FRAMES;

// The camera (editor `Camera`: screen = world × zoom + (x, y), screen from
// the canvas host's top-left) that shows a frame where the mockup has it: its
// top-left 40 px right of and 64 px under the canvas' corner, in 872 × 640
// screen px.
export function cameraFor(key: FrameKey): { x: number; y: number; zoom: number } {
  const frame = FRAMES[key];
  const zoom = Math.min(872 / frame.width, 640 / frame.height);
  return { x: 40 - frame.x * zoom, y: 64 - frame.y * zoom, zoom };
}

// The camera on a world box: its top-left at (left, top) of the host, `zoom`.
export function cameraOn(
  box: { x: number; y: number },
  zoom: number,
  at: { left: number; top: number } = { left: 40, top: 64 },
) {
  return { x: at.left - box.x * zoom, y: at.top - box.y * zoom, zoom };
}

// --- styles ---

const FRAME_STYLE = {
  strokeColor: "#ddd8d5",
  strokeWidth: 1,
  fillStyle: "solid",
  fillColor: "paper",
  shadow: true,
};
const MUTED = "#706762";
const tone = {
  white: (border: string) => ({ strokeColor: border, fillColor: "paper", textColor: "#28211d" }),
  orange: { strokeColor: "#e39a62", fillColor: "#fdebdd", textColor: "#7c3a0e" },
  yellow: { strokeColor: "#d2ae3c", fillColor: "#fcf3d2", textColor: "#5c4500" },
  blue: { strokeColor: "#7fa0da", fillColor: "#e6eefb", textColor: "#1e3a6e" },
  green: { strokeColor: "#6fb08c", fillColor: "#e3f2ea", textColor: "#14532d" },
  gray: { strokeColor: "#a8a09b", fillColor: "#f2efed", textColor: "#3b3430" },
};
type Tone = { strokeColor: string; fillColor: string; textColor: string };

const containerSettings = (patch: Record<string, unknown> = {}) => ({
  layout: "free",
  treemapWeight: "blocks",
  showWeight: false,
  weight: 1,
  zone: "none",
  encryption: { on: false, protocol: "TLS", lockMarks: true },
  border: "solid",
  cornerLabel: true,
  color: "#7fa0da",
  ownColor: false,
  fill: true,
  ...patch,
});

// --- builders (positions in mockup px from the frame's corner) ---

class FrameBuilder {
  readonly nodes: StoredNode[] = [];
  private readonly frame: FramePlace;

  constructor(frame: FramePlace, extra: Record<string, unknown> = {}) {
    this.frame = frame;
    this.nodes.push({
      id: frame.id,
      type: "frame",
      text: frame.name,
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
      ...FRAME_STYLE,
      ...extra,
    });
  }

  // World px of a mockup length.
  s(value: number): number {
    return Math.round(value * this.frame.scale);
  }

  private box(x: number, y: number, width: number, height: number) {
    return {
      x: this.frame.x + this.s(x),
      y: this.frame.y + this.s(y),
      width: this.s(width),
      height: this.s(height),
    };
  }

  container(
    id: string,
    name: string,
    [x, y, width, height]: [number, number, number, number],
    settings: Record<string, unknown> = {},
    parent = this.frame.id,
  ): string {
    this.nodes.push({
      id,
      type: "container",
      text: name,
      ...this.box(x, y, width, height),
      parent,
      container: containerSettings(settings),
    });
    return id;
  }

  // A block like the mockup's: a bold name and a muted caption under it,
  // the icon on its left.
  block(
    id: string,
    [x, y, width, height]: [number, number, number, number],
    title: string,
    caption: string | null,
    options: {
      parent?: string;
      icon?: IconKey;
      colors?: Tone;
      size?: number;
      extra?: Record<string, unknown>;
      type?: string;
      mono?: boolean;
      iconSize?: number;
    } = {},
  ): string {
    const size = options.size ?? 12;
    const colors = options.colors ?? tone.white("#a8a09b");
    this.nodes.push({
      id,
      type: options.type ?? "rect",
      ...this.box(x, y, width, height),
      parent: options.parent ?? this.frame.id,
      text: caption ? `${title}\n${caption}` : title,
      ...(caption && {
        rich: [
          { runs: [{ text: title, b: true }] },
          { runs: [{ text: caption, size: Math.round(size * 0.82), color: MUTED }] },
        ],
      }),
      ...colors,
      strokeWidth: 1.5,
      strokeStyle: "solid",
      fillStyle: "solid",
      radius: 4,
      fontSize: size,
      fontFamily: options.mono ? "mono" : "sans",
      bold: !caption,
      textAlign: "left",
      verticalAlign: "middle",
      lineHeight: 1.3,
      ...(options.icon && {
        icons: [iconId(options.icon)],
        iconCorner: "left",
        // The mockup's tiles are 18 px (3.1).
        iconSize: options.iconSize ?? Math.max(12, Math.round(18 * this.frame.scale)),
      }),
      ...options.extra,
    });
    return id;
  }

  line(
    id: string,
    from: string,
    to: string,
    options: {
      text?: string;
      style?: Record<string, unknown>;
      extra?: Record<string, unknown>;
      routing?: "straight" | "orthogonal";
    } = {},
  ): string {
    const a = this.nodes.find((node) => node.id === from);
    const b = this.nodes.find((node) => node.id === to);
    const centre = (node: StoredNode | undefined) => ({
      x: (node?.x ?? 0) + (node?.width ?? 0) / 2,
      y: (node?.y ?? 0) + (node?.height ?? 0) / 2,
    });
    const [p, q] = [centre(a), centre(b)];
    this.nodes.push({
      id,
      type: "line",
      x1: p.x,
      y1: p.y,
      x2: q.x,
      y2: q.y,
      startBinding: { nodeId: from, side: null },
      endBinding: { nodeId: to, side: null },
      strokeColor: "#57504b",
      strokeWidth: 1.5,
      strokeStyle: "solid",
      routing: options.routing ?? "orthogonal",
      startArrow: "none",
      endArrow: "triangle",
      fontSize: 11,
      ...(options.text && { text: options.text }),
      ...options.style,
      ...options.extra,
    });
    return id;
  }

  text(id: string, [x, y, width, height]: [number, number, number, number], words: string) {
    this.nodes.push({
      id,
      type: "rect",
      ...this.box(x, y, width, height),
      parent: this.frame.id,
      text: words,
      strokeStyle: "none",
      fillStyle: "none",
      fontSize: Math.round(13 * this.frame.scale),
      bold: true,
      textAlign: "left",
      verticalAlign: "top",
    });
  }

  add(node: StoredNode & Record<string, unknown>, at?: [number, number, number, number]) {
    this.nodes.push(at ? { ...node, ...this.box(...at) } : node);
  }
}

// 1.1 / 1.6 / 3.x «Принципиальная схема размещения»: the sources on top, the
// support, DEV and PROD contours (renderVals `blocks`, `contours`).
function schemaFrame(): StoredNode[] {
  const f = new FrameBuilder(FRAMES.schema);
  const sources = f.container("c-sources", "Источники данных", [20, 20, 832, 100], {
    color: "#a8a09b",
    ownColor: true,
  });
  const support = f.container("c-support", "Вспомогательный контур", [20, 148, 256, 472], {
    color: "#a28ae0",
    ownColor: true,
  });
  const dev = f.container("c-dev", "DEV · Контур разработки", [296, 148, 268, 472]);
  const prod = f.container("c-prod", "PROD · Продуктивный контур", [584, 148, 268, 472], {
    color: "#6fb08c",
    ownColor: true,
  });
  const rows = [184, 266, 348, 430, 512];
  const H = 52;
  f.block("s-nsi", [36, 48, 240, H], "Подсистема НСИ", "АИС «Стандартное ТОРО»", {
    parent: sources,
    colors: tone.orange,
  });
  f.block("s-json", [316, 48, 240, H], "JSON-файлы", "из ИС компаний «БГК», «ТГК-11»", {
    parent: sources,
    colors: tone.orange,
  });
  f.block("s-asr", [596, 48, 240, H], "Интеграционный модуль", "АСР ТЭП", {
    parent: sources,
    colors: tone.orange,
  });
  const aux: [string, string, string, IconKey][] = [
    ["a-sftp", "SFTP", "Файлы источников", "SF"],
    ["a-gitlab", "GitLab", "DAG и dbt-модели", "GL"],
    ["a-keycloak", "Keycloak", "в составе ИС ПАД", "KC"],
    ["a-grafana", "Grafana", "Мониторинг", "GF"],
    ["a-om", "OpenMetadata", "Каталог данных", "OM"],
  ];
  aux.forEach(([id, title, caption, icon], i) => {
    f.block(id, [36, rows[i] ?? 0, 224, H], title, caption, {
      parent: support,
      icon,
      colors: tone.white("#a28ae0"),
    });
  });
  const chain: [string, string, string, IconKey][] = [
    ["nginx", "Nginx", "в составе ИС ПАД", "N"],
    ["airflow", "Apache Airflow + dbt", "ETL", "AF"],
    ["postgres", "Postgres Pro", "DWH", "PG"],
    ["clickhouse", "ClickHouse", "Витрины", "CH"],
    ["bi", "BI Платформа Insight", "в составе ИС ПАД", "BI"],
  ];
  for (const [prefix, x, parent, border] of [
    ["dev", 312, dev, "#7fa0da"],
    ["prod", 600, prod, "#6fb08c"],
  ] as const) {
    chain.forEach(([id, title, caption, icon], i) => {
      f.block(`${prefix}-${id}`, [x, rows[i] ?? 0, 236, H], title, caption, {
        parent,
        icon,
        colors: i === 3 ? tone.yellow : tone.white(border),
      });
    });
    chain.slice(1).forEach(([id], i) => {
      f.line(`l-${prefix}-${i}`, `${prefix}-${chain[i]?.[0]}`, `${prefix}-${id}`);
    });
  }
  f.line("l-nsi", "s-nsi", "a-sftp", { text: "SFTP" });
  f.line("l-json", "s-json", "dev-nginx");
  f.line("l-asr", "s-asr", "prod-nginx", { text: "REST" });
  f.line("l-sftp", "a-sftp", "dev-nginx");
  f.line("l-gitlab", "a-gitlab", "dev-airflow");
  f.line("l-oidc", "a-keycloak", "prod-nginx", { text: "OIDC" });
  f.line("l-grafana", "dev-clickhouse", "a-grafana");
  f.line("l-sql", "a-om", "dev-bi", { text: "SQL" });
  return f.nodes;
}

// 1.7 / 2.x / 5.3 «Оплата заказа»: the payments contour beside the sequence
// whose participants stand for its blocks (and Postgres for the schema's).
const message = (id: string, from: string, to: string, text: string, kind = "sync") => ({
  type: "message",
  id,
  from,
  to,
  text,
  kind,
});
export const PAYMENT_SEQUENCE = {
  participants: [
    { id: "p-client", name: "Клиент", kind: "actor", tone: "orange" },
    {
      id: "p-order",
      name: "Order API",
      caption: "сервис",
      kind: "service",
      tone: "blue",
      ref: "pay-order",
    },
    { id: "p-fraud", name: "Antifraud", caption: "сервис", kind: "service", tone: "violet" },
    {
      id: "p-billing",
      name: "Billing",
      caption: "сервис",
      kind: "service",
      tone: "green",
      ref: "pay-billing",
    },
    {
      id: "p-postgres",
      name: "Postgres",
      caption: "payments",
      kind: "database",
      tone: "blue",
      ref: "dev-postgres",
    },
  ],
  items: [
    message("m1", "p-client", "p-order", "POST /orders/{id}/pay"),
    message("m2", "p-order", "p-fraud", "check(order)"),
    message("m3", "p-fraud", "p-order", "score", "reply"),
    { type: "start", id: "alt", op: "alt", text: "score < 0.7" },
    message("m4", "p-order", "p-billing", "charge(amount)"),
    message("m5", "p-billing", "p-postgres", "INSERT payment"),
    message("m6", "p-postgres", "p-billing", "id", "reply"),
    message("m7", "p-billing", "p-order", "paid", "reply"),
    { type: "else", id: "else", text: "иначе" },
    message("m8", "p-order", "p-client", "402 · отказ", "reply"),
    { type: "end", id: "alt-end" },
    message("m9", "p-order", "p-client", "200 · статус", "reply"),
  ],
};

// The sequence's world box and layout: at the overview's scale beside the
// contour (1.7), or at scale 1 on top of its frame (`focus`, the 2.x
// screens), where the layout's points are world points.
export function paymentSequence(focus: boolean) {
  const frame = FRAMES.payment;
  const at = focus ? { x: frame.x + 24, y: frame.y + 24 } : { x: frame.x + 326, y: frame.y + 54 };
  // biome-ignore lint/suspicious/noExplicitAny: the fixture's literal is checked by the parser
  const laid = layoutSequence(parseSequence(PAYMENT_SEQUENCE as any), at);
  const scale = focus ? 1 : Math.min(1, 540 / laid.width);
  return {
    box: { ...at, width: Math.round(laid.width * scale), height: Math.round(laid.height * scale) },
    scale,
    laid,
  };
}

function paymentFrame(focus: boolean): StoredNode[] {
  const sequence = paymentSequence(focus);
  // Focused, the frame holds the diagram at full size, the contour right of it.
  const dx = focus ? sequence.box.width + 48 : 0;
  const f = new FrameBuilder(
    focus
      ? {
          ...FRAMES.payment,
          width: dx + 320,
          height: Math.max(560, sequence.box.height + 48),
        }
      : FRAMES.payment,
    { printMargins: 10 },
  );
  const prod = f.container("c-payments", "PROD · платежи", [dx + 24, 44, 276, 438], {
    color: "#6fb08c",
    ownColor: true,
  });
  f.block("pay-order", [dx + 48, 98, 230, 52], "Order API", "сервис", {
    parent: prod,
    icon: "AF",
  });
  f.block("pay-billing", [dx + 48, 198, 230, 52], "Billing", "сервис", { parent: prod });
  f.block("pay-postgres", [dx + 48, 298, 230, 52], "Postgres Pro", "payments", {
    parent: prod,
    icon: "PG",
  });
  f.block("pay-kafka", [dx + 48, 398, 230, 52], "Kafka", "orders.events", { parent: prod });
  f.line("l-pay-1", "pay-order", "pay-billing");
  f.line("l-pay-2", "pay-billing", "pay-postgres");
  f.line("l-pay-3", "pay-postgres", "pay-kafka", { style: { strokeStyle: "dashed" } });
  f.add({
    id: "seq-payment",
    type: "sequence",
    parent: FRAMES.payment.id,
    ...sequence.box,
    ...(sequence.scale !== 1 && { scale: sequence.scale }),
    sequence: PAYMENT_SEQUENCE,
  });
  return f.nodes;
}

// 2.7–2.8 «Карта работ 2027».
const leaf = (id: string, text: string, extra: Record<string, unknown> = {}) => ({
  id,
  text,
  children: [],
  ...extra,
});
export const ROADMAP = {
  root: {
    id: "n-root",
    text: "Платформа данных",
    note: "ИС ПАД · 2027",
    layout: "mindmap",
    children: [
      {
        id: "n-sources",
        text: "Источники",
        color: "blue",
        children: [
          leaf("n-1c", "1С: Продажи", { done: true }),
          leaf("n-crm", "CRM"),
          leaf("n-s3", "Файлы S3"),
        ],
      },
      {
        id: "n-load",
        text: "Загрузка",
        color: "green",
        progress: 40,
        children: [
          leaf("n-airflow", "Airflow"),
          leaf("n-cdc", "Kafka CDC", { priority: 1 }),
          leaf("n-checks", "Проверки"),
        ],
      },
      {
        id: "n-store",
        text: "Хранилище",
        color: "violet",
        children: [leaf("n-pg", "Postgres Pro"), leaf("n-ch", "ClickHouse")],
      },
      {
        id: "n-reports",
        text: "Отчётность",
        color: "orange",
        children: [leaf("n-superset", "Superset"), leaf("n-grafana", "Grafana")],
      },
      {
        id: "n-dates",
        text: "Сроки",
        color: "grey",
        children: [
          leaf("n-q1", "Q1 · MVP", { progress: 100 }),
          leaf("n-q2", "Q2 · BI", { progress: 50 }),
          leaf("n-q3", "Q3 · DWH", { progress: 0 }),
        ],
      },
    ],
  },
};

// The map's world box: as big as its layout, scaled down to fit its frame;
// `laid` has the nodes' boxes at scale 1 from the box's corner.
export function roadmapMap() {
  const frame = FRAMES.roadmap;
  const at = { x: frame.x + 20, y: frame.y + 40 };
  const laid = layoutMindmap(parseMindmap(ROADMAP), at);
  const scale = Math.min(1, 832 / laid.width, 580 / laid.height);
  return {
    box: { ...at, width: Math.round(laid.width * scale), height: Math.round(laid.height * scale) },
    scale,
    laid,
  };
}

function roadmapFrame(): StoredNode[] {
  const f = new FrameBuilder(FRAMES.roadmap);
  const map = roadmapMap();
  f.add({
    id: "mind-roadmap",
    type: "mindmap",
    parent: FRAMES.roadmap.id,
    ...map.box,
    ...(map.scale !== 1 && { scale: map.scale }),
    mindmap: ROADMAP,
  });
  return f.nodes;
}

// 2.9 «Витрина продаж»: fact_sales and its two dimensions.
export const DATAMODEL_BOX = { x: 60, y: 120, width: 700, height: 340 };
function salesFrame(): StoredNode[] {
  const f = new FrameBuilder(FRAMES.sales);
  const col = (name: string, type: string, extra: Record<string, unknown> = {}) => ({
    id: name,
    name,
    type,
    ...extra,
  });
  const more = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => col(`${prefix}_${i + 1}`, "text"));
  f.add(
    {
      id: "model-sales",
      type: "datamodel",
      text: "Модель данных",
      parent: FRAMES.sales.id,
      er: {
        notation: "crow",
        showTypes: true,
        tables: [
          {
            id: "fact_sales",
            x: 0,
            y: 0,
            width: 250,
            table: {
              name: "fact_sales",
              schema: "dm",
              columns: [
                col("sale_id", "bigint", { pk: true }),
                col("client_id", "bigint", { fk: { table: "dim_client", column: "client_id" } }),
                col("product_id", "bigint", {
                  fk: { table: "dim_product", column: "product_id" },
                }),
                col("sold_at", "timestamp"),
                col("amount", "numeric(14,2)"),
                ...more("attr", 9),
              ],
            },
          },
          {
            id: "dim_client",
            x: 410,
            y: 0,
            width: 240,
            table: {
              name: "dim_client",
              schema: "dm",
              shown: 3,
              columns: [
                col("client_id", "bigint", { pk: true }),
                col("name", "text"),
                col("segment", "text"),
                ...more("client", 4),
              ],
            },
          },
          {
            id: "dim_product",
            x: 410,
            y: 150,
            width: 240,
            table: {
              name: "dim_product",
              schema: "dm",
              shown: 3,
              columns: [
                col("product_id", "bigint", { pk: true }),
                col("title", "text"),
                col("category", "text"),
                ...more("product", 6),
              ],
            },
          },
        ],
        relations: [],
      },
    },
    [DATAMODEL_BOX.x, DATAMODEL_BOX.y, DATAMODEL_BOX.width, DATAMODEL_BOX.height],
  );
  return f.nodes;
}

// 4.1 / 4.3 / 5.8 «Поток заявки»: trust zones, encryption, numbered steps,
// replicas and badges, the steps' descriptions and a one-line stamp.
function flowFrame(): StoredNode[] {
  const f = new FrameBuilder(FRAMES.flow, {
    stamp: {
      corner: "left",
      line: true,
      title: "Поток заявки",
      project: "ИС ПАД",
      version: "1.4",
      status: "approved",
      date: "2026-10-13",
    },
  });
  f.text("flow-title", [30, 32, 420, 24], "Поток заявки · от клиента до хранилища");
  const internet = f.container("z-internet", "Интернет", [31, 87, 123, 148], {
    zone: "internet",
    border: "dashed",
  });
  const dmz = f.container("z-dmz", "DMZ", [181, 87, 162, 148], {
    zone: "dmz",
    border: "dashed",
    encryption: { on: true, protocol: "TLS", lockMarks: true },
  });
  const internal = f.container("z-internal", "Внутренний контур", [375, 87, 467, 248], {
    zone: "internal",
    border: "dashed",
    encryption: { on: true, protocol: "mTLS", lockMarks: true },
  });
  const small = { size: 9 };
  f.block("z-clients", [45, 138, 92, 36], "Клиенты", "браузер", {
    ...small,
    parent: internet,
    colors: tone.white("#e39a62"),
  });
  f.block("z-nginx", [206, 138, 124, 36], "Nginx", "обратный прокси", {
    ...small,
    parent: dmz,
    icon: "N",
    colors: tone.white("#de8a84"),
  });
  f.block("z-api", [406, 138, 136, 36], "API", "сервис", {
    ...small,
    parent: internal,
    icon: "AF",
    colors: tone.white("#7fa0da"),
    extra: { replicas: { count: 3 } },
  });
  f.block("z-postgres", [618, 138, 136, 36], "Postgres Pro", "DWH", {
    ...small,
    parent: internal,
    icon: "PG",
    colors: tone.white("#6fb08c"),
    extra: { badges: { version: "v15", env: "PROD", critical: true } },
  });
  f.block("z-kafka", [406, 242, 136, 36], "Kafka", "очередь событий", {
    ...small,
    parent: internal,
    colors: tone.white("#7fa0da"),
  });
  f.block("z-worker", [618, 242, 136, 36], "Воркер", "обработчик", {
    ...small,
    parent: internal,
    icon: "AF",
    colors: tone.white("#7fa0da"),
    extra: { replicas: { count: 2 } },
  });
  const step = (n: number) => ({ extra: { step: String(n) } });
  f.line("z-l1", "z-clients", "z-nginx", { ...step(1), text: "TLS" });
  f.line("z-l2", "z-nginx", "z-api", { ...step(2), text: "mTLS" });
  f.line("z-l3", "z-api", "z-kafka", { ...step(3), style: { strokeStyle: "dashed" } });
  f.line("z-l4", "z-kafka", "z-worker", { ...step(4), style: { strokeStyle: "dashed" } });
  f.line("z-l5", "z-worker", "z-postgres", step(5));
  f.line("z-l6", "z-api", "z-postgres", { ...step(6), style: { strokeWidth: 3 } });
  f.add(
    {
      id: "z-steps",
      type: "steps",
      parent: FRAMES.flow.id,
      steps: {
        descriptions: {
          "1": "Клиент отправляет заявку по HTTPS; TLS завершается на Nginx в DMZ.",
          "2": "Nginx проксирует запрос в API по mTLS, балансируя между тремя репликами.",
          "3": "API публикует событие «заявка создана» в Kafka и сразу отвечает клиенту.",
          "4": "Воркер (2 реплики) забирает событие из очереди.",
          "5": "Воркер обогащает заявку и записывает её в Postgres Pro.",
          "6": "API читает статус заявки из Postgres Pro по запросу клиента.",
        },
      },
    },
    [30, 358, 420, 120],
  );
  return f.nodes;
}

// 5.1–5.5 «Принципиальная схема размещения · DEV»: an A3 sheet with ports,
// typed links, the legend (left) and the stamp (right).
function partsFrame(): StoredNode[] {
  const f = new FrameBuilder(FRAMES.parts, {
    format: "a3",
    orientation: "landscape",
    stamp: {
      corner: "right",
      title: "Принципиальная схема размещения",
      project: "ИС ПАД",
      version: "1.4",
      status: "approved",
      date: "2026-10-13",
      author: "М. Комлев",
      approver: "И. Козлова",
    },
    legend: { corner: "left" },
  });
  f.text("parts-title", [30, 32, 600, 24], "Принципиальная схема размещения · DEV");
  const dev = f.container("p-dev", "DEV · Контур разработки", [31, 68, 812, 286]);
  const size = 18;
  f.block("p-nginx", [76, 118, 136, 34], "Nginx", "в составе ИС ПАД", {
    size,
    parent: dev,
    icon: "N",
    colors: tone.white("#6fb08c"),
    extra: { ports: [{ id: "443", side: "right", t: 0.5, number: "443", protocol: "HTTPS" }] },
  });
  f.block("p-airflow", [300, 118, 136, 34], "Apache Airflow + dbt", "ETL", {
    size,
    parent: dev,
    icon: "AF",
    colors: tone.white("#7fa0da"),
  });
  f.block("p-postgres", [537, 118, 136, 34], "Postgres Pro", "DWH", {
    size,
    parent: dev,
    icon: "PG",
    colors: tone.white("#6fb08c"),
    extra: {
      ports: [
        { id: "5432", side: "left", t: 0.5, number: "5432", protocol: "PostgreSQL" },
        { id: "9187", side: "top", t: 0.5, number: "9187" },
      ],
    },
  });
  f.block("p-grafana", [76, 261, 136, 34], "Grafana", "мониторинг", {
    size,
    parent: dev,
    icon: "GF",
  });
  f.block("p-kafka", [300, 261, 136, 34], "Kafka", "очередь событий", { size, parent: dev });
  f.block("p-clickhouse", [537, 261, 136, 34], "ClickHouse", "витрины", {
    size,
    parent: dev,
    icon: "CH",
    colors: tone.yellow,
    extra: { ports: [{ id: "8123", side: "left", t: 0.5, number: "8123" }] },
  });
  const port = (nodeId: string, id: string) => ({ nodeId, side: null, port: id });
  f.line("p-l1", "p-nginx", "p-airflow", {
    text: "HTTPS",
    extra: { startBinding: port("p-nginx", "443") },
  });
  f.line("p-l2", "p-airflow", "p-postgres", {
    text: "SQL",
    extra: { endBinding: port("p-postgres", "5432") },
  });
  f.line("p-l3", "p-airflow", "p-kafka", {
    text: "события",
    style: { strokeStyle: "dashed", endArrow: "arrow" },
  });
  f.line("p-l4", "p-postgres", "p-clickhouse", { text: "CDC", style: { strokeWidth: 3 } });
  f.line("p-l5", "p-kafka", "p-clickhouse", {
    text: "загрузка",
    style: { strokeWidth: 3 },
    extra: { endBinding: port("p-clickhouse", "8123") },
  });
  f.line("p-l6", "p-grafana", "p-postgres", {
    text: "метрики",
    style: { strokeStyle: "dotted", endArrow: "arrow" },
    extra: { endBinding: port("p-postgres", "9187") },
  });
  return f.nodes;
}

// 3.6 «Проверка оплаты»: a flowchart in a «Ряды» container, one row per
// role.
function checkFrame(): StoredNode[] {
  const f = new FrameBuilder(FRAMES.check);
  const lanes = f.container("c-lanes", "Контейнер · ряды", [0, 0, 872, 640], {
    layout: "rows",
    color: "#a8a09b",
    ownColor: true,
    fill: false,
  });
  const client = f.container("r-client", "Клиент", [0, 32, 872, 150], { fill: false }, lanes);
  const api = f.container("r-api", "Order API", [0, 182, 872, 240], { fill: false }, lanes);
  const operator = f.container("r-operator", "Оператор", [0, 422, 872, 218], {}, lanes);
  const flow = (kind: string, colors: Tone) => ({
    type: "shape",
    colors,
    extra: { kind, fillStyle: "gradient", gradientColor: "auto", bold: true },
  });
  const shapeBlock = (
    id: string,
    at: [number, number, number, number],
    text: string,
    kind: string,
    colors: Tone,
    parent: string,
  ) => {
    const { type, extra } = flow(kind, colors);
    f.block(id, at, text, null, { parent, type, colors, extra: { ...extra, textAlign: "center" } });
  };
  shapeBlock("fl-request", [171, 66, 120, 40], "Заявка", "terminator", tone.gray, client);
  shapeBlock("fl-done", [623, 66, 100, 40], "Готово", "terminator", tone.gray, client);
  shapeBlock("fl-check", [266, 263, 150, 46], "Проверить заказ", "process", tone.blue, api);
  shapeBlock("fl-risk", [470, 254, 168, 64], "Риск < 0.7?", "decision", tone.yellow, api);
  shapeBlock("fl-charge", [688, 263, 150, 46], "Списать оплату", "process", tone.green, api);
  shapeBlock("fl-manual", [479, 489, 150, 46], "Ручная проверка", "process", tone.orange, operator);
  shapeBlock("fl-act", [683, 486, 150, 46], "Акт проверки", "document", tone.gray, operator);
  f.line("fl-l1", "fl-request", "fl-check");
  f.line("fl-l2", "fl-check", "fl-risk");
  f.line("fl-l3", "fl-risk", "fl-charge", { text: "да" });
  f.line("fl-l4", "fl-risk", "fl-manual", { text: "нет" });
  f.line("fl-l5", "fl-manual", "fl-check", { style: { strokeStyle: "dashed" } });
  f.line("fl-l6", "fl-manual", "fl-act", { style: { strokeStyle: "dotted", endArrow: "none" } });
  f.line("fl-l7", "fl-charge", "fl-done");
  return f.nodes;
}

// 4.4 «Карта платформы»: a treemap container of five.
function platformFrame(): StoredNode[] {
  const f = new FrameBuilder(FRAMES.platform);
  const root = f.container("t-root", "Платформа данных", [22, 38, 826, 562], {
    layout: "treemap",
    showWeight: true,
    color: "#a8a09b",
    ownColor: true,
    fill: false,
  });
  const groups: [string, string, [number, number, number, number], string, string[]][] = [
    [
      "t-ingest",
      "Ingest",
      [36, 72, 274, 516],
      "#7fa0da",
      ["Debezium", "Kafka Connect", "NiFi", "Airbyte", "REST-шлюз", "SFTP-приём"],
    ],
    [
      "t-store",
      "Хранилище",
      [320, 72, 516, 228],
      "#6fb08c",
      ["ClickHouse", "Greenplum", "S3 · raw", "Iceberg", "Postgres"],
    ],
    ["t-bi", "BI", [320, 308, 254, 280], "#e39a62", ["Superset", "DataLens", "Отчёты"]],
    ["t-orch", "Оркестрация", [582, 308, 254, 186], "#a28ae0", ["Airflow", "dbt"]],
    ["t-mon", "Мониторинг", [582, 502, 254, 86], "#d2ae3c", ["Grafana"]],
  ];
  for (const [id, name, [x, y, w, h], color, blocks] of groups) {
    f.container(id, name, [x, y, w, h], { color, ownColor: true }, root);
    const columns = Math.max(1, Math.floor((w - 12) / 130));
    blocks.forEach((text, i) => {
      f.block(
        `${id}-${i}`,
        [x + 14 + (i % columns) * 130, y + 34 + Math.floor(i / columns) * 40, 122, 30],
        text,
        null,
        { parent: id, size: 11, colors: tone.white("#a8a09b"), extra: { bold: false } },
      );
    });
  }
  return f.nodes;
}

// 6.x «Kafka · потребители»: ten links from Kafka to three contours, loose
// or gathered into a bus or metro bundle.
export type BundleMode = "bus" | "metro" | null;
export const KAFKA_LINKS = [
  "billing",
  "antifraud",
  "notify",
  "dwh-loader",
  "reports",
  "ml-features",
  "recommender",
  "search-index",
  "crm-sync",
  "audit",
];
function kafkaFrame(bundle: BundleMode): StoredNode[] {
  const f = new FrameBuilder(FRAMES.kafka);
  const core = f.container("k-core", "Ядро", [30, 238, 166, 100]);
  const payments = f.container("k-payments", "Платежи", [570, 69, 266, 147]);
  const analytics = f.container("k-analytics", "Аналитика", [570, 334, 266, 184]);
  const search = f.container("k-search", "Поиск и CRM", [206, 437, 324, 80]);
  f.block("k-kafka", [50, 267, 130, 44], "Kafka", "orders.events", {
    parent: core,
    extra: bundle
      ? {
          bundle: {
            mode: bundle,
            groupBy: "contour",
            elbow: "rounded",
            radius: 10,
            autoCollect: false,
          },
        }
      : {},
  });
  const target = (id: string, at: [number, number, number, number], parent: string) =>
    f.block(`k-${id}`, at, id, null, {
      parent,
      icon: "AF",
      iconSize: 12,
      size: 10,
      mono: true,
      extra: { bold: false },
    });
  ["billing", "antifraud", "notify"].forEach((id, i) => {
    target(id, [626, 96 + i * 36, 132, 26], payments);
  });
  ["dwh-loader", "reports", "ml-features", "recommender"].forEach((id, i) => {
    target(id, [626, 362 + i * 36, 132, 26], analytics);
  });
  ["search-index", "crm-sync", "audit"].forEach((id, i) => {
    target(id, [220 + i * 102, 466, 97, 26], search);
  });
  // Loose, two links leave Kafka on the far side, so some cross (the hint asks for
  // crossing links, bundle.ts BundleHints).
  const sides: Record<string, string> = { billing: "bottom", audit: "top" };
  for (const id of KAFKA_LINKS) {
    const side = bundle ? undefined : sides[id];
    f.line(`kl-${id}`, "k-kafka", `k-${id}`, {
      routing: "straight",
      style: { strokeWidth: 1 },
      extra: {
        ...(bundle && { bundle: "k-kafka" }),
        ...(side && { startBinding: { nodeId: "k-kafka", side } }),
      },
    });
  }
  return f.nodes;
}

// 2.1 «Вход по OAuth»: an empty sequence.
function oauthFrame(): StoredNode[] {
  const f = new FrameBuilder(FRAMES.oauth);
  f.add(
    {
      id: "seq-oauth",
      type: "sequence",
      parent: FRAMES.oauth.id,
      sequence: { participants: [], items: [] },
    },
    [10, 10, 600, 300],
  );
  return f.nodes;
}

export interface MockupOptions {
  // How the Kafka links are gathered (6.3: bus, 6.4–6.5: metro).
  bundle?: BundleMode;
  // «Оплата заказа» with its sequence at full size on top (the 2.x screens).
  focusSequence?: boolean;
}

// Blocks the new participant's picker finds by «Led» (2.2), on the page
// outside every frame.
function ledgerBlocks(): StoredNode[] {
  const base = { strokeColor: "#a28ae0", fillColor: "#eee7fb", fillStyle: "solid" };
  return [
    { id: "ledger", type: "shape", kind: "service", x: 5800, y: 900, width: 96, height: 80 },
    { id: "ledger-pg", type: "shape", kind: "database", x: 5960, y: 900, width: 96, height: 80 },
  ].map((node, i) => ({ ...node, ...base, text: i === 0 ? "Ledger" : "Ledger Postgres" }));
}

// Page 1's nodes in z-order: the overview's four frames on top, the first
// one topmost (as «Структура страницы» lists them in the mockups).
export function mockupNodes(options: MockupOptions = {}): StoredNode[] {
  return [
    ...ledgerBlocks(),
    ...oauthFrame(),
    ...kafkaFrame(options.bundle ?? null),
    ...platformFrame(),
    ...checkFrame(),
    ...partsFrame(),
    ...flowFrame(),
    ...salesFrame(),
    ...roadmapFrame(),
    ...paymentFrame(options.focusSequence ?? false),
    ...schemaFrame(),
  ];
}

// The whole project as a .scribble file (version 3, the current schema).
export function mockupProjectFile(name: string, options: MockupOptions = {}): Uint8Array {
  const keys = Object.keys(ICONS) as IconKey[];
  const pages = [
    { name: "Page 1", nodes: mockupNodes(options) },
    { name: "Milestones", nodes: [] as StoredNode[] },
  ];
  const manifest = {
    format: "scribble",
    version: 3,
    exportedAt: new Date().toISOString(),
    project: { name },
    pages: pages.map((page, index) => ({ name: page.name, file: `pages/${index + 1}.json` })),
    components: [],
    assets: keys.map((key) => ({
      id: iconId(key),
      name: `${ICONS[key].name}.svg`,
      mime: "image/svg+xml",
      file: `icons/${iconId(key)}.svg`,
    })),
    presets: [],
    colors: [],
  };
  return zipSync({
    "manifest.json": strToU8(JSON.stringify(manifest)),
    ...Object.fromEntries(
      pages.map((page, index) => [
        `pages/${index + 1}.json`,
        strToU8(JSON.stringify({ schema: PAGE_SCHEMA, nodes: page.nodes })),
      ]),
    ),
    ...Object.fromEntries(keys.map((key) => [`icons/${iconId(key)}.svg`, strToU8(iconSvg(key))])),
  });
}
