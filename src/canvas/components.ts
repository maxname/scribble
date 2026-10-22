// Project components (pure; stage 12): a block saved as a component lives as
// the master — the first block of the document `component:<id>` — and every
// block made from it is an instance (`componentRef`). An instance shows the
// master's form, words, rich text and icons, live, from the project's
// component list (the server derives each master as it stores its document:
// shared/component-master.ts); its size, position, style, parent and lines
// stay its own. It keeps a copy of the master's fields in its own (written
// when it is made and refreshed by its user's own edits), so a deleted
// component, the export and older clients still show it sensibly.
import { COMPONENT_TYPES } from "@shared/component-master";
import type { RawNode } from "@shared/preview";
import { foldText } from "./catalog";
import { parseNodeFields, type StyledNode } from "./doc";
import type { ShapeNode } from "./geometry";
import type { ShapeId } from "./shapes";

// A component as the page draws its instances: the master parsed like a
// node of the page (null: its document holds no block yet).
export interface ProjectComponent {
  id: string;
  name: string;
  master: (StyledNode & ShapeNode) | null;
}

export type ComponentIndex = ReadonlyMap<string, ProjectComponent>;

// The fields an instance takes from its master (the rest are its own).
export const MASTER_FIELDS = ["type", "kind", "text", "rich", "icons", "iconLooks"] as const;
type MasterField = (typeof MASTER_FIELDS)[number];

export const isBlockType = (type: string): boolean => COMPONENT_TYPES.has(type);

// The project's components as listed by the API (untrusted masters parsed
// as the page's nodes are; anything but a block counts as none).
export function componentIndex(
  list: readonly { id: string; name: string; master?: RawNode | null }[],
): Map<string, ProjectComponent> {
  return new Map(
    list.map((component) => {
      const raw = component.master;
      const parsed =
        raw && typeof raw === "object"
          ? parseNodeFields(String(raw.id ?? component.id), (key) => raw[key])
          : null;
      const master =
        parsed && parsed.type !== "line" && isBlockType(parsed.type)
          ? (parsed as StyledNode & ShapeNode)
          : null;
      return [component.id, { id: component.id, name: component.name, master }];
    }),
  );
}

// What an instance shows when its master is `master`: the master's form,
// words and icons over its own fields. Kept per node and component, so an
// unchanged instance stays the same object between derivations (caches are
// keyed by node: scene.ts).
const resolved = new WeakMap<StyledNode, { component: ProjectComponent; node: StyledNode }>();

export function resolveInstance(node: StyledNode, component: ProjectComponent): StyledNode {
  const master = component.master;
  if (!master || node.type === "line") return node;
  const kept = resolved.get(node);
  if (kept?.component === component) return kept.node;
  const { kind: _kind, icons: _icons, iconLooks: _looks, rich: _rich, ...own } = node;
  const shown = {
    ...own,
    type: master.type,
    ...(master.kind && { kind: master.kind }),
    text: master.text,
    ...(master.rich && { rich: master.rich }),
    ...(master.icons && { icons: master.icons }),
    ...(master.iconLooks && { iconLooks: master.iconLooks }),
  } as StyledNode;
  resolved.set(node, { component, node: shown });
  return shown;
}

// The page's nodes with every instance of a listed component showing its
// master; instances of components not listed (deleted, or of another
// project) show their own copy. The same array when there is none.
export function resolveComponents(
  nodes: readonly StyledNode[],
  components: ComponentIndex,
): readonly StyledNode[] {
  if (components.size === 0 || !nodes.some((node) => instanceOf(node))) return nodes;
  return nodes.map((node) => {
    const id = instanceOf(node);
    const component = id ? components.get(id) : undefined;
    return component ? resolveInstance(node, component) : node;
  });
}

// The component a block is an instance of (null: none).
export function instanceOf(node: StyledNode): string | null {
  return node.type !== "line" && node.componentRef ? node.componentRef : null;
}

// What this tab wrote to masters and the server's list may not show yet: it
// derives a master when it stores the document, a few seconds after the
// write. A new component's whole master, or fields changed through an
// instance (null: gone), and when.
export interface PendingMaster {
  master?: RawNode;
  patch: Record<string, unknown>;
  at: number;
}

// Long enough for any debounced store; past it the list is taken as it is
// (someone may have changed the master since).
export const PENDING_MS = 60_000;

// The listed components with this tab's pending writes on top, and which of
// those the list shows now (or that are too old) — to forget.
export function withPending<T extends { id: string; master?: RawNode | null }>(
  list: readonly T[],
  pending: ReadonlyMap<string, PendingMaster>,
  now: number,
): { list: T[]; settled: string[] } {
  const settled: string[] = [];
  const shown = list.map((component) => {
    const write = pending.get(component.id);
    if (!write) return component;
    const listed = component.master ?? null;
    const shows =
      listed !== null &&
      Object.entries(write.patch).every(
        ([key, value]) => JSON.stringify(listed[key] ?? null) === JSON.stringify(value ?? null),
      );
    if (shows || now - write.at > PENDING_MS) {
      settled.push(component.id);
      return component;
    }
    const base = listed ?? write.master ?? null;
    if (!base) return component;
    const master: RawNode = { ...base };
    for (const [key, value] of Object.entries(write.patch)) {
      if (value === null || value === undefined) delete master[key];
      else master[key] = value;
    }
    return { ...component, master };
  });
  return { list: shown, settled };
}

// The master's fields as an instance keeps them in its own (null clears a
// field the master does not have).
export function masterFields(master: StyledNode): Record<MasterField, unknown> {
  const block = master as StyledNode & ShapeNode;
  return {
    type: block.type,
    kind: block.kind ?? null,
    text: block.text,
    rich: block.rich ?? null,
    icons: block.icons ?? null,
    iconLooks: block.iconLooks ?? null,
  };
}

// The master fields among a write's fields (the rest are the instance's own).
export function masterPatch(patch: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(patch).filter(([key]) => (MASTER_FIELDS as readonly string[]).includes(key)),
  );
}

// A component with these master fields changed (optimistic, until the list
// is read again). No master yet: as it is (its instances show their copies,
// which the same edit changed).
export function patchComponent(
  component: ProjectComponent,
  patch: Readonly<Record<string, unknown>>,
): ProjectComponent {
  const master = component.master;
  if (!master) return component;
  const fields = { ...master, ...masterPatch(patch) } as Record<string, unknown>;
  const next = parseNodeFields(master.id, (key) =>
    key in fields ? (fields[key] ?? undefined) : undefined,
  );
  return next && next.type !== "line"
    ? { ...component, master: { ...next, style: master.style } as StyledNode & ShapeNode }
    : component;
}

// A block saved as a component: what its master is in the component's
// document — the block as it is shown (an instance or a reference shows
// another's words), at the origin, without what ties it to its page (frame,
// groups, links, references, step number, bundle).
export function masterNode(block: StyledNode & ShapeNode): Record<string, unknown> {
  const {
    id: _id,
    parent: _parent,
    groups: _groups,
    ref: _ref,
    componentRef: _component,
    link: _link,
    step: _step,
    bundle: _bundle,
    style,
    ...fields
  } = block;
  return { ...fields, ...style, x: 0, y: 0 };
}

// Whether a block can be saved as a component (not an instance already).
export function canSaveAsComponent(node: StyledNode | undefined): boolean {
  return Boolean(node && node.type !== "line" && isBlockType(node.type) && !node.componentRef);
}

// A new component's name: the block's first line («Компонент» without words).
export function componentName(block: StyledNode): string {
  return block.text.trim().split("\n")[0]?.trim().slice(0, 120) || "Компонент";
}

// How many instances of a component a page holds.
export function instanceCount(nodes: readonly StyledNode[], componentId: string): number {
  return nodes.filter((node) => instanceOf(node) === componentId).length;
}

// The form a component's badge shows (its master's; a block without a
// master: a rectangle).
export function componentForm(component: ProjectComponent): ShapeId {
  const master = component.master;
  if (!master) return "rect";
  return master.type === "shape" ? (master.kind ?? "rect") : (master.type as ShapeId);
}

// The master's border colour, for a badge's tint (a neutral one without).
export function componentTint(component: ProjectComponent, neutral: string): string {
  const color = component.master?.style.strokeColor;
  return color && /^#[0-9a-f]{6}/i.test(color) ? color.slice(0, 7) : neutral;
}

// Components whose name has the typed words, best first: the whole name,
// then a name starting with them, then one holding them; each with where
// the words are in it.
export function matchComponents(
  query: string,
  components: Iterable<ProjectComponent>,
  limit: number,
): { component: ProjectComponent; marks: [number, number][] }[] {
  const q = foldText(query.trim());
  if (!q) return [];
  const found: { component: ProjectComponent; marks: [number, number][]; rank: number }[] = [];
  for (const component of components) {
    const name = foldText(component.name);
    const at = name.indexOf(q);
    if (at < 0) continue;
    const rank = name === q ? 0 : at === 0 ? 1 : 2;
    found.push({ component, marks: [[at, at + q.length]], rank });
  }
  return found
    .sort((a, b) => a.rank - b.rank || a.component.name.localeCompare(b.component.name, "ru"))
    .slice(0, limit)
    .map(({ component, marks }) => ({ component, marks }));
}
