// The legend (pure, the design's sheet 11): «Условные обозначения» of a
// frame, gathered from what is on it — its contours (the frames inside it,
// one row per colour), the kinds of connection its lines carry
// (line-kinds.ts) and the blocks styled with one of the project's named
// styles. Rows can be hidden; with «Собирать автоматически» off the legend
// keeps the rows it had. Wide (sections side by side, along the bottom of a
// sheet) or narrow (stacked, at its side).
import type { StyledNode } from "./doc";
import { descendants, type FrameTree } from "./frames";
import { LINE_KIND_INFO, LINE_KINDS, type LineKind, lineKindOf } from "./line-kinds";
import type { NodeStyle, StylePreset } from "./style";

export type LegendSection = "contours" | "links" | "elements";

export const LEGEND_SECTIONS: { id: LegendSection; name: string }[] = [
  { id: "contours", name: "Контуры" },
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
  // Stacked sections (at the side of a sheet) instead of side by side.
  narrow?: true;
  // Rows left out.
  hidden?: string[];
  // «Собирать автоматически» off: the rows as they were frozen.
  rows?: LegendRow[];
}

export const LEGEND_TITLE = "Условные обозначения";

const isBlock = (node: StyledNode) =>
  node.type === "rect" ||
  node.type === "ellipse" ||
  node.type === "triangle" ||
  node.type === "shape";

// Whether a block wears a preset: the preset's own fields all match.
function wears(style: NodeStyle, preset: StylePreset): boolean {
  const entries = Object.entries(preset.style) as [keyof NodeStyle, unknown][];
  return entries.length > 0 && entries.every(([key, value]) => style[key] === value);
}

// Every row the legend's frame offers (hidden ones too), in section order.
export function gatherLegend(
  legend: StyledNode,
  nodes: readonly StyledNode[],
  tree: FrameTree,
  presets: readonly StylePreset[],
): LegendRow[] {
  const frame = tree.parent.get(legend.id);
  const inside = frame
    ? descendants(tree, [frame])
    : new Set(nodes.filter((node) => !tree.parent.has(node.id)).map((node) => node.id));
  const content = nodes.filter((node) => inside.has(node.id) && node.id !== legend.id);
  const rows: LegendRow[] = [];
  // Contours: one row per colour, named after the first of them.
  const contours = new Map<string, LegendRow>();
  for (const node of content) {
    if (node.type !== "frame") continue;
    const fill = node.style.fillStyle === "none" ? "#ffffff" : node.style.fillColor;
    const stroke = node.style.strokeStyle === "none" ? fill : node.style.strokeColor;
    const key = `contour:${fill}:${stroke}`;
    const known = contours.get(key);
    if (known) {
      known.count++;
    } else {
      contours.set(key, {
        key,
        section: "contours",
        label: node.text.trim().split("\n")[0] || "Контур",
        swatch: { kind: "box", fill, stroke, radius: 2 },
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

// Settings from untrusted data.
export function parseLegend(value: unknown): LegendSettings {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const hidden = Array.isArray(raw.hidden)
    ? raw.hidden.filter((key): key is string => typeof key === "string").slice(0, 100)
    : [];
  const rows = Array.isArray(raw.rows)
    ? raw.rows.slice(0, 100).flatMap((row) => parseRow(row) ?? [])
    : null;
  return {
    ...(raw.narrow === true && { narrow: true as const }),
    ...(hidden.length > 0 && { hidden }),
    ...(rows && { rows }),
  };
}
