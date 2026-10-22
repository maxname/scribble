// The page outline for «Структура страницы» (pure): nodes as a tree by
// frame in reading order (as the sheet is read), each level's lines in one
// folder, with display names.

import type { StyledNode } from "./doc";
import { erRelationName } from "./er-diagram";
import { type FrameTree, frameTree } from "./frames";
import { type Box, type GroupRef, nodeBounds, type Point } from "./geometry";
import { chainOf, inContext } from "./groups";
import { type MindNode, parseMindmap } from "./mindmap";
import { readingOrder } from "./reading-order";
import { parseSequence } from "./sequence";
import { shapeInfo } from "./shapes";
import { textTitle } from "./text-element";

export interface LayerRow {
  // A node's id, a group's (type "group") or a folder's of lines ("lines",
  // `linesFolder`).
  id: string;
  type: StyledNode["type"] | "group" | "lines" | "legend" | "stamp";
  name: string;
  depth: number;
  // What the row counts: a frame's, container's or group's units (their
  // lines left out: they have their folder), a folder's lines, a diagram's
  // parts (`diagramCount`).
  count: number;
  // It has rows to unfold (a frame with only lines counts nothing but folds).
  foldable: boolean;
  // The groups the row is inside here, outermost first.
  groups: string[];
  // A line in a folder: the folder's id.
  folder?: string;
  // Groups: every member node (at any depth); folders: their lines.
  members?: string[];
  // A sheet's legend or stamp: its frame (picked on its own, the design's
  // 5.1 and 5.4).
  frame?: string;
}

// The row of a sheet's legend or stamp («<frame id>:legend»).
export const sheetPartRow = (frame: string, part: "legend" | "stamp"): string => `${frame}:${part}`;

const TYPE_NAMES: Record<StyledNode["type"], string> = {
  rect: "Прямоугольник",
  ellipse: "Эллипс",
  triangle: "Треугольник",
  shape: "Фигура",
  text: "Текст",
  frame: "Фрейм",
  line: "Линия",
  sticker: "Стикер",
  steps: "Описание шагов",
  callout: "Выноска",
  container: "Контейнер",
  sequence: "Последовательность",
  mindmap: "Карта мыслей",
  datamodel: "Модель данных",
};

// A node's name: the first line of its label, else its type.
export function layerName(node: StyledNode): string {
  // A text by its first words (a long paragraph cut).
  if (node.type === "text") return textTitle(node.text) || TYPE_NAMES.text;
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

type Unit = { group: GroupRef; members: string[] } | { node: StyledNode };

// The units shown at a level inside groups `path`: a group (its members
// gathered) or a node — lines apart, for the level's folder. `ids` in any
// order; both come back in reading order (a group by its members' box).
function unitsAt(
  ids: readonly string[],
  byId: ReadonlyMap<string, StyledNode>,
  path: readonly string[],
): { units: Unit[]; lines: StyledNode[] } {
  const units: Unit[] = [];
  const lines: StyledNode[] = [];
  const groups = new Map<string, { group: GroupRef; members: string[] }>();
  for (const id of ids) {
    const node = byId.get(id);
    if (!node) continue;
    const chain = chainOf(node);
    const ref = inContext(chain, path) ? chain[path.length] : undefined;
    if (!ref) {
      if (node.type === "line") lines.push(node);
      else units.push({ node });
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
  const boxOf = (unit: Unit) =>
    "node" in unit
      ? nodeBounds(unit.node)
      : unionBox(unit.members.map((id) => nodeBounds(byId.get(id) as StyledNode)));
  return {
    units: readingOrder(units, boxOf),
    lines: readingOrder(lines, (line) => nodeBounds(line)),
  };
}

function unionBox(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x, y, width: right - x, height: bottom - y };
}

// The id of the folder holding a level's lines: `key` is the innermost group
// at that level, else the frame, else "page".
export const linesFolder = (key: string): string => `lines:${key}`;

// The level whose folder lists a line: its innermost group, else the frame
// holding it — containers (rows, zones, a treemap's tiles) list none, their
// lines go with the sheet's, as the design has «Линии 16» under the sheet —,
// else the page.
function lineLevel(
  line: StyledNode,
  byId: ReadonlyMap<string, StyledNode>,
  tree: FrameTree,
): string {
  const group = chainOf(line).at(-1);
  if (group) return group.id;
  let holder = tree.parent.get(line.id);
  while (holder && byId.get(holder)?.type === "container") holder = tree.parent.get(holder);
  return holder ?? "page";
}

// What a diagram counts in the outline: a sequence's participants and
// messages, a map's nodes under its centre, a data model's tables.
export function diagramCount(node: StyledNode): number {
  if (node.type === "sequence") {
    const settings = node.sequence ?? parseSequence(null);
    return (
      settings.participants.length + settings.items.filter((item) => item.type === "message").length
    );
  }
  if (node.type === "mindmap") {
    const count = (mind: MindNode): number =>
      mind.children.reduce((sum, child) => sum + 1 + count(child), 0);
    return count((node.mindmap ?? parseMindmap(null)).root);
  }
  if (node.type === "datamodel") return node.er?.tables.length ?? 0;
  return 0;
}

// Diagrams: one row each, their parts under it (`diagramRows`).
export const isDiagram = (type: string): boolean =>
  type === "sequence" || type === "mindmap" || type === "datamodel";

// A block as a line's end is named: its name, with its frame's or
// container's (up to « · ») when another block on the same sheet (top-level
// frame, or the page) has the same one («Nginx (PROD)»).
export function endNames(
  nodes: readonly StyledNode[],
  tree: FrameTree,
): (id: string) => string | null {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const sheetOf = (id: string) => {
    let sheet = "";
    for (let up = tree.parent.get(id); up; up = tree.parent.get(up)) {
      if (byId.get(up)?.type === "frame") sheet = up;
    }
    return sheet;
  };
  const key = (node: StyledNode) => `${sheetOf(node.id)}\n${layerName(node)}`;
  const seen = new Map<string, number>();
  for (const node of nodes) {
    if (node.type === "line" || node.type === "frame") continue;
    seen.set(key(node), (seen.get(key(node)) ?? 0) + 1);
  }
  return (id) => {
    const node = byId.get(id);
    if (!node || node.type === "line") return null;
    const name = layerName(node);
    const holder = byId.get(tree.parent.get(id) ?? "");
    if ((seen.get(key(node)) ?? 0) < 2 || !holder) return name;
    return `${name} (${layerName(holder).split(" · ")[0]})`;
  };
}

// A line's name: the first line of its label, else its ends («Kafka →
// billing»; «…» for a loose end), else «Линия».
export function lineName(line: StyledNode, endName: (id: string) => string | null): string {
  if (line.type !== "line" || line.text.trim()) return layerName(line);
  const from = line.startBinding ? endName(line.startBinding.nodeId) : null;
  const to = line.endBinding ? endName(line.endBinding.nodeId) : null;
  return from || to ? `${from ?? "…"} → ${to ?? "…"}` : layerName(line);
}

// A level's folder of lines is named by what they are: one bundle's
// («Пучок · Kafka»), links of one block («Связи»), else «Линии».
export function linesFolderName(
  lines: readonly StyledNode[],
  endName: (id: string) => string | null,
): string {
  const bundles = new Set(lines.map((line) => (line.type === "line" ? line.bundle : undefined)));
  const [bundle] = bundles;
  if (bundles.size === 1 && bundle) return `Пучок · ${endName(bundle) ?? "связи"}`;
  const ends = (line: StyledNode) =>
    line.type === "line"
      ? [line.startBinding?.nodeId, line.endBinding?.nodeId].filter((id): id is string => !!id)
      : [];
  const [first, ...rest] = lines;
  const shared = first
    ? ends(first).filter((id) => rest.every((line) => ends(line).includes(id)))
    : [];
  return lines.length > 1 && shared.length > 0 ? "Связи" : "Линии";
}

// Rows in display order: each level's units in reading order, then its lines
// gathered in one folder (folded until unfolded, in reading order inside);
// each frame or container followed by its content and each group by its
// members when unfolded (`open`; without it everything is unfolded).
// Diagrams are one row (their parts come from `diagramRows`).
export function layerRows(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  open?: ReadonlySet<string>,
): LayerRow[] {
  const folded = (id: string) => open !== undefined && !open.has(id);
  const byId = new Map(withEnds(nodes).map((node) => [node.id, node]));
  const endName = endNames(nodes, tree);
  // Lines in containers are listed with their sheet's (`lineLevel`).
  const hoisted = new Map<string, StyledNode[]>();
  for (const node of byId.values()) {
    if (node.type !== "line" || chainOf(node).length > 0) continue;
    if (byId.get(tree.parent.get(node.id) ?? "")?.type !== "container") continue;
    const level = lineLevel(node, byId, tree);
    hoisted.set(level, [...(hoisted.get(level) ?? []), node]);
  }
  const rows: LayerRow[] = [];
  // One level: its units, then the folder of its lines.
  const visit = (ids: readonly string[], depth: number, path: string[], key: string) => {
    const { units, lines: own } = unitsAt(ids, byId, path);
    const inContainer = path.length === 0 && byId.get(key)?.type === "container";
    const lines =
      path.length > 0
        ? own
        : readingOrder([...(inContainer ? [] : own), ...(hoisted.get(key) ?? [])], nodeBounds);
    for (const unit of units) {
      if ("group" in unit) {
        const inner = [...path, unit.group.id];
        const deep = nodes.filter((node) => chainOf(node).some((ref) => ref.id === unit.group.id));
        rows.push({
          id: unit.group.id,
          type: "group",
          name: unit.group.name,
          depth,
          count: unitsAt(unit.members, byId, inner).units.length,
          foldable: true,
          groups: path,
          members: deep.map((node) => node.id),
        });
        if (!folded(unit.group.id)) visit(unit.members, depth + 1, inner, unit.group.id);
        continue;
      }
      const { node } = unit;
      const children = tree.children.get(node.id) ?? [];
      const diagram = isDiagram(node.type);
      // A sheet's legend and stamp, after its content (the design's 5.1).
      const parts =
        node.type === "frame"
          ? (["legend", "stamp"] as const).filter((part) => Boolean(node[part]))
          : [];
      rows.push({
        id: node.id,
        type: node.type,
        name: layerName(node),
        depth,
        count: diagram ? diagramCount(node) : unitsAt(children, byId, []).units.length,
        foldable: diagram ? diagramCount(node) > 0 : children.length + parts.length > 0,
        groups: path,
      });
      if (children.length + parts.length > 0 && !folded(node.id)) {
        // A frame's content is grouped on its own (not with the frame).
        if (children.length > 0) visit(children, depth + 1, [], node.id);
        for (const part of parts) {
          rows.push({
            id: sheetPartRow(node.id, part),
            type: part,
            name: part === "legend" ? "Легенда" : "Штамп",
            depth: depth + 1,
            count: 0,
            foldable: false,
            groups: [],
            frame: node.id,
          });
        }
      }
    }
    if (lines.length === 0) return;
    const folder = linesFolder(key);
    rows.push({
      id: folder,
      type: "lines",
      name: linesFolderName(lines, endName),
      depth,
      count: lines.length,
      foldable: true,
      groups: path,
      members: lines.map((line) => line.id),
    });
    if (folded(folder)) return;
    for (const line of lines) {
      rows.push({
        id: line.id,
        type: "line",
        name: lineName(line, endName),
        depth: depth + 1,
        count: 0,
        foldable: false,
        groups: path,
        folder,
      });
    }
  };
  visit(
    nodes.filter((node) => !tree.parent.has(node.id)).map((node) => node.id),
    0,
    [],
    "page",
  );
  return rows;
}

// What to unfold so the selection shows: the frames and groups holding each
// selected node and a line's folder, and the row to scroll to (the first
// selected one's). A group selected whole shows as its own row, so it stays
// folded.
export function revealSelection(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  selected: readonly string[],
): { open: string[]; target: string | null } {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const chosen = new Set(selected);
  const whole = (groupId: string) =>
    nodes.every((node) => !chainOf(node).some((ref) => ref.id === groupId) || chosen.has(node.id));
  // Each level's lines: whether all of them are selected.
  const levels = new Map<string | null, boolean>();
  const folderWhole = (level: string | null) => {
    let all = levels.get(level);
    if (all === undefined) {
      const lines = nodes.filter(
        (other) => other.type === "line" && lineLevel(other, byId, tree) === level,
      );
      // Two lines or more, every one selected and nothing else.
      all =
        lines.length > 1 &&
        lines.length === selected.length &&
        lines.every((line) => chosen.has(line.id));
      levels.set(level, all);
    }
    return all;
  };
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
    if (node.type === "line" && row === id) {
      // A folder whose lines are all selected (a bundle picked whole, the
      // design's 6.3–6.4) shows as its own row, folded.
      const level = lineLevel(node, byId, tree);
      const folder = linesFolder(level);
      if (folderWhole(level)) row = folder;
      else open.add(folder);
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

// Whether an id kept in the outline's folding still means something: a
// node, a group, the folder of lines of a level that is still there, or a
// part of a diagram still on the page (`<diagram id>:<part>`).
export function foldIdLives(nodes: readonly StyledNode[]): (id: string) => boolean {
  const ids = new Set(nodes.flatMap((node) => [node.id, ...chainOf(node).map((g) => g.id)]));
  return (id) => {
    if (ids.has(id)) return true;
    const [head, ...rest] = id.split(":");
    if (rest.length === 0) return false;
    if (head === "lines") return rest.join(":") === "page" || ids.has(rest.join(":"));
    return ids.has(head ?? "");
  };
}

// A row of a diagram's structure, shown under its row while it is unfolded
// or edited.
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
  // A heading's rows, a map node's children, a table's columns.
  count: number;
  // The row it is under (its key; null at the top).
  parent: string | null;
  // Unfolded until folded (sequence headings, a map's centre); the rest
  // with rows under it starts folded.
  open: boolean;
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
    // An empty group is left out: an empty diagram is one row (the design's 2.1).
    const rows: DiagramRow[] = [
      {
        key: "participants",
        name: "Участники",
        depth: 0,
        pick: null,
        count: settings.participants.length,
        parent: null,
        open: true,
      },
      ...settings.participants.map((participant) => {
        const block = participant.ref ? byId.get(participant.ref) : undefined;
        return {
          key: participant.id,
          name: block && block.type !== "line" ? layerName(block) : participant.name,
          depth: 1,
          pick: { participant: participant.id },
          count: 0,
          parent: "participants",
          open: false,
        };
      }),
      {
        key: "messages",
        name: "Сообщения",
        depth: 0,
        pick: null,
        count: messages.length,
        parent: null,
        open: true,
      },
      ...messages.map((message, i) => {
        const words = message.text || "сообщение";
        return {
          key: message.id,
          name: numbered ? `${i + 1} · ${words}` : words,
          depth: 1,
          pick: { item: message.id },
          count: 0,
          parent: "messages",
          open: false,
        };
      }),
    ];
    return rows.filter((row) => row.pick !== null || row.count > 0);
  }
  if (diagram.type === "datamodel" && diagram.er) {
    const er = diagram.er;
    const rows: DiagramRow[] = er.tables.map((table) => ({
      key: table.id,
      name: table.table.name,
      depth: 0,
      pick: { table: table.id },
      count: table.table.columns.length,
      parent: null,
      open: false,
    }));
    if (er.relations.length === 0) return rows;
    return [
      ...rows,
      {
        key: "relations",
        name: "Связи",
        depth: 0,
        pick: null,
        count: er.relations.length,
        parent: null,
        open: false,
      },
      ...er.relations.map((relation) => ({
        key: relation.id,
        name: erRelationName(er, relation),
        depth: 1,
        pick: { relation: relation.id },
        count: 0,
        parent: "relations",
        open: false,
      })),
    ];
  }
  if (diagram.type === "mindmap") {
    const rows: DiagramRow[] = [];
    const visit = (node: MindNode, depth: number, parent: string | null) => {
      rows.push({
        key: node.id,
        name: node.text || "Без названия",
        depth,
        pick: { node: node.id },
        count: node.children.length,
        parent,
        open: parent === null,
      });
      if (!node.collapsed) for (const child of node.children) visit(child, depth + 1, node.id);
    };
    visit((diagram.mindmap ?? parseMindmap(null)).root, 0, null);
    return rows;
  }
  return [];
}

// The id a part's folding is kept under (with the outline's other folding).
export const partFoldId = (diagram: string, key: string): string => `${diagram}:${key}`;

// A part shown under an unfolded diagram, with whether it folds and is
// unfolded.
export interface ShownPart extends DiagramRow {
  foldable: boolean;
  unfolded: boolean;
}

// The parts shown: those whose rows above are all unfolded — a part's own
// default (`open`; the picked part unfolds too) flipped when its fold id is
// in `toggled`; the rows above the picked part are always unfolded.
export function shownParts(
  parts: readonly DiagramRow[],
  toggled: (key: string) => boolean,
  picked: string | null,
): ShownPart[] {
  const byKey = new Map(parts.map((part) => [part.key, part]));
  const above = new Set<string>();
  for (let key = picked ? byKey.get(picked)?.parent : null; key; key = byKey.get(key)?.parent) {
    above.add(key);
  }
  const parents = new Set(parts.map((part) => part.parent));
  const unfolded = (part: DiagramRow) =>
    above.has(part.key) || (part.key === picked || part.open) !== toggled(part.key);
  const shown: ShownPart[] = [];
  const hidden = new Set<string>();
  for (const part of parts) {
    if (part.parent !== null && hidden.has(part.parent)) {
      hidden.add(part.key);
      continue;
    }
    const foldable = parents.has(part.key);
    const open = foldable && unfolded(part);
    shown.push({ ...part, foldable, unfolded: open });
    if (!open) hidden.add(part.key);
  }
  return shown;
}
