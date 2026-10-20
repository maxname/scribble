// References between frames (pure, the design's sheets 17.12–17.13): a
// block in one frame may stand for a block of another — a participant of a
// sequence, a node of a mind map, a plain block «дублированный как ссылка» —
// and shows that block's name, form and icons, live. The index tells who
// refers to a block or a sheet, so deleting a used one asks first: delete
// only from the schema (the references become local copies) or everywhere.
import type { StyledNode } from "./doc";
import { ancestors, type FrameTree } from "./frames";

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
export function resolveRefs(
  nodes: readonly StyledNode[],
  external: readonly StyledNode[] = [],
  components: ReadonlyMap<string, StyledNode> = new Map(),
): StyledNode[] {
  const byId = new Map([...external, ...nodes].map((node) => [node.id, node]));
  return nodes.map((node) => {
    if (node.type === "line" || (!node.ref && !node.componentRef) || !canRefer(node)) return node;
    let block = node.componentRef ? components.get(node.componentRef) : byId.get(node.ref ?? "");
    // A participant or a block may refer to an instance on an unopened page.
    // That instance's stored text can be stale: resolve its live master first.
    if (block?.type !== "line" && block?.componentRef && !node.componentRef) {
      block = resolveRefs([block], [], components)[0];
    }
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
// «только со схемы» or unlinked): what it showed, without the link.
export function localCopy(block: StyledNode): Record<string, unknown> {
  if (block.type === "line") return { ref: null };
  return {
    ref: null,
    refPage: null,
    componentRef: null,
    lostRef: null,
    type: block.type,
    kind: block.kind ?? null,
    text: block.text,
    rich: block.rich ?? null,
    icons: block.icons ?? null,
    iconLooks: block.iconLooks ?? null,
  };
}

export interface Referrer {
  page?: string;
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
        if (participant.ref && targets.has(participant.ref)) {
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

// «Оплата заказа · ссылка «Airflow»», «Лист 2 · переход на лист».
export function referrerLabel(referrer: Referrer, line: boolean): string {
  const what =
    referrer.kind === "participant"
      ? `участник «${referrer.name}»`
      : referrer.kind === "ref"
        ? `ссылка «${referrer.name || "блок"}»`
        : line
          ? "переход на лист"
          : `ссылка на лист${referrer.name ? ` из «${referrer.name}»` : ""}`;
  return referrer.frame ? `${referrer.frame} · ${what}` : what;
}
