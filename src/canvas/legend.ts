// The legend (pure, the design's sheets 11 and 5.4): «Условные обозначения»
// of a frame — a field of the frame (`legend`, present = on), drawn by it in
// its bottom-left or bottom-right corner —, gathered from what is on it: its
// containers (at any depth, one row per colour, named after the first; the
// section is «Контейнеры», its id `contours` from before), the kinds of
// connection its lines carry (line-kinds.ts) and the blocks styled with one
// of the project's named styles. Rows can be hidden; with «Собирать
// автоматически» off the legend keeps the rows it had (`rows`). «Полная»
// (sections side by side, with their titles) or «Краткая» (one compact
// column, no titles). «На каждом листе» (`repeat`): the page's other sheets
// without a legend of their own show one with these settings, each with
// its own rows.
import { plural } from "@/lib/plural";
import { parseContainer } from "./container";
import type { StyledNode } from "./doc";
import { descendants, type FrameTree, type SheetCorner } from "./frames";
import { LINE_KIND_INFO, LINE_KINDS, type LineKind, lineKindOf } from "./line-kinds";
import type { NodeStyle, StylePreset } from "./style";

// `contours`: the containers (the id from when they were frames in frames;
// stored frozen rows carry it).
export type LegendSection = "contours" | "links" | "elements";

export const LEGEND_SECTIONS: { id: LegendSection; name: string }[] = [
  { id: "contours", name: "Контейнеры" },
  { id: "links", name: "Связи" },
  { id: "elements", name: "Элементы" },
];

export type LegendSwatch =
  | { kind: "box"; fill: string; stroke: string; radius: number }
  | { kind: "line"; line: LineKind }
  | { kind: "port" };

export interface LegendRow {
  // Stable within the frame (hidden rows are kept by it).
  key: string;
  section: LegendSection;
  label: string;
  swatch: LegendSwatch;
  // How many on the frame (the panel's row list).
  count: number;
}

export interface LegendSettings {
  // The sheet's bottom corner it is pinned to.
  corner: SheetCorner;
  // «Краткая»: one compact column without section titles.
  view?: "brief";
  // Rows left out.
  hidden?: string[];
  // «Собирать автоматически» off: the rows as they were frozen.
  rows?: LegendRow[];
  // «На каждом листе»: shown on the page's sheets without a legend.
  repeat?: true;
}

export const LEGEND_TITLE = "Условные обозначения";

const isBlock = (node: StyledNode) =>
  node.type === "rect" ||
  node.type === "ellipse" ||
  node.type === "triangle" ||
  node.type === "shape";

// A colour (#rrggbb) laid at `alpha` over white paper, as #rrggbb (how a
// container's fill looks in print).
function overWhite(hex: string, alpha: number): string {
  const channel = (at: number) =>
    Math.round(255 + (Number.parseInt(hex.slice(at, at + 2), 16) - 255) * alpha)
      .toString(16)
      .padStart(2, "0");
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

// Whether a block wears a preset: the preset's own fields all match.
function wears(style: NodeStyle, preset: StylePreset): boolean {
  const entries = Object.entries(preset.style) as [keyof NodeStyle, unknown][];
  return entries.length > 0 && entries.every(([key, value]) => style[key] === value);
}

// Every row a frame's legend offers (hidden ones too), in section order.
export function gatherLegend(
  frame: string,
  nodes: readonly StyledNode[],
  tree: FrameTree,
  presets: readonly StylePreset[],
): LegendRow[] {
  const inside = descendants(tree, [frame]);
  const content = nodes.filter((node) => inside.has(node.id));
  const rows: LegendRow[] = [];
  // Containers: one row per colour, named after the first of them.
  const contours = new Map<string, LegendRow>();
  for (const node of content) {
    if (node.type !== "container") continue;
    const settings = parseContainer(node.container);
    const key = `contour:${settings.color}`;
    const known = contours.get(key);
    if (known) {
      known.count++;
    } else {
      const fill = settings.fill ? overWhite(settings.color, 0.08) : "#ffffff";
      contours.set(key, {
        key,
        section: "contours",
        label: node.text.trim().split("\n")[0] || "Контейнер",
        swatch: {
          kind: "box",
          fill,
          stroke: settings.border === "none" ? fill : settings.color,
          radius: 2,
        },
        count: 1,
      });
    }
  }
  rows.push(...contours.values());
  // Connections: the kinds in use, in the sheet's order.
  const kinds = new Map<LineKind, number>();
  for (const node of content) {
    if (node.type !== "line") continue;
    const kind = lineKindOf(node.style);
    if (kind) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  for (const kind of LINE_KINDS) {
    const count = kinds.get(kind);
    if (count) {
      rows.push({
        key: `line:${kind}`,
        section: "links",
        label: LINE_KIND_INFO[kind].name,
        swatch: { kind: "line", line: kind },
        count,
      });
    }
  }
  // Elements: blocks in one of the project's named styles.
  for (const preset of presets) {
    const count = content.filter((node) => isBlock(node) && wears(node.style, preset)).length;
    if (count === 0) continue;
    rows.push({
      key: `preset:${preset.id}`,
      section: "elements",
      label: preset.name,
      swatch: {
        kind: "box",
        fill: String(preset.style.fillColor ?? "#ffffff"),
        stroke: String(preset.style.strokeColor ?? "#57504b"),
        radius: 3,
      },
      count,
    });
  }
  // Ports with a number on them.
  const ports = content.reduce(
    (sum, node) =>
      sum + (node.type === "line" ? 0 : (node.ports?.filter((port) => port.number).length ?? 0)),
    0,
  );
  if (ports > 0) {
    rows.push({
      key: "port",
      section: "elements",
      label: "Порт с номером",
      swatch: { kind: "port" },
      count: ports,
    });
  }
  return rows;
}

// What the legend shows: its frozen rows, or what the frame offers now;
// minus the hidden ones.
export function legendRows(settings: LegendSettings, gathered: readonly LegendRow[]): LegendRow[] {
  const hidden = new Set(settings.hidden ?? []);
  return (settings.rows ?? gathered).filter((row) => !hidden.has(row.key));
}

// The panel's heading under «Легенда» when it is picked: how it gathers and
// how many rows it offers («Собрана автоматически · 7 строк»).
export function legendCaption(settings: LegendSettings, gathered: readonly LegendRow[]): string {
  const rows = (settings.rows ?? gathered).length;
  return `${settings.rows ? "Свои строки" : "Собрана автоматически"} · ${rowsLabel(rows)}`;
}

// «1 строка», «3 строки», «7 строк».
export const rowsLabel = (n: number): string => `${n} ${plural(n, ["строка", "строки", "строк"])}`;

const isSection = (value: unknown): value is LegendSection =>
  value === "contours" || value === "links" || value === "elements";

function parseRow(value: unknown): LegendRow | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  const swatch = raw.swatch as Record<string, unknown> | undefined;
  if (typeof raw.key !== "string" || !isSection(raw.section) || typeof raw.label !== "string") {
    return null;
  }
  const parsed =
    swatch?.kind === "port"
      ? { kind: "port" as const }
      : swatch?.kind === "line" && (LINE_KINDS as readonly unknown[]).includes(swatch.line)
        ? { kind: "line" as const, line: swatch.line as LineKind }
        : swatch?.kind === "box" &&
            typeof swatch.fill === "string" &&
            typeof swatch.stroke === "string"
          ? {
              kind: "box" as const,
              fill: swatch.fill,
              stroke: swatch.stroke,
              radius: typeof swatch.radius === "number" ? swatch.radius : 2,
            }
          : null;
  return parsed
    ? {
        key: raw.key.slice(0, 200),
        section: raw.section,
        label: raw.label.slice(0, 120),
        swatch: parsed,
        count: typeof raw.count === "number" ? raw.count : 1,
      }
    : null;
}

// A frame's legend from untrusted data (null: none).
export function parseLegend(value: unknown): LegendSettings | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const hidden = Array.isArray(raw.hidden)
    ? raw.hidden.filter((key): key is string => typeof key === "string").slice(0, 100)
    : [];
  const rows = Array.isArray(raw.rows)
    ? raw.rows.slice(0, 100).flatMap((row) => parseRow(row) ?? [])
    : null;
  return {
    corner: raw.corner === "right" ? "right" : "left",
    ...((raw.view === "brief" || raw.narrow === true) && { view: "brief" as const }),
    ...(hidden.length > 0 && { hidden }),
    ...(rows && { rows }),
    ...(raw.repeat === true && { repeat: true as const }),
  };
}

// The legend a sheet without its own shows: the first of the page's sheets
// (in z-order) whose legend is «На каждом листе» — its settings, with the
// sheet's own rows (frozen ones belong to the sheet they were frozen on).
export function repeatedLegend(
  sheets: readonly { id: string; legend?: LegendSettings }[],
): { from: string; settings: LegendSettings } | null {
  const source = sheets.find((sheet) => sheet.legend?.repeat);
  if (!source?.legend) return null;
  const { rows: _frozen, ...settings } = source.legend;
  return { from: source.id, settings };
}

// The legend panel's list (the design's 5.4): the containers' rows as one
// «Контейнеры» row (how many containers; ticked while any shows, its tick
// shows or hides them all), the other rows one by one.
export interface LegendPanelRow {
  key: string;
  label: string;
  count: number;
  // The legend rows it stands for.
  keys: string[];
}

export function legendPanelRows(rows: readonly LegendRow[]): LegendPanelRow[] {
  const contours = rows.filter((row) => row.section === "contours");
  const list: LegendPanelRow[] = rows
    .filter((row) => row.section !== "contours")
    .map((row) => ({ key: row.key, label: row.label, count: row.count, keys: [row.key] }));
  if (contours.length > 0) {
    list.unshift({
      key: "contours",
      label: LEGEND_SECTIONS[0]?.name ?? "Контейнеры",
      count: contours.reduce((sum, row) => sum + row.count, 0),
      keys: contours.map((row) => row.key),
    });
  }
  return list;
}
