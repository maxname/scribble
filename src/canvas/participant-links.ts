// Participants standing for blocks of other pages (pure, stage 12 B): a
// participant may carry `ref` + `refPage`, another page's block. What it
// shows — the block's name and icons — comes from the project's block index
// (shared/page-blocks.ts, stored by the server with each page and fetched
// by `useProjectBlocks`), never from that page's document, and is never
// written back: the participant keeps the name and icon it was linked with,
// which old clients and a lost link show. Also the pickers' grouping: this
// page's blocks, then «Другие страницы» page by page, searched.
import type { PageBlock, ProjectPageBlocks } from "@shared/page-blocks";
import {
  MAX_PARTICIPANTS,
  nextTone,
  type Participant,
  type ParticipantKind,
  participantKindOfShape,
} from "./sequence";
import { isShapeKind, type ShapeId, shapeInfo } from "./shapes";

// A block of another page as the pickers and the panel show it.
export interface ElsewhereBlock {
  id: string;
  page: string;
  pageName: string;
  // Its name, or its form's when it has no words.
  name: string;
  // The kind a participant standing for it takes.
  kind: ParticipantKind;
  // Its form by name («База данных»).
  form: string;
  icons: readonly string[];
  // The sheet holding it on its page (null: the page itself).
  frame: string | null;
}

export interface ElsewherePage {
  id: string;
  name: string;
  blocks: readonly ElsewhereBlock[];
}

// The project's other pages and their blocks. `loaded`: the index came
// (before that no link counts as lost).
export interface BlockIndex {
  loaded: boolean;
  pages: readonly ElsewherePage[];
  get(page: string, id: string): ElsewhereBlock | null;
}

export const NO_INDEX: BlockIndex = { loaded: false, pages: [], get: () => null };

const formId = (form: string): ShapeId =>
  form === "rect" || form === "ellipse" || form === "triangle" || isShapeKind(form) ? form : "rect";

// One indexed block as shown.
export function elsewhereBlock(
  block: PageBlock,
  page: { id: string; name: string },
): ElsewhereBlock {
  const id = formId(block.form);
  const form = shapeInfo(id).name;
  return {
    id: block.id,
    page: page.id,
    pageName: page.name,
    name: block.name || form,
    kind: participantKindOfShape(id),
    form,
    icons: block.icons ?? [],
    frame: block.frame,
  };
}

// The index of the project's pages but `here` (this page's blocks are read
// live from its own document).
export function blockIndex(
  pages: readonly ProjectPageBlocks[] | undefined,
  here: string | null,
): BlockIndex {
  if (!pages) return NO_INDEX;
  const others = pages
    .filter((page) => page.id !== here)
    .map((page) => ({
      id: page.id,
      name: page.name,
      blocks: page.blocks.map((block) => elsewhereBlock(block, page)),
    }));
  const byKey = new Map<string, ElsewhereBlock>();
  for (const page of others)
    for (const block of page.blocks) byKey.set(linkKey(page.id, block.id), block);
  return {
    loaded: true,
    pages: others,
    get: (page, id) => byKey.get(linkKey(page, id)) ?? null,
  };
}

// A block's key in a picker: its page (null: this one) and id.
export function linkKey(page: string | null, id: string): string {
  return page ? `${page}/${id}` : id;
}

// The block a participant stands for, as a key (null: none).
export function participantKey(participant: Participant, here: string | null): string | null {
  if (!participant.ref) return null;
  return linkKey(
    crossPage(participant, here) ? (participant.refPage ?? null) : null,
    participant.ref,
  );
}

// Whether it stands for a block of another page (one naming this page is a
// block of this page: a diagram copied onto its blocks' page).
export function crossPage(participant: Participant, here: string | null): boolean {
  return Boolean(participant.ref && participant.refPage && participant.refPage !== here);
}

// A cross-page participant's block (null: not in the index — the link is
// lost once the index came), or null when it is not one.
export interface CrossLink {
  block: ElsewhereBlock | null;
  lost: boolean;
}

export function crossLink(
  participant: Participant,
  index: BlockIndex,
  here: string | null,
): CrossLink | null {
  if (!crossPage(participant, here) || !participant.ref || !participant.refPage) return null;
  const block = index.get(participant.refPage, participant.ref);
  return { block, lost: !block && index.loaded };
}

// The participant as shown: a cross-page one with its block's name and
// icons (as a local one with its block's: editor `namedSequence`).
export function shownParticipant(participant: Participant, link: CrossLink | null): Participant {
  if (!link?.block) return participant;
  return { ...participant, name: link.block.name, icons: [...link.block.icons] };
}

// A participant standing for a block of another page: linked with its name,
// kind and icon kept as its own (what is shown without the index).
export function participantFor(
  block: ElsewhereBlock,
  existing: readonly Participant[],
  newId: () => string = () => crypto.randomUUID(),
): Participant {
  return linkElsewhere(
    { id: newId(), name: block.name, kind: block.kind, tone: nextTone(existing) },
    block,
  );
}

// A participant linked to a block of another page (the panel's «Блок»):
// that block's name, kind and icon become its own, its caption and colour
// stay.
export function linkElsewhere(participant: Participant, block: ElsewhereBlock): Participant {
  const { icons: _icons, ...own } = participant;
  return {
    ...own,
    name: block.name,
    kind: block.kind,
    ref: block.id,
    refPage: block.page,
    ...(block.icons.length > 0 && { icons: [...block.icons] }),
  };
}

// Participants for picked blocks of other pages, in the order picked, as
// many as the diagram still takes; ones already standing there are skipped.
export function participantsFor(
  blocks: readonly ElsewhereBlock[],
  existing: readonly Participant[],
  here: string | null,
  newId: () => string = () => crypto.randomUUID(),
): Participant[] {
  const taken = new Set(existing.flatMap((p) => participantKey(p, here) ?? []));
  const all = [...existing];
  const made: Participant[] = [];
  for (const block of blocks) {
    const key = linkKey(block.page, block.id);
    if (all.length >= MAX_PARTICIPANTS || taken.has(key)) continue;
    taken.add(key);
    const participant = participantFor(block, all, newId);
    made.push(participant);
    all.push(participant);
  }
  return made;
}

const fold = (text: string) => text.toLowerCase().replaceAll("ё", "е");

// Whether every word of `query` is in one of `fields` (case and ё ignored).
export function matchesQuery(fields: readonly (string | null)[], query: string): boolean {
  const words = fold(query).trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = fold(fields.filter(Boolean).join(" "));
  return words.every((word) => text.includes(word));
}

// What a picker lists: this page's blocks, then the other pages' grouped by
// page (pages without a match left out), all matching `query` (a block of
// another page also by its page's name); blocks `taken` (by `linkKey`) are
// left out.
export function pickerGroups<
  T extends { id: string; name: string; form: string; frame: string | null },
>(
  here: readonly T[],
  index: BlockIndex,
  query: string,
  taken: ReadonlySet<string> = new Set(),
): { here: T[]; pages: ElsewherePage[] } {
  return {
    here: here.filter(
      (block) =>
        !taken.has(linkKey(null, block.id)) &&
        matchesQuery([block.name, block.form, block.frame], query),
    ),
    pages: index.pages.flatMap((page) => {
      const blocks = page.blocks.filter(
        (block) =>
          !taken.has(linkKey(page.id, block.id)) &&
          matchesQuery([block.name, block.form, block.frame, page.name], query),
      );
      return blocks.length > 0 ? [{ ...page, blocks }] : [];
    }),
  };
}

// How many sheets show a block of this page (the panel's «2 фрейма»): its
// own, those of references to it and those of sequence diagrams with a
// participant standing for it; `sheetOf` gives a node's top-level frame
// (undefined: the page, counted as one place).
export function blockSheets(
  block: string,
  nodes: readonly {
    id: string;
    ref?: string;
    sequence?: { participants: readonly Participant[] };
  }[],
  sheetOf: (id: string) => string | undefined,
): number {
  const sheets = new Set<string | undefined>([sheetOf(block)]);
  for (const node of nodes) {
    if (
      node.ref === block ||
      node.sequence?.participants.some((p) => p.ref === block && !p.refPage)
    ) {
      sheets.add(sheetOf(node.id));
    }
  }
  return sheets.size;
}
