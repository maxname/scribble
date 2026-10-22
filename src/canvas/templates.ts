// «Шаблоны проекта» (pure): what a copy of one of the project's diagrams
// carries when the «+ Вставить» palette puts it in (editor `insertTemplate`).
// The template is a stored node — this page's from its live document,
// another page's from the server's index (shared/page-diagrams.ts) — read
// loosely; the copy gets a new id, its own place and frame.
import type { RawNode } from "@shared/preview";
import { type DiagramKind, type DiagramRoom, isDiagramKind, parseDiagramRoom } from "./diagram";

// What the copy is written with (`addNode`): its kind, size, name and
// content; the room its box was given when it has one.
export interface TemplateCopy {
  type: DiagramKind;
  width: number;
  height: number;
  text: string;
  sequence?: unknown;
  mindmap?: unknown;
  er?: unknown;
  room?: DiagramRoom;
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

// A participant standing for a block keeps standing for it: a block of the
// template's page is named by that page (`refPage`) when the copy goes to
// another page, and one of the page the copy goes to by none.
function relinked(sequence: unknown, from: string, here: string): unknown {
  const settings = record(sequence);
  if (!settings || !Array.isArray(settings.participants)) return sequence;
  return {
    ...settings,
    participants: settings.participants.map((entry) => {
      const participant = record(entry);
      if (!participant || typeof participant.ref !== "string") return entry;
      const page = typeof participant.refPage === "string" ? participant.refPage : from;
      const { refPage: _refPage, ...rest } = participant;
      return page === here ? rest : { ...rest, refPage: page };
    }),
  };
}

// The copy of template `node` from page `from` for page `here`; null when
// it is no diagram (or has no size). Its words and content are kept as they
// are (the editor reads them through the same parsers as any node); ids
// inside it (participants, items, a map's nodes, tables) are the diagram's
// own and need no change.
export function templateCopy(node: RawNode, from: string, here: string): TemplateCopy | null {
  const type = node.type;
  const { width, height } = node;
  if (!isDiagramKind(type)) return null;
  if (typeof width !== "number" || typeof height !== "number") return null;
  if (!(Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0)) return null;
  const content =
    type === "sequence"
      ? { sequence: relinked(node.sequence, from, here) }
      : type === "mindmap"
        ? { mindmap: node.mindmap }
        : { er: node.er };
  return {
    type,
    width,
    height,
    text: typeof node.text === "string" ? node.text : "",
    ...content,
    ...(parseDiagramRoom(node.room) && { room: parseDiagramRoom(node.room) ?? undefined }),
  };
}
