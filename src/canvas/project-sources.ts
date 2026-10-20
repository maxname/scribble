import type * as Y from "yjs";
import { linesBoundTo } from "./connectors";
import { deleteNode, readNodes, type StyledNode, updateNode, writeNodeFields } from "./doc";
import { ancestors, frameTree } from "./frames";
import { canRefer, localCopy, type Referrer, referrersOf, resolveRefs } from "./refs";
import { parseSequence, removeParticipant } from "./sequence";

export interface SourceDocument {
  id: string;
  name: string;
  doc: Y.Doc;
}

export interface ProjectSources {
  pages: readonly SourceDocument[];
  components: readonly SourceDocument[];
}

export const EMPTY_SOURCES: ProjectSources = { pages: [], components: [] };

export function sourceBlocks(sources: ProjectSources) {
  const pages = sources.pages.map((page) => ({ ...page, nodes: readNodes(page.doc) }));
  const all = pages.flatMap((page) => page.nodes);
  const masters = componentBlocks(sources);
  return pages.flatMap((page) => {
    const nodes = resolveRefs(page.nodes, all, masters);
    const tree = frameTree(nodes);
    const byId = new Map(nodes.map((node) => [node.id, node]));
    return nodes.filter(canRefer).map((node) => {
      const frame = ancestors(tree, node.id).findLast((id) => byId.get(id)?.type === "frame");
      return { node, page: page.id, frame: frame ? (byId.get(frame)?.text ?? "Фрейм") : page.name };
    });
  });
}

export function componentBlocks(sources: ProjectSources): Map<string, StyledNode> {
  const result = new Map<string, StyledNode>();
  for (const component of sources.components) {
    const node = readNodes(component.doc).find(canRefer);
    if (node) result.set(component.id, { ...node, text: component.name || node.text });
  }
  return result;
}

export function projectReferrers(
  sources: ProjectSources,
  pageId: string,
  targets: ReadonlySet<string>,
): Referrer[] {
  return sources.pages
    .filter((page) => page.id !== pageId)
    .flatMap((page) => {
      const nodes = readNodes(page.doc);
      return referrersOf(nodes, frameTree(nodes), targets, pageId).map((referrer) => ({
        ...referrer,
        page: page.id,
        frame: [page.name, referrer.frame].filter(Boolean).join(" · "),
      }));
    });
}

// Read snapshots before removing a source. Every reference is handled in the
// document that owns it; the editor groups those transactions in one undo step.
export function detachProjectReferences(
  doc: Y.Doc,
  referrers: readonly Referrer[],
  targets: ReadonlyMap<string, StyledNode>,
  mode: "local" | "everywhere",
): void {
  const deleted = new Set<string>();
  for (const referrer of referrers) {
    const target = targets.get(referrer.target);
    if (referrer.kind === "participant" && referrer.participant) {
      const raw = doc.getMap<Y.Map<unknown>>("nodes").get(referrer.id)?.get("sequence");
      const settings = parseSequence(raw);
      const next =
        mode === "everywhere"
          ? removeParticipant(settings, referrer.participant)
          : {
              ...settings,
              participants: settings.participants.map((participant) => {
                if (participant.id !== referrer.participant) return participant;
                const { ref: _ref, refPage: _page, ...own } = participant;
                return {
                  ...own,
                  name: target?.text.trim().split("\n")[0] || own.name,
                  ...(target?.type !== "line" && target?.icons && { icons: target.icons }),
                  lostRef: referrer.target,
                };
              }),
            };
      updateNode(doc, referrer.id, { sequence: next });
    } else if (referrer.kind === "ref") {
      if (mode === "everywhere") deleted.add(referrer.id);
      else if (target)
        writeNodeFields(doc, referrer.id, { ...localCopy(target), lostRef: referrer.target });
    } else if (mode === "everywhere") writeNodeFields(doc, referrer.id, { link: null });
  }
  for (const line of linesBoundTo(readNodes(doc), deleted)) deleted.add(line.id);
  for (const id of deleted) deleteNode(doc, id);
}

// Refresh a participant's cached display in the same document that stores it.
// An unloaded page is not evidence of deletion. The cache is also the offline
// and export fallback, so losing a source never replaces the name with an id.
export function referenceSnapshots(
  nodes: readonly StyledNode[],
  sources: readonly { node: StyledNode; page: string }[],
  loadedPages: ReadonlySet<string>,
  currentPage: string,
  components: ReadonlyMap<string, StyledNode> = new Map(),
): { id: string; sequence: import("./sequence").SequenceSettings }[] {
  const byId = new Map(sources.map((source) => [source.node.id, source]));
  for (const node of resolveRefs(
    nodes,
    sources.map((source) => source.node),
    components,
  ))
    byId.set(node.id, { node, page: currentPage });
  return nodes.flatMap((node) => {
    if (node.type !== "sequence" || !node.sequence) return [];
    const sequence = {
      ...node.sequence,
      participants: node.sequence.participants.map((participant) => {
        if (!participant.ref) return participant;
        const source = byId.get(participant.ref);
        if (source && canRefer(source.node) && source.node.type !== "line") {
          const { lostRef: _lost, ...own } = participant;
          return {
            ...own,
            refPage: source.page,
            name: source.node.text.trim().split("\n")[0] || participant.name,
            icons: source.node.icons ?? [],
          };
        }
        if (!loadedPages.has(participant.refPage ?? currentPage)) return participant;
        const { ref, refPage: _page, ...own } = participant;
        return { ...own, lostRef: ref };
      }),
    };
    return JSON.stringify(sequence) === JSON.stringify(node.sequence)
      ? []
      : [{ id: node.id, sequence }];
  });
}

// Persist the rendered fallback for component and block references as well.
// Export/offline readers can then show the last known master after deletion.
export function blockReferenceSnapshots(
  nodes: readonly StyledNode[],
  external: readonly StyledNode[],
  components: ReadonlyMap<string, StyledNode>,
): { id: string; fields: Record<string, unknown> }[] {
  const display = (node: StyledNode): Record<string, unknown> =>
    node.type === "line"
      ? {}
      : {
          type: node.type,
          kind: node.kind ?? null,
          text: node.text,
          rich: node.rich ?? null,
          icons: node.icons ?? null,
          iconLooks: node.iconLooks ?? null,
        };
  return resolveRefs(nodes, external, components).flatMap((resolved, index) => {
    const original = nodes[index];
    if (!original || original === resolved) return [];
    const fields = display(resolved);
    return JSON.stringify(fields) === JSON.stringify(display(original))
      ? []
      : [{ id: original.id, fields }];
  });
}
