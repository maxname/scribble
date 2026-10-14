// What a connection means (pure, the design's sheet 11): a synchronous call,
// an asynchronous message, a data flow, a two-way exchange, a dependency, a
// replication. The meaning is carried by the line's style — so it reads the
// same in black and white — and read back from it: there is no separate
// field to fall out of step with what is drawn. The legend, the agent and the
// panel's «Тип связи» all go by `lineKindOf`.
import type { NodeStyle } from "./style";

export const LINE_KINDS = ["sync", "async", "flow", "both", "dependency", "replication"] as const;
export type LineKind = (typeof LINE_KINDS)[number];

export interface LineKindInfo {
  id: LineKind;
  name: string;
  hint: string;
  // What choosing it sets.
  style: Pick<NodeStyle, "strokeStyle" | "strokeWidth" | "startArrow" | "endArrow">;
}

export const LINE_KIND_INFO: Record<LineKind, LineKindInfo> = {
  sync: {
    id: "sync",
    name: "Синхронный вызов",
    hint: "запрос — ответ: HTTP, gRPC, SQL",
    style: { strokeStyle: "solid", strokeWidth: 1.5, startArrow: "none", endArrow: "triangle" },
  },
  async: {
    id: "async",
    name: "Асинхронно",
    hint: "события и сообщения через очередь",
    style: { strokeStyle: "dashed", strokeWidth: 1.5, startArrow: "none", endArrow: "arrow" },
  },
  flow: {
    id: "flow",
    name: "Поток данных",
    hint: "загрузка, репликация, ETL",
    style: { strokeStyle: "solid", strokeWidth: 3, startArrow: "none", endArrow: "triangle" },
  },
  both: {
    id: "both",
    name: "Двусторонняя",
    hint: "обмен в обе стороны",
    style: { strokeStyle: "solid", strokeWidth: 1.5, startArrow: "triangle", endArrow: "triangle" },
  },
  dependency: {
    id: "dependency",
    name: "Зависимость",
    hint: "мониторинг, конфигурация, «читает»",
    style: { strokeStyle: "dotted", strokeWidth: 1.5, startArrow: "none", endArrow: "arrow" },
  },
  replication: {
    id: "replication",
    name: "Репликация",
    hint: "копия данных: master → replica",
    style: { strokeStyle: "double", strokeWidth: 1.5, startArrow: "none", endArrow: "arrow" },
  },
};

const hasHead = (head: NodeStyle["startArrow"]) => head !== "none";

// The meaning a line's style carries; null for a plain line (no arrowhead)
// or a style no kind uses.
export function lineKindOf(style: NodeStyle): LineKind | null {
  const { strokeStyle, strokeWidth, startArrow, endArrow } = style;
  const start = hasHead(startArrow);
  const end = hasHead(endArrow);
  if (!start && !end) return null;
  if (strokeStyle === "double") return "replication";
  if (strokeStyle === "dotted") return "dependency";
  if (strokeStyle === "dashed" || strokeStyle === "longdash") return "async";
  if (strokeStyle !== "solid" && strokeStyle !== "none") return null;
  if (start && end) return "both";
  if (strokeWidth >= 2.5) return "flow";
  return "sync";
}
