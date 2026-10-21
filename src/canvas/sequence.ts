// Sequence diagrams (pure, the design's sheet 15 and the «Последовательность»
// frame): participants in a row with their lifelines, then the scenario top
// to bottom — messages (a call, a reply, an asynchronous one, a call to
// itself), notes, dividers and fragments (alt/else, opt, loop, par/and) that
// nest. Where things go follows from their order alone: the whole diagram
// is one node holding the scenario, laid out here, so the mouse never has to
// line arrows up. Activations are derived (a call opens one on its receiver,
// the reply closes it), numbers run through the diagram.
import type { Box } from "./geometry";
import type { ShapeKind } from "./shapes";

export const PARTICIPANT_KINDS = ["actor", "service", "database", "queue", "external"] as const;
export type ParticipantKind = (typeof PARTICIPANT_KINDS)[number];

// Each kind's name, the caption a head shows when it has none of its own
// (an actor shows none) and its figure (the library shape).
export const PARTICIPANT_INFO: Record<
  ParticipantKind,
  { name: string; caption: string; shape: ShapeKind }
> = {
  actor: { name: "Актор", caption: "", shape: "user" },
  service: { name: "Сервис", caption: "сервис", shape: "service" },
  database: { name: "База данных", caption: "база данных", shape: "database" },
  queue: { name: "Очередь", caption: "очередь", shape: "queue" },
  external: { name: "Внешняя система", caption: "внешняя система", shape: "cloud" },
};

// A participant's kind from the library form of the block it stands for.
export function participantKindOfShape(kind: string | undefined): ParticipantKind {
  if (kind === "user" || kind === "users") return "actor";
  if (kind === "database" || kind === "storage" || kind === "cache") return "database";
  if (kind === "queue") return "queue";
  if (kind === "cloud" || kind === "internet") return "external";
  return "service";
}

export const SEQ_TONES = ["orange", "blue", "violet", "green", "yellow", "grey"] as const;
export type SeqTone = (typeof SEQ_TONES)[number];

// A participant's colours: its figure, lifeline and activations, and the
// numbers of the messages it sends.
export const SEQ_TONE_INFO: Record<SeqTone, { fill: string; border: string; number: string }> = {
  orange: { fill: "#fdebdd", border: "#e39a62", number: "#b47c51" },
  blue: { fill: "#e6eefb", border: "#7fa0da", number: "#6980ab" },
  violet: { fill: "#eee7fb", border: "#a28ae0", number: "#8470af" },
  green: { fill: "#e3f2ea", border: "#6fb08c", number: "#5d8c70" },
  yellow: { fill: "#fcf3d2", border: "#d2ae3c", number: "#9a7b1e" },
  grey: { fill: "#f2efed", border: "#a8a09b", number: "#7d746f" },
};

export const MESSAGE_KINDS = ["sync", "reply", "async"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export const MESSAGE_INFO: Record<MessageKind, { name: string; hint: string }> = {
  sync: { name: "Вызов", hint: "ждёт ответа: HTTP, gRPC, SQL" },
  reply: { name: "Ответ", hint: "пунктир, возвращает управление" },
  async: { name: "Событие", hint: "отправил и пошёл дальше: события, очередь" },
};

export const FRAGMENT_OPS = ["alt", "opt", "loop", "par"] as const;
export type FragmentOp = (typeof FRAGMENT_OPS)[number];

export const FRAGMENT_INFO: Record<
  FragmentOp,
  { name: string; fill: string; border: string; tag: string; split?: string }
> = {
  alt: { name: "Ветвление", fill: "#f8f5fe", border: "#d9ccf6", tag: "#6d28d9", split: "иначе" },
  opt: { name: "Необязательно", fill: "#f4f7fd", border: "#c9d7f1", tag: "#1e4fa8" },
  loop: { name: "Повтор", fill: "#fffbef", border: "#ead9a0", tag: "#9a6b00" },
  par: { name: "Параллельно", fill: "#f3faf6", border: "#bfe0cc", tag: "#2f7a50", split: "и" },
};

export interface Participant {
  id: string;
  name: string;
  caption?: string;
  kind: ParticipantKind;
  tone: SeqTone;
  // The block it stands for: its name and icon come from it, live. A block
  // that is gone leaves the name and icon last kept here.
  ref?: string;
  // The page of that block when it is another page's (participant-links.ts:
  // read from the project's block index, never from that page's document).
  // Absent: this page.
  refPage?: string;
  // Its block's icon, kept when the participant was unlinked from it: the
  // lists and the panel show it (the diagram draws the kind's figure).
  icons?: string[];
}

export type SeqItem =
  | {
      type: "message";
      id: string;
      from: string;
      to: string;
      text: string;
      kind: MessageKind;
      // Left out of the step numbers (the panel's «Номер шага» off): it gets
      // none and the next message takes its number.
      numbered?: false;
    }
  | { type: "note"; id: string; over: string; text: string }
  | { type: "divider"; id: string; text: string }
  | { type: "start"; id: string; op: FragmentOp; text: string }
  | { type: "else"; id: string; text: string }
  | { type: "end"; id: string };

// How far apart rows and columns are: «Плотно», «Обычно», «Шире».
export const SEQ_DENSITIES = ["dense", "normal", "wide"] as const;
export type SeqDensity = (typeof SEQ_DENSITIES)[number];

export const SEQ_DENSITY_INFO: Record<SeqDensity, { name: string; factor: number }> = {
  dense: { name: "Плотно", factor: 0.8 },
  normal: { name: "Обычно", factor: 1 },
  wide: { name: "Шире", factor: 1.25 },
};

// How a diagram is shown (not what happens in it); absent = the default.
export interface SequenceDisplay {
  // Message numbers (on by default).
  numbered?: false;
  // Activation bars on the lifelines (on by default).
  activations?: false;
  // Replies drawn solid (dashed by default).
  replies?: "solid";
  // Row and column spacing (normal by default).
  density?: Exclude<SeqDensity, "normal">;
}

export interface SequenceSettings extends SequenceDisplay {
  participants: Participant[];
  items: SeqItem[];
}

// A stored diagram's display settings, defaults left out.
export function sequenceDisplay(raw: Record<string, unknown>): SequenceDisplay {
  return {
    ...(raw.numbered === false && { numbered: false as const }),
    ...(raw.activations === false && { activations: false as const }),
    ...(raw.replies === "solid" && { replies: "solid" as const }),
    ...((raw.density === "dense" || raw.density === "wide") && { density: raw.density }),
  };
}

export const MAX_PARTICIPANTS = 24;
export const MAX_ITEMS = 400;

const text = (value: unknown, max: number) =>
  typeof value === "string"
    ? value
        .replace(/\s*\n\s*/g, " ")
        .trim()
        .slice(0, max)
    : "";
const pick = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
  (list as readonly unknown[]).includes(value) ? (value as T) : fallback;

export function parseSequence(value: unknown): SequenceSettings {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const participants: Participant[] = [];
  const ids = new Set<string>();
  for (const item of Array.isArray(raw.participants)
    ? raw.participants.slice(0, MAX_PARTICIPANTS)
    : []) {
    if (typeof item !== "object" || item === null) continue;
    const p = item as Record<string, unknown>;
    const id = text(p.id, 100);
    if (!id || ids.has(id)) continue;
    ids.add(id);
    const caption = text(p.caption, 60);
    const ref = text(p.ref, 100);
    const refPage = ref ? text(p.refPage, 100) : "";
    participants.push({
      id,
      name: text(p.name, 80) || id,
      ...(caption && { caption }),
      kind: pick(PARTICIPANT_KINDS, p.kind, "service"),
      tone: pick(SEQ_TONES, p.tone, "blue"),
      ...(ref && { ref }),
      ...(refPage && { refPage }),
      ...(Array.isArray(p.icons) && {
        icons: p.icons
          .filter((id): id is string => typeof id === "string" && id.length <= 100)
          .slice(0, 8),
      }),
    });
  }
  const items: SeqItem[] = [];
  const seen = new Set<string>();
  let depth = 0;
  for (const item of Array.isArray(raw.items) ? raw.items.slice(0, MAX_ITEMS) : []) {
    if (typeof item !== "object" || item === null) continue;
    const i = item as Record<string, unknown>;
    const id = text(i.id, 100);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    switch (i.type) {
      case "message": {
        const from = text(i.from, 100);
        const to = text(i.to, 100);
        if (!ids.has(from) || !ids.has(to)) break;
        items.push({
          type: "message",
          id,
          from,
          to,
          text: text(i.text, 200),
          kind: pick(MESSAGE_KINDS, i.kind, "sync"),
          ...(i.numbered === false && { numbered: false as const }),
        });
        break;
      }
      case "note": {
        const over = text(i.over, 100);
        if (ids.has(over)) items.push({ type: "note", id, over, text: text(i.text, 300) });
        break;
      }
      case "divider":
        items.push({ type: "divider", id, text: text(i.text, 120) });
        break;
      case "start":
        depth++;
        items.push({
          type: "start",
          id,
          op: pick(FRAGMENT_OPS, i.op, "alt"),
          text: text(i.text, 120),
        });
        break;
      case "else":
        if (depth > 0) items.push({ type: "else", id, text: text(i.text, 120) });
        break;
      case "end":
        if (depth > 0) {
          depth--;
          items.push({ type: "end", id });
        }
        break;
    }
  }
  // Fragments left open are closed at the end.
  for (; depth > 0; depth--) items.push({ type: "end", id: `end-${depth}-${items.length}` });
  return { participants, items, ...sequenceDisplay(raw) };
}

// --- layout ---

export const SEQ_COLUMN = 220;
export const SEQ_HEAD = 136;
export const SEQ_PAD = 24;
// A head's width (its figure, name and caption), centred on its lifeline.
export const SEQ_HEAD_WIDTH = 140;
// An empty diagram is this big: room for its first participant's place and
// the card offering to add one.
export const SEQ_EMPTY = { width: 600, height: 300 };
// A head's figure (the library shape) in the head. Heads, words and rows
// are the design's × 1.3 (its columns are 170 px, these 220), so a diagram
// keeps the design's proportions.
export const SEQ_FIGURE = { width: 100, height: 68 };
export const ACTIVATION = 14;

const ROW = {
  message: 44,
  self: 62,
  note: 50,
  divider: 46,
  start: 46,
  else: 36,
  end: 20,
} as const;
// The least a row takes: at «Плотно» words and arrows still clear the next
// row's.
const MIN_ROW: Record<keyof typeof ROW, number> = {
  message: 38,
  self: 54,
  note: 46,
  divider: 36,
  start: 40,
  else: 32,
  end: 18,
};

export interface LaidParticipant {
  participant: Participant;
  x: number;
  // The head: the figure, the name and the caption under it.
  head: Box;
}

export interface LaidMessage {
  item: Extract<SeqItem, { type: "message" }>;
  y: number;
  x1: number;
  x2: number;
  self: boolean;
  number: number | null;
  // The sender's tone (its number's colour).
  tone: SeqTone;
  // Drawn dashed: a reply, unless the diagram draws replies solid.
  dashed: boolean;
}

export interface LaidActivation {
  participant: string;
  x: number;
  y1: number;
  y2: number;
  tone: SeqTone;
}

export interface LaidFragment {
  start: Extract<SeqItem, { type: "start" }>;
  box: Box;
  splits: { item: Extract<SeqItem, { type: "else" }>; y: number }[];
}

export interface SequenceLayout {
  width: number;
  height: number;
  participants: LaidParticipant[];
  messages: LaidMessage[];
  activations: LaidActivation[];
  fragments: LaidFragment[];
  notes: { item: Extract<SeqItem, { type: "note" }>; box: Box }[];
  dividers: { item: Extract<SeqItem, { type: "divider" }>; y: number }[];
  // Every item's row (its top and bottom), for picking and inserting.
  rows: { id: string; top: number; bottom: number }[];
  lifelineTop: number;
  lifelineBottom: number;
  // The distance between neighbouring lifelines (by the density).
  column: number;
  // Where it is laid out from (the node's top-left corner).
  origin: { x: number; y: number };
}

// The diagram laid out from `origin` (the node's top-left corner).
export function layoutSequence(
  settings: SequenceSettings,
  origin: { x: number; y: number },
): SequenceLayout {
  const factor = SEQ_DENSITY_INFO[settings.density ?? "normal"].factor;
  const column = Math.round(SEQ_COLUMN * factor);
  const row = (kind: keyof typeof ROW) => Math.max(MIN_ROW[kind], Math.round(ROW[kind] * factor));
  const half = SEQ_HEAD_WIDTH / 2;
  // Without activation bars nothing opens: arrows meet the lifelines.
  const bars = settings.activations !== false;
  const columns = new Map<string, number>();
  const participants = settings.participants.map((participant, i) => {
    const x = origin.x + SEQ_PAD + half + i * column;
    columns.set(participant.id, i);
    return {
      participant,
      x,
      head: { x: x - half, y: origin.y, width: SEQ_HEAD_WIDTH, height: SEQ_HEAD - 8 },
    };
  });
  const colX = (id: string) => participants[columns.get(id) ?? 0]?.x ?? origin.x;
  const tones = new Map(settings.participants.map((p) => [p.id, p.tone]));
  const lifelineTop = origin.y + SEQ_HEAD;
  let y = lifelineTop + 16;
  const messages: LaidMessage[] = [];
  const notes: SequenceLayout["notes"] = [];
  const dividers: SequenceLayout["dividers"] = [];
  const rows: SequenceLayout["rows"] = [];
  const activations: LaidActivation[] = [];
  // Open activations per participant (their tops), innermost last.
  const open = new Map<string, number[]>();
  const depthOf = (id: string) => open.get(id)?.length ?? 0;
  const activate = (id: string, at: number) => {
    if (bars) open.set(id, [...(open.get(id) ?? []), at]);
  };
  const edge = (id: string, towards: number) => {
    const depth = depthOf(id);
    return colX(id) + (depth > 0 ? (ACTIVATION / 2 + (depth - 1) * 6) * Math.sign(towards) : 0);
  };
  const close = (id: string, at: number) => {
    const stack = open.get(id);
    const top = stack?.pop();
    if (top === undefined) return;
    const depth = stack?.length ?? 0;
    activations.push({
      participant: id,
      x: colX(id) - ACTIVATION / 2 + depth * 6,
      y1: top,
      y2: at,
      tone: tones.get(id) ?? "blue",
    });
  };
  // Fragments being laid out: their participants span and splits.
  const stack: {
    start: Extract<SeqItem, { type: "start" }>;
    top: number;
    min: number;
    max: number;
    splits: LaidFragment["splits"];
    // How deep each participant's activations were when it started, and
    // after its first branch (alt and par branches are alternatives: each
    // starts from the same state, and the diagram goes on from the first).
    before: Map<string, number>;
    after: Map<string, number> | null;
  }[] = [];
  const depths = () => new Map([...open].map(([id, tops]) => [id, tops.length]));
  // Brings the open activations to `target` at height `at`.
  const restore = (target: Map<string, number>, at: number) => {
    for (const id of new Set([...open.keys(), ...target.keys()])) {
      const want = target.get(id) ?? 0;
      while (depthOf(id) > want) close(id, at);
      while (depthOf(id) < want) open.set(id, [...(open.get(id) ?? []), at]);
    }
  };
  const fragments: LaidFragment[] = [];
  const touch = (...ids: string[]) => {
    for (const frame of stack) {
      for (const id of ids) {
        const index = columns.get(id) ?? 0;
        frame.min = Math.min(frame.min, index);
        frame.max = Math.max(frame.max, index);
      }
    }
  };
  let number = 0;
  for (const item of settings.items) {
    const top = y;
    switch (item.type) {
      case "message": {
        const self = item.from === item.to;
        const rowY = y + 31;
        if (item.kind === "sync" && !self) {
          // The call opens an activation on its receiver.
          const x1 = edge(item.from, colX(item.to) - colX(item.from));
          activate(item.to, rowY);
          const x2 = edge(item.to, colX(item.from) - colX(item.to));
          messages.push(laid(item, rowY, x1, x2));
        } else if (item.kind === "reply" && !self) {
          const x1 = edge(item.from, colX(item.to) - colX(item.from));
          close(item.from, rowY);
          const x2 = edge(item.to, colX(item.from) - colX(item.to));
          messages.push(laid(item, rowY, x1, x2));
        } else if (self) {
          const x1 = edge(item.from, 1);
          if (item.kind === "sync") {
            activate(item.from, rowY + 17);
            close(item.from, rowY + 36);
          }
          messages.push(laid(item, rowY, x1, x1, true));
        } else {
          const x1 = edge(item.from, colX(item.to) - colX(item.from));
          const x2 = edge(item.to, colX(item.from) - colX(item.to));
          messages.push(laid(item, rowY, x1, x2));
        }
        touch(item.from, item.to);
        y += row(self ? "self" : "message");
        break;
      }
      case "note": {
        const x = colX(item.over);
        const lines = Math.max(1, Math.ceil(item.text.length / 22));
        const height = 20 + lines * 20;
        notes.push({ item, box: { x: x - 108, y: y + 8, width: 216, height } });
        touch(item.over);
        y += Math.max(row("note"), height + 16);
        break;
      }
      case "divider":
        dividers.push({ item, y: y + row("divider") / 2 });
        y += row("divider");
        break;
      case "start":
        stack.push({
          start: item,
          top: y + 6,
          min: Number.POSITIVE_INFINITY,
          max: -1,
          splits: [],
          before: depths(),
          after: null,
        });
        y += row("start");
        break;
      case "else": {
        const frame = stack.at(-1);
        if (frame) {
          frame.splits.push({ item, y: y + 6 });
          frame.after ??= depths();
          restore(frame.before, y + 6);
        }
        y += row("else");
        break;
      }
      case "end": {
        const frame = stack.pop();
        if (frame) {
          if (frame.after) restore(frame.after, y + 6);
          const depth = stack.length;
          const min = Number.isFinite(frame.min) ? frame.min : 0;
          const max = frame.max >= 0 ? frame.max : Math.min(1, participants.length - 1);
          const left = (participants[min]?.x ?? origin.x) - half + depth * 10;
          const right = (participants[max]?.x ?? origin.x) + half - depth * 10;
          fragments.push({
            start: frame.start,
            box: {
              x: left,
              y: frame.top,
              width: Math.max(SEQ_HEAD_WIDTH, right - left),
              height: y + 6 - frame.top,
            },
            splits: frame.splits,
          });
        }
        y += row("end");
        break;
      }
    }
    rows.push({ id: item.id, top, bottom: y });
  }
  // An empty diagram keeps room for its first participant and the card.
  const empty = participants.length === 0;
  const bottom = empty ? Math.max(y + 16, origin.y + SEQ_EMPTY.height - 8) : y + 16;
  for (const id of open.keys()) while (depthOf(id) > 0) close(id, bottom - 8);
  const width = Math.max(
    SEQ_PAD * 2 + (Math.max(1, participants.length) - 1) * column + SEQ_HEAD_WIDTH,
    empty ? SEQ_EMPTY.width : 0,
  );
  return {
    width,
    height: bottom - origin.y + 8,
    participants,
    messages,
    activations,
    // Outer fragments first (they are drawn under the inner ones).
    fragments: fragments.reverse(),
    notes,
    dividers,
    rows,
    lifelineTop,
    lifelineBottom: bottom,
    column,
    origin: { x: origin.x, y: origin.y },
  };

  function laid(
    item: Extract<SeqItem, { type: "message" }>,
    rowY: number,
    x1: number,
    x2: number,
    self = false,
  ): LaidMessage {
    const counted = settings.numbered !== false && item.numbered !== false;
    if (counted) number++;
    return {
      item,
      y: rowY,
      x1,
      x2,
      self,
      number: counted ? number : null,
      tone: tones.get(item.from) ?? "blue",
      dashed: item.kind === "reply" && settings.replies !== "solid",
    };
  }
}

// A message's step number as the diagram shows it (null: none — numbers
// are off, or this message is left out of them).
export function messageNumber(settings: SequenceSettings, id: string): number | null {
  if (settings.numbered === false) return null;
  let number = 0;
  for (const item of settings.items) {
    if (item.type !== "message" || item.numbered === false) {
      if (item.id === id) return null;
      continue;
    }
    number++;
    if (item.id === id) return number;
  }
  return null;
}

// What is under a point: a participant's head, an item's row (a message
// between its ends, a note, a fragment's tag), or nothing.
export function sequenceHit(
  layout: SequenceLayout,
  p: { x: number; y: number },
): { participant: string } | { item: string } | null {
  for (const head of layout.participants) {
    const box = head.head;
    if (p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height) {
      return { participant: head.participant.id };
    }
  }
  for (const message of layout.messages) {
    const left = Math.min(message.x1, message.x2) - 8;
    const right = Math.max(message.x1, message.x2) + (message.self ? 48 : 8);
    if (
      p.x >= left &&
      p.x <= right &&
      p.y >= message.y - 28 &&
      p.y <= message.y + (message.self ? 30 : 8)
    ) {
      return { item: message.item.id };
    }
  }
  for (const note of layout.notes) {
    const box = note.box;
    if (p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height) {
      return { item: note.item.id };
    }
  }
  for (const fragment of [...layout.fragments].reverse()) {
    const { box } = fragment;
    if (p.x >= box.x && p.x <= box.x + 200 && p.y >= box.y && p.y <= box.y + 32) {
      return { item: fragment.start.id };
    }
    for (const split of fragment.splits) {
      if (p.x >= box.x && p.x <= box.x + box.width && Math.abs(p.y - split.y) <= 10) {
        return { item: split.item.id };
      }
    }
  }
  for (const divider of layout.dividers) {
    if (Math.abs(p.y - divider.y) <= 13) return { item: divider.item.id };
  }
  return null;
}

// The index to insert a new item at for a point's height (between rows).
export function insertIndex(layout: SequenceLayout, y: number): number {
  const index = layout.rows.findIndex((row) => y < (row.top + row.bottom) / 2);
  return index === -1 ? layout.rows.length : index;
}

// The lifeline near a point's x (below the heads), if any.
export function lifelineAt(
  layout: SequenceLayout,
  p: { x: number; y: number },
  reach: number,
): string | null {
  if (p.y < layout.lifelineTop || p.y > layout.lifelineBottom) return null;
  const near = layout.participants.find((head) => Math.abs(head.x - p.x) <= reach);
  return near?.participant.id ?? null;
}

// --- editing helpers ---

// The next participant's tone: the first not taken yet.
export function nextTone(participants: readonly Participant[]): SeqTone {
  const used = new Set(participants.map((p) => p.tone));
  return (
    SEQ_TONES.find((tone) => !used.has(tone)) ??
    (SEQ_TONES[participants.length % SEQ_TONES.length] as SeqTone)
  );
}

// The item's span: a fragment's start with everything to its end, else
// the item alone.
export function itemSpan(items: readonly SeqItem[], index: number): [number, number] {
  if (items[index]?.type !== "start") return [index, index];
  let depth = 0;
  for (let i = index; i < items.length; i++) {
    const item = items[i] as SeqItem;
    if (item.type === "start") depth++;
    if (item.type === "end" && --depth === 0) return [index, i];
  }
  return [index, items.length - 1];
}

// The item moved one place up or down (a fragment with its content); else,
// end and a fragment's start skip over whole fragments.
export function moveItem(items: readonly SeqItem[], id: string, by: -1 | 1): SeqItem[] | null {
  const index = items.findIndex((item) => item.id === id);
  const item = items[index];
  if (!item || item.type === "else" || item.type === "end") return null;
  const [from, to] = itemSpan(items, index);
  const block = items.slice(from, to + 1);
  const rest = [...items.slice(0, from), ...items.slice(to + 1)];
  let at = from + by;
  if (by === 1) {
    // Past the next item (a whole fragment when it starts one).
    const next = rest[from];
    if (!next) return null;
    const [, end] = next.type === "start" ? itemSpan(rest, from) : [from, from];
    at = end + 1;
  } else {
    if (from === 0) return null;
    const previous = rest[from - 1];
    if (previous?.type === "end") {
      // Before the start of the fragment that ends there.
      let depth = 0;
      for (let i = from - 1; i >= 0; i--) {
        const candidate = rest[i] as SeqItem;
        if (candidate.type === "end") depth++;
        if (candidate.type === "start" && --depth === 0) {
          at = i;
          break;
        }
      }
    } else at = from - 1;
  }
  return [...rest.slice(0, at), ...block, ...rest.slice(at)];
}

// Removes an item: a fragment's start unwraps it (its else and end go too),
// a participant's removal takes its messages and notes.
export function removeItem(items: readonly SeqItem[], id: string): SeqItem[] {
  const index = items.findIndex((item) => item.id === id);
  const item = items[index];
  if (!item) return [...items];
  if (item.type === "start") {
    const [, end] = itemSpan(items, index);
    let depth = 0;
    return items.filter((other, i) => {
      if (i < index || i > end) return true;
      if (other.type === "start") depth++;
      const own = depth === 1 && (other.type === "else" || i === index || i === end);
      if (other.type === "end") depth--;
      return !own;
    });
  }
  if (item.type === "end") return [...items];
  return items.filter((other) => other.id !== id);
}

export function removeParticipant(settings: SequenceSettings, id: string): SequenceSettings {
  return parseSequence({
    ...settings,
    participants: settings.participants.filter((p) => p.id !== id),
    items: settings.items.filter(
      (item) =>
        !(item.type === "message" && (item.from === id || item.to === id)) &&
        !(item.type === "note" && item.over === id),
    ),
  });
}

// Wraps an item (with its span) in a fragment.
export function wrapItem(
  items: readonly SeqItem[],
  id: string,
  op: FragmentOp,
  ids: { start: string; end: string },
): SeqItem[] {
  const index = items.findIndex((item) => item.id === id);
  if (index === -1) return [...items];
  const [from, to] = itemSpan(items, index);
  return [
    ...items.slice(0, from),
    { type: "start", id: ids.start, op, text: op === "loop" ? "повтор" : "условие" },
    ...items.slice(from, to + 1),
    { type: "end", id: ids.end },
    ...items.slice(to + 1),
  ];
}

// The item (a fragment with all it holds) moved to `boundary`: the place
// before `items[boundary]` (`items.length`: the end). Null when that changes
// nothing or cannot be (an else or an end alone; a place inside itself).
export function moveItemTo(
  items: readonly SeqItem[],
  id: string,
  boundary: number,
): SeqItem[] | null {
  const index = items.findIndex((item) => item.id === id);
  const item = items[index];
  if (!item || item.type === "else" || item.type === "end") return null;
  const [from, to] = itemSpan(items, index);
  const place = Math.max(0, Math.min(items.length, boundary));
  if (place >= from && place <= to + 1) return null;
  const block = items.slice(from, to + 1);
  const rest = [...items.slice(0, from), ...items.slice(to + 1)];
  const at = place > to ? place - block.length : place;
  return [...rest.slice(0, at), ...block, ...rest.slice(at)];
}

// A participant moved to `slot`: the place before the participant now at
// that index (the length: after the last). Its lifeline and messages go with
// it; the messages keep their order. Null when it stays where it is.
export function moveParticipantTo(
  participants: readonly Participant[],
  id: string,
  slot: number,
): Participant[] | null {
  const index = participants.findIndex((p) => p.id === id);
  const moved = participants[index];
  if (!moved) return null;
  const place = Math.max(0, Math.min(participants.length, slot));
  const target = place > index ? place - 1 : place;
  if (target === index) return null;
  const rest = participants.filter((p) => p.id !== id);
  rest.splice(target, 0, moved);
  return rest;
}

// A new participant put at `index` (those from there on shift right).
export function insertParticipant(
  participants: readonly Participant[],
  index: number,
  participant: Participant,
): Participant[] {
  const at = Math.max(0, Math.min(participants.length, index));
  return [...participants.slice(0, at), participant, ...participants.slice(at)];
}

// A block of the page a participant may stand for.
export interface SeqBlock {
  id: string;
  name: string;
  // Its library form (a participant's kind follows it).
  kind?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

// Participants standing for blocks («Взять блоки со схемы»): in the blocks'
// order from left to right (top to bottom when level), each linked to its
// block with a kind from its form; blocks a participant already stands for
// are left out, and no more than the diagram takes.
export function participantsFromBlocks(
  blocks: readonly SeqBlock[],
  existing: readonly Participant[],
  newId: () => string = () => crypto.randomUUID(),
): Participant[] {
  const linked = new Set(existing.flatMap((p) => (p.ref ? [p.ref] : [])));
  const centre = (block: SeqBlock) => block.x + block.width / 2;
  const ordered = blocks
    .filter((block) => !linked.has(block.id))
    .sort((a, b) => centre(a) - centre(b) || a.y - b.y);
  const all = [...existing];
  const made: Participant[] = [];
  for (const block of ordered) {
    if (all.length >= MAX_PARTICIPANTS) break;
    const participant: Participant = {
      id: newId(),
      name: block.name,
      kind: participantKindOfShape(block.kind),
      tone: nextTone(all),
      ref: block.id,
    };
    made.push(participant);
    all.push(participant);
  }
  return made;
}
