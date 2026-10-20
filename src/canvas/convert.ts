// «Превратить» (pure, the spec's rule «Превратить», screen 1.6): selected
// blocks turned into a diagram object beside them, the blocks kept.
// - A sequence: the blocks left to right become participants standing for
//   them (`ref`, the kind from the block's form), the lines between them
//   messages from the start to the end, in the order of their step numbers,
//   else top to bottom.
// - A mind map: the topmost block is the centre, the lines between the blocks
//   are branches (breadth-first, either direction); blocks no line reaches
//   hang off the centre with what they are joined to.
// Also where the diagram goes: on the frame holding the blocks, in the free
// space right of them, else below them; and where a pasted diagram goes.
import { plural } from "@/lib/plural";
import { freeSpot } from "./diagram";
import type { StyledNode } from "./doc";
import { type Box, nodeBounds, type Point } from "./geometry";
import { layerName } from "./layers";
import { lineKindOf } from "./line-kinds";
import { MAX_MIND_NODES, type MindmapSettings, type MindNode, parseMindmap } from "./mindmap";
import {
  MAX_PARTICIPANTS,
  type MessageKind,
  nextTone,
  type Participant,
  type ParticipantKind,
  parseSequence,
  type SeqItem,
  type SequenceSettings,
} from "./sequence";
import { compareSteps, parseStep } from "./steps";

export type ConvertKind = "sequence" | "mindmap" | "datamodel";

// Blocks: what a participant or a reference may stand for (refs.ts).
export function isConvertBlockType(type: StyledNode["type"]): boolean {
  return type === "rect" || type === "ellipse" || type === "triangle" || type === "shape";
}

// The blocks of a selection that can be turned into a diagram.
export function convertibleBlocks(nodes: readonly StyledNode[]): StyledNode[] {
  return nodes.filter((node) => isConvertBlockType(node.type));
}

// The mini bar's count of `units` selected units (groups count as one) of
// nodes of `kinds`: «3 блока», or «3 элемента» when not all are blocks
// (lines between them aside).
export function unitsLabel(units: number, kinds: readonly StyledNode["type"][]): string {
  const blocks = kinds.every((kind) => isConvertBlockType(kind) || kind === "line");
  return `${units} ${plural(units, blocks ? ["блок", "блока", "блоков"] : ["элемент", "элемента", "элементов"])}`;
}

// Why `kind` can't be made of `blocks` blocks (one line under the item);
// null: it can. A data model needs table blocks, which come later.
export function convertBlocked(kind: ConvertKind, blocks: number): string | null {
  if (kind === "datamodel") return "нужны блоки-таблицы";
  if (blocks < 2) return "нужны два блока или больше";
  if (kind === "sequence" && blocks > MAX_PARTICIPANTS) {
    return `не больше ${MAX_PARTICIPANTS} блоков`;
  }
  if (kind === "mindmap" && blocks > MAX_MIND_NODES) return `не больше ${MAX_MIND_NODES} блоков`;
  return null;
}

// A participant's kind from the block it stands for.
export function participantKindOf(block: StyledNode): ParticipantKind {
  const kind = block.type === "shape" ? block.kind : undefined;
  if (kind === "user" || kind === "users") return "actor";
  if (kind === "database" || kind === "storage" || kind === "cache") return "database";
  if (kind === "queue") return "queue";
  if (kind === "cloud" || kind === "internet") return "external";
  return "service";
}

// Participants named like a block of the page stand for it (its name and
// kind come from the block).
export function linkParticipants(
  settings: SequenceSettings,
  nodes: readonly StyledNode[],
): SequenceSettings {
  const blocks = convertibleBlocks(nodes);
  return {
    ...settings,
    participants: settings.participants.map((participant) => {
      if (participant.ref) return participant;
      const name = participant.name.trim().toLowerCase();
      const block = blocks.find(
        (node) => node.text.trim().split("\n")[0]?.trim().toLowerCase() === name,
      );
      return block ? { ...participant, ref: block.id } : participant;
    }),
  };
}

const centre = (node: StyledNode): Point => {
  const box = nodeBounds(node);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

// Left to right by the centre (top first when level).
const byColumn = (a: StyledNode, b: StyledNode) =>
  centre(a).x - centre(b).x || centre(a).y - centre(b).y;
// Reading order by the centre: top to bottom, then left to right.
const byReading = (a: StyledNode, b: StyledNode) =>
  centre(a).y - centre(b).y || centre(a).x - centre(b).x;

// The lines whose two ends are on `blocks`, each with its ends' block ids.
function linesAmong(
  blocks: ReadonlySet<string>,
  lines: readonly StyledNode[],
): { line: StyledNode; from: string; to: string }[] {
  return lines.flatMap((line) => {
    if (line.type !== "line") return [];
    const from = line.startBinding?.nodeId;
    const to = line.endBinding?.nodeId;
    return from && to && blocks.has(from) && blocks.has(to) ? [{ line, from, to }] : [];
  });
}

// A line's middle (between its ends).
const middle = (line: StyledNode): Point =>
  line.type === "line" ? { x: (line.x1 + line.x2) / 2, y: (line.y1 + line.y2) / 2 } : centre(line);

// Lines with step numbers first, by their numbers; then the others top to
// bottom by their middle, then left to right.
function scenarioOrder(a: StyledNode, b: StyledNode): number {
  const stepA = a.type === "line" ? parseStep(a.step) : null;
  const stepB = b.type === "line" ? parseStep(b.step) : null;
  if (stepA && !stepB) return -1;
  if (stepB && !stepA) return 1;
  const byStep = stepA && stepB ? compareSteps(stepA, stepB) : 0;
  return byStep || middle(a).y - middle(b).y || middle(a).x - middle(b).x;
}

const words = (text: string) => text.replace(/\s*\n\s*/g, " ").trim();

// The blocks as participants, left to right, and the lines between them as
// messages (a dashed line — an asynchronous link — as an event; its label,
// else «вызов»).
export function blocksToSequence(
  blocks: readonly StyledNode[],
  lines: readonly StyledNode[],
  newId: () => string = () => crypto.randomUUID(),
): SequenceSettings {
  const participants: Participant[] = [];
  const of = new Map<string, string>();
  for (const block of [...blocks].sort(byColumn)) {
    const id = newId();
    of.set(block.id, id);
    participants.push({
      id,
      name: layerName(block),
      kind: participantKindOf(block),
      tone: nextTone(participants),
      ref: block.id,
    });
  }
  const items: SeqItem[] = linesAmong(new Set(of.keys()), lines)
    .sort((a, b) => scenarioOrder(a.line, b.line))
    .map(({ line, from, to }) => ({
      type: "message",
      id: newId(),
      from: of.get(from) as string,
      to: of.get(to) as string,
      text: words(line.text) || "вызов",
      kind: (lineKindOf(line.style) === "async" ? "async" : "sync") satisfies MessageKind,
    }));
  return parseSequence({ participants, items });
}

// The topmost block as the centre and the lines between the blocks as
// branches, breadth-first whichever way they point (a block's branches in
// reading order); each block no line reaches from the centre — the topmost
// first — hangs off the centre with what it is joined to.
export function blocksToMindmap(
  blocks: readonly StyledNode[],
  lines: readonly StyledNode[],
  newId: () => string = () => crypto.randomUUID(),
): MindmapSettings {
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const near = new Map<string, Set<string>>();
  for (const { from, to } of linesAmong(new Set(byId.keys()), lines)) {
    if (from === to) continue;
    near.set(from, (near.get(from) ?? new Set()).add(to));
    near.set(to, (near.get(to) ?? new Set()).add(from));
  }
  const topmost = [...blocks].sort(
    (a, b) => nodeBounds(a).y - nodeBounds(b).y || nodeBounds(a).x - nodeBounds(b).x,
  );
  const seen = new Set<string>();
  const make = (block: StyledNode): MindNode => ({
    id: newId(),
    text: words(block.text) || layerName(block),
    children: [],
  });
  const grow = (start: StyledNode): MindNode => {
    const top = make(start);
    seen.add(start.id);
    const queue: [StyledNode, MindNode][] = [[start, top]];
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [block, node] = next;
      const around = [...(near.get(block.id) ?? [])]
        .filter((id) => !seen.has(id))
        .map((id) => byId.get(id) as StyledNode)
        .sort(byReading);
      for (const child of around) {
        seen.add(child.id);
        const branch = make(child);
        node.children.push(branch);
        queue.push([child, branch]);
      }
    }
    return top;
  };
  const [first] = topmost;
  if (!first) return parseMindmap(null);
  const root = grow(first);
  for (const block of topmost) {
    if (!seen.has(block.id)) root.children.push(grow(block));
  }
  return parseMindmap({ root: { ...root, layout: "mindmap" } });
}

// The innermost frame holding all the nodes (`ancestorsOf`: a node's frames,
// innermost first); null: the page.
export function sharedFrame(
  ids: readonly string[],
  ancestorsOf: (id: string) => readonly string[],
): string | null {
  const [first, ...rest] = ids;
  if (first === undefined) return null;
  const others = rest.map((id) => new Set(ancestorsOf(id)));
  return ancestorsOf(first).find((frame) => others.every((chain) => chain.has(frame))) ?? null;
}

// Where things placed on a frame go: inside it, clear of its edges and its
// name.
export function sheetArea(frame: Box): Box {
  return { x: frame.x + 32, y: frame.y + 48, width: frame.width - 64, height: frame.height - 80 };
}

// Where something pasted of `size` goes: centred on `point` when that is
// free, else the free spot nearest it (diagram.ts `freeSpot`) — inside `area`
// (a frame's) when given, the search starting within it.
export function pasteSpot(
  size: { width: number; height: number },
  point: Point,
  obstacles: readonly Box[],
  area: Box | null,
): Point {
  const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));
  const start = { x: point.x - size.width / 2, y: point.y - size.height / 2 };
  return freeSpot(
    size,
    obstacles,
    area
      ? {
          x: clamp(start.x, area.x, area.x + area.width - size.width),
          y: clamp(start.y, area.y, area.y + area.height - size.height),
        }
      : start,
    area,
  );
}

// How far a diagram made of blocks stands from them.
const BESIDE_GAP = 64;
const FAR = 1e7;

const intersect = (a: Box, b: Box): Box | null => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
};

// Where a new `size` box made of the blocks round `around` goes: in the free
// space (clear of `obstacles`) right of them, else below them — inside
// `area` (a frame's) when given; when the frame has no room for it, right of
// the blocks beyond what is there (the frame then grows to hold it).
export function besideSpot(
  size: { width: number; height: number },
  around: Box,
  obstacles: readonly Box[],
  area: Box | null,
): Point {
  const right = around.x + around.width + BESIDE_GAP;
  const below = around.y + around.height + BESIDE_GAP;
  const clear = (at: Point) =>
    obstacles.every(
      (box) =>
        at.x + size.width <= box.x ||
        box.x + box.width <= at.x ||
        at.y + size.height <= box.y ||
        box.y + box.height <= at.y,
    );
  const inside = (at: Point, region: Box) =>
    at.x >= region.x &&
    at.y >= region.y &&
    at.x + size.width <= region.x + region.width &&
    at.y + size.height <= region.y + region.height;
  const toRight = { x: right, y: around.y };
  const rightHalf = { x: right, y: -FAR, width: 2 * FAR, height: 2 * FAR };
  const tries: [Point, Box][] = [
    [toRight, rightHalf],
    [
      { x: around.x, y: below },
      { x: -FAR, y: below, width: 2 * FAR, height: 2 * FAR },
    ],
  ];
  for (const [start, half] of tries) {
    const region = area ? intersect(area, half) : half;
    if (!region) continue;
    const at = freeSpot(size, obstacles, start, region);
    if (inside(at, region) && clear(at)) return at;
  }
  return freeSpot(size, obstacles, toRight, rightHalf);
}
