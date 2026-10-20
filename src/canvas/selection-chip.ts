// The chip under a selection (pure): what is selected and its size in world
// px — «Прямоугольник · 315 × 69», «База данных · 96 × 80», «Фрейм · 1587 ×
// 1123», «3 элемента · 640 × 200», «Группа «Шлюз» · 320 × 96». Lines get no
// chip.
import { countLabel } from "./align";
import { DIAGRAM_INFO } from "./diagram";
import type { StyledNode } from "./doc";
import type { Box } from "./geometry";
import { isShapeKind, shapeInfo } from "./shapes";

// What a node is called on its chip; null for a line.
export function nodeTypeName(node: StyledNode): string | null {
  switch (node.type) {
    case "line":
      return null;
    case "rect":
    case "ellipse":
    case "triangle":
      return shapeInfo(node.type).name;
    case "shape":
      return shapeInfo(isShapeKind(node.kind) ? node.kind : "process").name;
    case "frame":
      return "Фрейм";
    case "table":
      return "Таблица";
    case "sticker":
      return "Стикер";
    case "legend":
      return "Легенда";
    case "stamp":
      return "Штамп";
    case "zone":
      return "Зона";
    case "lanes":
      return "Дорожки";
    case "steps":
      return "Описание шагов";
    case "callout":
      return node.callout?.footnote ? "Сноска" : "Выноска";
    case "sequence":
    case "mindmap":
      return DIAGRAM_INFO[node.type].name;
  }
}

// What the chip says before the size: the group by its name, several units
// by their count, one node by its type.
export function chipTitle(selection: {
  nodes: readonly StyledNode[];
  // The selection is this group (its name).
  group: string | null;
  // How many units several selected nodes make (groups count as one).
  units: number;
}): string | null {
  if (selection.group !== null) {
    return `Группа «${selection.group}»`;
  }
  const [first] = selection.nodes;
  if (selection.nodes.length > 1) {
    return countLabel(selection.units);
  }
  return first ? nodeTypeName(first) : null;
}

// «Тип · W × H» (whole world px); the size alone without a title.
export function sizeChipLabel(title: string | null, box: Box): string {
  const size = `${Math.round(box.width)} × ${Math.round(box.height)}`;
  return title ? `${title} · ${size}` : size;
}
