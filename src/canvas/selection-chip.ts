// The chip under a selection (pure): what is selected and its size in world
// px — «Прямоугольник · 315 × 69», «База данных · 96 × 80», «Фрейм · 1587 ×
// 1123», «3 элемента · 640 × 200», «Группа «Шлюз» · 320 × 96». Lines get no
// chip.
import { countLabel } from "./align";
import { containable, parseContainer } from "./container";
import { DIAGRAM_INFO } from "./diagram";
import type { StyledNode } from "./doc";
import { descendants, type FrameTree } from "./frames";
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
    case "text":
      return "Текст";
    case "frame":
      return "Фрейм";
    case "sticker":
      return "Стикер";
    case "container":
      return "Контейнер";
    case "steps":
      return "Описание шагов";
    case "callout":
      return node.callout?.footnote ? "Сноска" : "Выноска";
    case "sequence":
    case "mindmap":
    case "datamodel":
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

// A selected treemap container's chip: «Контейнер · тримап · 5 × 17» — its
// child containers (the tiles) × the blocks anywhere inside it; null for any
// other node, which shows its size.
export function layoutChipLabel(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  node: StyledNode,
): string | null {
  if (node.type !== "container" || parseContainer(node.container).layout !== "treemap") {
    return null;
  }
  const byId = new Map(nodes.map((item) => [item.id, item]));
  const tiles = (tree.children.get(node.id) ?? []).filter(
    (id) => byId.get(id)?.type === "container",
  ).length;
  let blocks = 0;
  for (const id of descendants(tree, [node.id])) {
    const inside = byId.get(id);
    if (inside && inside.type !== "container" && containable(inside)) blocks += 1;
  }
  return `Контейнер · тримап · ${tiles} × ${blocks}`;
}
