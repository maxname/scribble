// References between frames (pure, the design's sheets 17.12–17.13): a
// block in one frame may stand for a block of another — a participant of a
// sequence, a node of a mind map, a plain block «дублированный как ссылка» —
// and shows that block's name, form and icons, live. The index tells who
// refers to a block or a sheet, so deleting a used one asks first: delete
// only from the schema (the references become local copies) or everywhere.
import type { StyledNode } from "./doc";
import { ancestors, type FrameTree } from "./frames";
import { layerName } from "./layers";
import { parseSequence, removeParticipant, type SequenceSettings } from "./sequence";

// A reference from untrusted data (null: none).
export function parseRef(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= 100 ? value : null;
}

const REF_TYPES = new Set(["rect", "ellipse", "triangle", "shape"]);

export function canRefer(node: StyledNode): boolean {
  return REF_TYPES.has(node.type);
}

// What a reference takes from its block: the form, the words and the icons.
// A reference to a missing block, to itself or to another reference keeps its
// own (it was made local, or its block is gone).
export function resolveRefs(nodes: readonly StyledNode[]): StyledNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return nodes.map((node) => {
    if (node.type === "line" || !node.ref || !canRefer(node)) return node;
    const block = byId.get(node.ref);
    if (!block || block.id === node.id || block.type === "line" || !canRefer(block) || block.ref) {
      return node;
    }
    const { kind: _kind, icons: _icons, iconLooks: _looks, rich: _rich, ...own } = node;
    return {
      ...own,
      type: block.type,
      ...(block.kind && { kind: block.kind }),
      text: block.text,
      ...(block.rich && { rich: block.rich }),
      ...(block.icons && { icons: block.icons }),
      ...(block.iconLooks && { iconLooks: block.iconLooks }),
    } as StyledNode;
  });
}

// The fields a reference keeps when it is made local (its block deleted
// «только этот блок» or unlinked): what it showed, without the link.
export function localCopy(block: StyledNode): Record<string, unknown> {
  if (block.type === "line") return { ref: null };
  return {
    ref: null,
    type: block.type,
    kind: block.kind ?? null,
    text: block.text,
    rich: block.rich ?? null,
    icons: block.icons ?? null,
    iconLooks: block.iconLooks ?? null,
  };
}

export interface Referrer {
  id: string;
  // The block (or sheet) it refers to.
  target: string;
  kind: "ref" | "sheet" | "participant";
  // A sequence diagram's participant standing for the block.
  participant?: string;
  // The outermost frame holding it (the sheet), if any.
  frame: string | null;
  name: string;
}

const firstLine = (text: string) => text.trim().split("\n")[0]?.trim() ?? "";

// Who refers to `targets` from outside them: references to blocks, and links
// to sheets (frames of this page, `pageId`).
export function referrersOf(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  targets: ReadonlySet<string>,
  pageId: string | null,
): Referrer[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const sheet = (id: string) => {
    const top = ancestors(tree, id).at(-1);
    const frame = top ? byId.get(top) : undefined;
    return frame ? firstLine(frame.text) || "Фрейм" : null;
  };
  const result: Referrer[] = [];
  for (const node of nodes) {
    if (targets.has(node.id)) continue;
    if (node.type !== "line" && node.ref && targets.has(node.ref)) {
      result.push({
        id: node.id,
        target: node.ref,
        kind: "ref",
        frame: sheet(node.id),
        name: firstLine(node.text),
      });
    }
    if (node.type === "sequence") {
      for (const participant of node.sequence?.participants ?? []) {
        // One standing for another page's block refers to nothing here.
        const elsewhere = participant.refPage && pageId !== null && participant.refPage !== pageId;
        if (participant.ref && targets.has(participant.ref) && !elsewhere) {
          result.push({
            id: node.id,
            target: participant.ref,
            kind: "participant",
            participant: participant.id,
            frame: sheet(node.id),
            name: participant.name,
          });
        }
      }
    }
    const link = node.link;
    if (link && targets.has(link.frame) && (pageId === null || link.page === pageId)) {
      result.push({
        id: node.id,
        target: link.frame,
        kind: "sheet",
        frame: sheet(node.id),
        name: firstLine(node.text),
      });
    }
  }
  return result;
}

// What deleting blocks does to what refers to them (`referrers`, from
// `referrersOf` over `nodes` as shown): «local» («Удалить только этот блок»)
// — a reference keeps what it shows as its own, a participant its name and
// icon, both without the link; «everywhere» — references go (`deleted`), a
// participant goes with its messages, a link to a sheet is dropped. A
// diagram's participants change together: one write per node.
export function detachReferrers(
  nodes: readonly StyledNode[],
  referrers: readonly Referrer[],
  mode: "local" | "everywhere",
): { writes: Map<string, Record<string, unknown>>; deleted: string[] } {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const writes = new Map<string, Record<string, unknown>>();
  const sequences = new Map<string, SequenceSettings>();
  const deleted: string[] = [];
  for (const referrer of referrers) {
    const target = byId.get(referrer.target);
    if (referrer.kind === "participant") {
      const diagram = byId.get(referrer.id);
      const participantId = referrer.participant;
      if (diagram?.type !== "sequence" || !participantId) continue;
      const settings = sequences.get(diagram.id) ?? diagram.sequence ?? parseSequence(null);
      sequences.set(
        diagram.id,
        mode === "everywhere"
          ? removeParticipant(settings, participantId)
          : {
              ...settings,
              participants: settings.participants.map((participant) => {
                if (participant.id !== participantId) return participant;
                const { ref: _ref, ...unlinked } = participant;
                if (!target || target.type === "line") return unlinked;
                // Its icon is the block's (none: the kind's figure).
                const { icons: _icons, ...own } = unlinked;
                return {
                  ...own,
                  name: layerName(target),
                  ...(target.icons?.length && { icons: target.icons }),
                };
              }),
            },
      );
    } else if (referrer.kind === "ref") {
      if (mode === "everywhere") deleted.push(referrer.id);
      else if (target) writes.set(referrer.id, localCopy(target));
    } else if (mode === "everywhere") {
      writes.set(referrer.id, { link: null });
    }
  }
  for (const [id, sequence] of sequences) writes.set(id, { ...writes.get(id), sequence });
  return { writes, deleted };
}

// What a referrer is, without its sheet: «участник «Airflow»», «ссылка
// «Airflow»», «переход на лист».
export function referrerWhat(referrer: Referrer, line: boolean): string {
  return referrer.kind === "participant"
    ? `участник «${referrer.name}»`
    : referrer.kind === "ref"
      ? `ссылка «${referrer.name || "блок"}»`
      : line
        ? "переход на лист"
        : `ссылка на лист${referrer.name ? ` из «${referrer.name}»` : ""}`;
}

// «Оплата заказа · ссылка «Airflow»», «Лист 2 · переход на лист».
export function referrerLabel(referrer: Referrer, line: boolean): string {
  const what = referrerWhat(referrer, line);
  return referrer.frame ? `${referrer.frame} · ${what}` : what;
}

// How many messages of its diagram a participant referrer sends or gets
// (they go with it when it is deleted everywhere).
export function participantMessages(nodes: readonly StyledNode[], referrer: Referrer): number {
  if (referrer.kind !== "participant") return 0;
  const diagram = nodes.find((node) => node.id === referrer.id);
  const items = diagram?.type === "sequence" ? (diagram.sequence?.items ?? []) : [];
  return items.filter(
    (item) =>
      item.type === "message" &&
      (item.from === referrer.participant || item.to === referrer.participant),
  ).length;
}

// The two ways «Удалить …?» offers (3.5), worded for what refers to the
// block: participants (and how many messages they have), references, links
// to the sheet.
export function deleteChoices(referrers: readonly { kind: Referrer["kind"]; messages: number }[]): {
  local: string;
  everywhere: string;
} {
  const count = (kind: Referrer["kind"]) => referrers.filter((r) => r.kind === kind).length;
  const [participants, refs, sheets] = [count("participant"), count("ref"), count("sheet")];
  const messages = referrers.reduce((sum, r) => sum + r.messages, 0);
  const kept: string[] = [];
  if (participants) kept.push(participants === 1 ? "Участник" : "Участники");
  if (refs)
    kept.push(refs === 1 ? (kept.length ? "ссылка" : "Ссылка") : kept.length ? "ссылки" : "Ссылки");
  const one = participants + refs === 1;
  const gender = refs === 1 && !participants ? "ой" : "ым";
  const local = [
    kept.length > 0 &&
      (one
        ? `${kept[0]} останется, но станет локальн${gender} — без связи с блоком.`
        : `${kept.join(" и ")} останутся, но станут локальными — без связи с блоком.`),
    sheets > 0 && "Переходы останутся и покажут, что лист удалён.",
  ];
  const everywhere = [
    participants > 0 &&
      (participants === 1
        ? `Участник пропадёт из диаграммы вместе с его сообщениями (${messages}).`
        : `Участники пропадут из диаграмм вместе с их сообщениями (${messages}).`),
    refs > 0 &&
      (refs === 1
        ? "Ссылка пропадёт вместе с блоком."
        : `Ссылки пропадут вместе с блоком (${refs}).`),
    sheets > 0 && "Переходы на этот лист пропадут.",
  ];
  const sentence = (parts: (string | false)[]) => parts.filter(Boolean).join(" ");
  return { local: sentence(local), everywhere: sentence(everywhere) };
}
