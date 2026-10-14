// Flowcharts (pure, the design's sheet 17.10 and the «Блок-схема» frame):
// steps of four kinds — a step, a decision, a document, a start or an end —
// in the flowchart look (a light gradient in their tone, a 1.5px edge, bold
// words), lanes for who does what, right-angle links; a decision's way out
// is labelled «да», then «нет», by itself.
import type { ShapeKind } from "./shapes";
import type { NodeStyle } from "./style";

export const FLOW_KINDS = ["process", "decision", "document", "terminator"] as const;
export type FlowKind = (typeof FLOW_KINDS)[number];

export const FLOW_INFO: Record<
  FlowKind,
  {
    name: string;
    // The toolbar's key (none for the document and the ends).
    key?: string;
    size: [number, number];
    tone: { fill: string; border: string; text: string };
  }
> = {
  process: {
    name: "Шаг",
    key: "p",
    size: [144, 48],
    tone: { fill: "#e6eefb", border: "#7fa0da", text: "#1e3a6e" },
  },
  decision: {
    name: "Решение",
    key: "d",
    size: [160, 64],
    tone: { fill: "#fcf3d2", border: "#d2ae3c", text: "#5c4500" },
  },
  document: {
    name: "Документ",
    size: [144, 56],
    tone: { fill: "#f2efed", border: "#a8a09b", text: "#3b3430" },
  },
  terminator: {
    name: "Начало и конец",
    size: [128, 48],
    tone: { fill: "#f2efed", border: "#a8a09b", text: "#3b3430" },
  },
};

export function isFlowKind(kind: ShapeKind | undefined): kind is FlowKind {
  return (FLOW_KINDS as readonly unknown[]).includes(kind);
}

// A step's look in its kind's tone.
export function flowStyle(kind: FlowKind): Partial<NodeStyle> {
  const { tone } = FLOW_INFO[kind];
  return {
    fillColor: tone.fill,
    fillStyle: "solid",
    strokeColor: tone.border,
    strokeWidth: 1.5,
    strokeStyle: "solid",
    textColor: tone.text,
    fontFamily: "sans",
    fontSize: 12,
    bold: true,
    italic: false,
    underline: false,
    textAlign: "center",
    verticalAlign: "middle",
    shadow: false,
  };
}

// A link's look on a flowchart: right angles, an arrow at its end.
export const FLOW_LINK: Partial<NodeStyle> = {
  strokeColor: "#57504b",
  strokeStyle: "solid",
  textColor: "#57504b",
  fontFamily: "mono",
  fontSize: 10,
  bold: false,
  routing: "orthogonal",
  endArrow: "arrow",
  startArrow: "none",
  strokeWidth: 1.5,
};

// The label of a decision's next way out: «да», then «нет» (none after).
export function decisionLabel(labels: readonly string[]): string | null {
  const taken = new Set(labels.map((label) => label.trim().toLowerCase()));
  if (!taken.has("да")) return "да";
  if (!taken.has("нет")) return "нет";
  return null;
}
