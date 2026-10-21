// The page outline for «Структура страницы» (pure): nodes as a tree by
// frame, topmost first (like Figma's layers), with display names.

import type { StyledNode } from "./doc";
import { erRelationName } from "./er-diagram";
import { type FrameTree, frameTree } from "./frames";
import { type GroupRef, nodeBounds, type Point } from "./geometry";
import { chainOf, inContext } from "./groups";
import { type MindNode, parseMindmap } from "./mindmap";
import { parseSequence } from "./sequence";
import { type ShapeKind, shapeInfo } from "./shapes";

export interface LayerRow {
  // A node's id, or a group's (type "group").
  id: string;
  type: StyledNode["type"] | "group";
  name: string;
  depth: number;
  // Direct children (frames and groups).
  count: number;
  // The groups the row is inside here, outermost first.
  groups: string[];
  // Groups: every member node (at any depth).
  members?: string[];
  // Library shapes: which one (the row shows its outline).
  kind?: ShapeKind;
}

const TYPE_NAMES: Record<StyledNode["type"], string> = {
  rect: "Прямоугольник",
  ellipse: "Эллипс",
  triangle: "Треугольник",
  shape: "Фигура",
  frame: "Фрейм",
  line: "Линия",
  sticker: "Стикер",
  steps: "Описание шагов",
  callout: "Выноска",
  zone: "Зона",
  container: "Контейнер",
  lanes: "Дорожки",
  sequence: "Последовательность",
  mindmap: "Карта мыслей",
  datamodel: "Модель данных",
};

// A node's name: the first line of its label, else its type.
export function layerName(node: StyledNode): string {
  return (
    node.text.trim().split("\n")[0]?.trim() ||
    (node.type === "shape" && node.kind ? shapeInfo(node.kind).name : TYPE_NAMES[node.type])
  );
}

// Lines attached to shapes take their ends from those shapes (centres are
// enough to tell which frame holds them), so no routing is needed here.
function withEnds(nodes: readonly StyledNode[]): StyledNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const centre = (id: string | undefined, fallback: Point): Point => {
    const node = id ? byId.get(id) : undefined;
    if (!node || node.type === "line") return fallback;
    const box = nodeBounds(node);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  return nodes.map((node) => {
    if (node.type !== "line") return node;
    const a = centre(node.startBinding?.nodeId, { x: node.x1, y: node.y1 });
    const b = centre(node.endBinding?.nodeId, { x: node.x2, y: node.y2 });
    return { ...node, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  });
}

export function pageTree(nodes: readonly StyledNode[]): FrameTree {
  return frameTree(withEnds(nodes));
}

// Siblings (topmost first) as the units shown at a level inside groups
// `path`: a group (at the place of its topmost member) or a node.
function unitsAt(
  ids: readonly string[],
  byId: ReadonlyMap<string, StyledNode>,
  path: readonly string[],
): ({ group: GroupRef; members: string[] } | { node: StyledNode })[] {
  const units: ({ group: GroupRef; members: string[] } | { node: StyledNode })[] = [];
  const groups = new Map<string, { group: GroupRef; members: string[] }>();
  for (let i = ids.length - 1; i >= 0; i--) {
    const node = byId.get(ids[i] as string);
    if (!node) continue;
    const chain = chainOf(node);
    const ref = inContext(chain, path) ? chain[path.length] : undefined;
    if (!ref) {
      units.push({ node });
      continue;
    }
    let unit = groups.get(ref.id);
    if (!unit) {
      unit = { group: ref, members: [] };
      groups.set(ref.id, unit);
      units.push(unit);
    }
    unit.members.push(node.id);
  }
  return units;
}

// Rows in display order: siblings topmost first, each frame followed by its
// content and each group by its members when unfolded (`open`; without it
// everything is unfolded).
export function layerRows(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  open?: ReadonlySet<string>,
): LayerRow[] {
  const folded = (id: string) => open !== undefined && !open.has(id);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const rows: LayerRow[] = [];
  // `ids` bottom first, as in the z-order.
  const visit = (ids: readonly string[], depth: number, path: string[]) => {
    for (const unit of unitsAt(ids, byId, path)) {
      if ("group" in unit) {
        const inner = [...path, unit.group.id];
        const members = [...unit.members].reverse();
        const deep = nodes.filter((node) => chainOf(node).some((ref) => ref.id === unit.group.id));
        rows.push({
          id: unit.group.id,
          type: "group",
          name: unit.group.name,
          depth,
          count: unitsAt(members, byId, inner).length,
          groups: path,
          members: deep.map((node) => node.id),
        });
        if (!folded(unit.group.id)) {
          visit(members, depth + 1, inner);
        }
        continue;
      }
      const { node } = unit;
      const children = tree.children.get(node.id) ?? [];
      rows.push({
        id: node.id,
        type: node.type,
        name: layerName(node),
        depth,
        count: node.type === "frame" || node.type === "container" ? children.length : 0,
        groups: path,
        ...(node.type === "shape" && node.kind && { kind: node.kind }),
      });
      if (children.length > 0 && !folded(node.id)) {
        // A frame's content is grouped on its own (not with the frame).
        visit(children, depth + 1, []);
      }
    }
  };
  visit(
    nodes.filter((node) => !tree.parent.has(node.id)).map((node) => node.id),
    0,
    [],
  );
  return rows;
}

// What to unfold so the selection shows: the frames and groups holding each
// selected node, and the row to scroll to (the first selected one's). A group
// selected whole shows as its own row, so it stays folded.
export function revealSelection(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  selected: readonly string[],
): { open: string[]; target: string | null } {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const chosen = new Set(selected);
  const whole = (groupId: string) =>
    nodes.every((node) => !chainOf(node).some((ref) => ref.id === groupId) || chosen.has(node.id));
  const open = new Set<string>();
  let target: string | null = null;
  for (const id of selected) {
    const node = byId.get(id);
    if (!node) continue;
    let row = id;
    for (const ref of chainOf(node)) {
      if (whole(ref.id)) {
        row = ref.id;
        break;
      }
      open.add(ref.id);
    }
    // The frames it is in, and the groups those frames are in.
    for (let frame = tree.parent.get(id); frame; frame = tree.parent.get(frame)) {
      open.add(frame);
      const holder = byId.get(frame);
      for (const ref of holder ? chainOf(holder) : []) open.add(ref.id);
    }
    target ??= row;
  }
  return { open: [...open], target };
}

// A row of a diagram's structure, shown under its row while it is edited.
export interface DiagramRow {
  key: string;
  name: string;
  // Under the diagram's row: 0 for a sequence's headings and a map's centre,
  // one more a level down.
  depth: number;
  // What a click picks in the diagram (null: a heading).
  pick:
    | { participant: string }
    | { item: string }
    | { node: string }
    | { table: string }
    | { relation: string }
    | null;
  // A heading's rows, a map node's children.
  count: number;
}

// A diagram's structure: a sequence's «Участники» (names, from their blocks
// when they stand for one) and «Сообщения» («2 · check(order)», numbered
// when the diagram is); a map's tree (folded branches folded here too); a
// data model's tables (with their column counts) and «Связи»
// («client_id → dim_client»).
export function diagramRows(diagram: StyledNode, nodes: readonly StyledNode[]): DiagramRow[] {
  if (diagram.type === "sequence") {
    const settings = diagram.sequence ?? parseSequence(null);
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const messages = settings.items.filter((item) => item.type === "message");
    const numbered = settings.numbered !== false;
    return [
      {
        key: "participants",
        name: "Участники",
        depth: 0,
        pick: null,
        count: settings.participants.length,
      },
      ...settings.participants.map((participant) => {
        const block = participant.ref ? byId.get(participant.ref) : undefined;
        return {
          key: participant.id,
          name: block && block.type !== "line" ? layerName(block) : participant.name,
          depth: 1,
          pick: { participant: participant.id },
          count: 0,
        };
      }),
      { key: "messages", name: "Сообщения", depth: 0, pick: null, count: messages.length },
      ...messages.map((message, i) => {
        const words = message.text || "сообщение";
        return {
          key: message.id,
          name: numbered ? `${i + 1} · ${words}` : words,
          depth: 1,
          pick: { item: message.id },
          count: 0,
        };
      }),
    ];
  }
  if (diagram.type === "datamodel" && diagram.er) {
    const er = diagram.er;
    const rows: DiagramRow[] = er.tables.map((table) => ({
      key: table.id,
      name: table.table.name,
      depth: 0,
      pick: { table: table.id },
      count: table.table.columns.length,
    }));
    if (er.relations.length === 0) return rows;
    return [
      ...rows,
      { key: "relations", name: "Связи", depth: 0, pick: null, count: er.relations.length },
      ...er.relations.map((relation) => ({
        key: relation.id,
        name: erRelationName(er, relation),
        depth: 1,
        pick: { relation: relation.id },
        count: 0,
      })),
    ];
  }
  if (diagram.type === "mindmap") {
    const rows: DiagramRow[] = [];
    const visit = (node: MindNode, depth: number) => {
      rows.push({
        key: node.id,
        name: node.text || "Без названия",
        depth,
        pick: { node: node.id },
        count: node.children.length,
      });
      if (!node.collapsed) for (const child of node.children) visit(child, depth + 1);
    };
    visit((diagram.mindmap ?? parseMindmap(null)).root, 0);
    return rows;
  }
  return [];
}
