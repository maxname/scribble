// Editing a sequence diagram on the canvas (pure, the design's 2.1–2.5):
// where its affordances go — the first participant's place in an empty
// diagram, the «+» in the gaps between heads, the slot a dragged head lands
// in, the grip of a picked item and the row it is dropped at, a message's
// words and a head's name for typing in place — and a pulled message waiting
// for its words and type (written by Enter, dropped by Esc). All in the
// diagram's own units (sequence.ts `layoutSequence`).

import type { Box, Point } from "./geometry";
import {
  type LaidMessage,
  type MessageKind,
  type Participant,
  SEQ_HEAD_WIDTH,
  SEQ_PAD,
  type SequenceLayout,
  type SequenceSettings,
} from "./sequence";

// A head's name as render-sequence.ts draws it: its size and its top below
// the head's.
export const HEAD_NAME = { size: 16, top: 76 };
// Its caption (mono) under the name.
export const HEAD_CAPTION = { size: 13, top: 97 };
// A message's words (mono) on their pill.
export const MESSAGE_LABEL = { size: 15, height: 23 };
// Its number: a disc before the words.
export const MESSAGE_NUMBER = { radius: 11, size: 12, room: 29 };

// Where a message's words go: centred over the arrow, or left-aligned right
// of a call to itself; `y` is their middle.
export function messageLabelAnchor(message: LaidMessage): {
  x: number;
  y: number;
  align: "left" | "center";
} {
  return message.self
    ? { x: message.x1 + 54, y: message.y + 11, align: "left" }
    : { x: (message.x1 + message.x2) / 2, y: message.y - 16, align: "center" };
}

// Where the words alone go (the field typing them leaves the number shown
// before them): the anchor moved past the number.
export function messageWordsAnchor(message: LaidMessage): ReturnType<typeof messageLabelAnchor> {
  const anchor = messageLabelAnchor(message);
  if (message.number === null) return anchor;
  const room = MESSAGE_NUMBER.room;
  return { ...anchor, x: anchor.x + (anchor.align === "left" ? room : room / 2) };
}

// --- an empty diagram ---

// The first participant's place: a dashed head «Участник» and its lifeline.
export const EMPTY_HEAD = { width: 140, height: 84 };

export function emptyPlace(
  origin: Point,
  size: { height: number },
): { head: Box; lifeline: { x: number; top: number; bottom: number } } {
  const x = origin.x + SEQ_PAD + SEQ_HEAD_WIDTH / 2;
  const head = {
    x: x - EMPTY_HEAD.width / 2,
    y: origin.y + 16,
    width: EMPTY_HEAD.width,
    height: EMPTY_HEAD.height,
  };
  return {
    head,
    lifeline: { x, top: head.y + head.height, bottom: origin.y + size.height - 16 },
  };
}

// Where the card offering the first participants goes: right of that place.
export function emptyCardArea(origin: Point, size: { width: number; height: number }): Box {
  const left = origin.x + SEQ_PAD + SEQ_HEAD_WIDTH + 16;
  return {
    x: left,
    y: origin.y,
    width: Math.max(0, origin.x + size.width - SEQ_PAD - left),
    height: size.height,
  };
}

// --- a new participant between heads ---

// A gap a new participant can go in: before the participant at `index` (the
// count: after the last), the «+» at `x`, the heads' band from `top` to
// `bottom`, and the gap's extent across (`left`–`right`).
export interface HeadGap {
  index: number;
  x: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
}

// The gaps between neighbouring heads and the one right of the last.
export function headGaps(layout: SequenceLayout): HeadGap[] {
  const heads = layout.participants;
  return heads.map((laid, i) => {
    const next = heads[i + 1];
    const left = laid.head.x + laid.head.width;
    const right = next ? next.head.x : left + SEQ_PAD;
    return {
      index: i + 1,
      x: next ? (left + right) / 2 : left + 12,
      top: laid.head.y,
      bottom: laid.head.y + laid.head.height,
      left,
      right,
    };
  });
}

// The gap under a point (within the heads' band), if any.
export function gapAt(layout: SequenceLayout, p: Point): HeadGap | null {
  return (
    headGaps(layout).find(
      (gap) => p.y >= gap.top && p.y <= gap.bottom && p.x > gap.left && p.x < gap.right,
    ) ?? null
  );
}

// --- a participant dragged by its head ---

// The slot a head dropped at `x` goes to: before the first lifeline right of
// it (the count: after the last).
export function headSlot(layout: SequenceLayout, x: number): number {
  return layout.participants.filter((laid) => laid.x < x).length;
}

// Where a slot is: half a column out from the lifelines on each side.
export function slotX(layout: SequenceLayout, slot: number): number {
  const heads = layout.participants;
  const first = heads[0];
  const last = heads.at(-1);
  if (!first || !last) return 0;
  if (slot <= 0) return first.x - layout.column / 2;
  if (slot >= heads.length) return last.x + layout.column / 2;
  return ((heads[slot - 1]?.x ?? 0) + (heads[slot]?.x ?? 0)) / 2;
}

// --- items dragged by their grip ---

// The ⋮⋮ grip of a picked item (a message, a note, a divider or a fragment):
// its middle, left of it.
export function gripPlace(layout: SequenceLayout, id: string): Point | null {
  const message = layout.messages.find((laid) => laid.item.id === id);
  if (message) {
    return {
      x: Math.min(message.x1, message.x2) - 16,
      y: message.self ? message.y + 11 : message.y - 10,
    };
  }
  const note = layout.notes.find((laid) => laid.item.id === id);
  if (note) return { x: note.box.x - 12, y: note.box.y + note.box.height / 2 };
  const fragment = layout.fragments.find((laid) => laid.start.id === id);
  if (fragment) return { x: fragment.box.x - 12, y: fragment.box.y + 21 };
  const divider = layout.dividers.find((laid) => laid.item.id === id);
  const first = layout.participants[0];
  if (divider && first) return { x: first.head.x - 12, y: divider.y };
  return null;
}

// The height of the place before row `index` (the count: after the last).
export function boundaryY(layout: SequenceLayout, index: number): number {
  const row = layout.rows[index];
  if (row) return row.top;
  return layout.rows.at(-1)?.bottom ?? layout.lifelineTop + 16;
}

// --- what the page shows over the canvas ---

// The sequence being edited, for the page's overlays (SequenceOverlay.tsx):
// whether it is empty (its card), the «+» popover open for a gap, a pulled
// message waiting for its words, words typed in place, a head being dragged.
export interface SeqEditState {
  empty: boolean;
  insert: { index: number } | null;
  draft: { kind: MessageKind; self: boolean } | null;
  label: { kind: "message" | "participant"; id: string; text: string } | null;
  drag: { participant: Participant } | null;
}

// Where those overlays go (screen px, canvas coordinates), read after every
// frame: the diagram's box; the empty diagram's first place, its lifeline and
// the area for the card; the foot of the open popover's gap line; the middle of the
// pulled message's arrow; the words typed in place (their anchor, middle and
// alignment); the dragged head.
export interface SeqPlaces {
  box: Box;
  empty: { head: Box; lifeline: { x: number; top: number; bottom: number }; card: Box } | null;
  insert: Point | null;
  draft: Point | null;
  label: { x: number; y: number; align: "left" | "center"; zoom: number } | null;
  drag: Box | null;
}

// --- a pulled message waiting for its words ---

// After a pull from one lifeline to another (or the same): where the message
// goes, its words as typed and its type («Вызов», «Ответ», «Событие»).
export interface MessageDraft {
  from: string;
  to: string;
  index: number;
  text: string;
  kind: MessageKind;
}

// The draft written (Enter: one new message at its place) or dropped (Esc:
// nothing changes).
export function settleDraft(
  settings: SequenceSettings,
  draft: MessageDraft,
  outcome: "commit" | "cancel",
  id: string,
): SequenceSettings {
  const ids = new Set(settings.participants.map((p) => p.id));
  if (outcome === "cancel" || !ids.has(draft.from) || !ids.has(draft.to)) return settings;
  const items = [...settings.items];
  items.splice(Math.max(0, Math.min(items.length, draft.index)), 0, {
    type: "message",
    id,
    from: draft.from,
    to: draft.to,
    text: draft.text.trim(),
    kind: draft.kind,
  });
  return { ...settings, items };
}
