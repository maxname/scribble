// Groups (pure): nodes that are selected, moved and styled as one, like
// Figma groups. A group is not a node of its own: each member stores the
// chain of groups it is in (`groups`, outermost first), so moving, copying,
// undoing and exporting members needs nothing extra, and a group disappears
// with its last member. Groups nest; members of a group share a frame.
//
// The editor works inside a `context`: the chain of groups entered by
// double-clicking (empty = the page). In a context, a click on a node picks
// its *unit* — the outermost group below the context, or the node itself.
import type { StyledNode } from "./doc";
import type { GroupRef } from "./geometry";

export const MAX_GROUP_DEPTH = 8;
export const MAX_GROUP_NAME = 120;

export function chainOf(node: StyledNode): readonly GroupRef[] {
  return node.groups ?? [];
}

// Whether `chain` starts with the groups of `context`.
export function inContext(chain: readonly GroupRef[], context: readonly string[]): boolean {
  return context.every((id, i) => chain[i]?.id === id);
}

// The group a node is picked through in `context` (null: the node itself,
// or the node is outside the context).
export function unitGroup(node: StyledNode, context: readonly string[]): string | null {
  const chain = chainOf(node);
  return inContext(chain, context) ? (chain[context.length]?.id ?? null) : null;
}

// Every node in group `id` (at any depth), in z-order.
export function groupMembers(nodes: readonly StyledNode[], id: string): StyledNode[] {
  return nodes.filter((node) => chainOf(node).some((ref) => ref.id === id));
}

// The ids a click on `node` selects in `context`: its group's members, or
// the node alone.
export function unitIds(
  nodes: readonly StyledNode[],
  node: StyledNode,
  context: readonly string[],
): string[] {
  const group = unitGroup(node, context);
  return group ? groupMembers(nodes, group).map((member) => member.id) : [node.id];
}

// The selected units in `context`: a group id per selected group, a node id
// per node outside groups (in z-order of their first member).
export function selectedUnits(
  nodes: readonly StyledNode[],
  ids: readonly string[],
  context: readonly string[],
): { id: string; group: boolean }[] {
  const chosen = new Set(ids);
  const units: { id: string; group: boolean }[] = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    if (!chosen.has(node.id)) continue;
    const group = unitGroup(node, context);
    const key = group ?? node.id;
    if (!seen.has(key)) {
      seen.add(key);
      units.push({ id: key, group: group !== null });
    }
  }
  return units;
}

// The group the selection is exactly (all of its members, nothing else),
// or null.
export function selectedGroup(
  nodes: readonly StyledNode[],
  ids: readonly string[],
  context: readonly string[],
): string | null {
  const units = selectedUnits(nodes, ids, context);
  const only = units.length === 1 ? units[0] : undefined;
  if (!only?.group) return null;
  const members = groupMembers(nodes, only.id);
  return members.length === ids.length ? only.id : null;
}

// The name of group `id` (from its topmost member: members agree unless two
// people renamed it at once).
export function groupName(nodes: readonly StyledNode[], id: string): string {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const ref = chainOf(nodes[i] as StyledNode).find((entry) => entry.id === id);
    if (ref) return ref.name;
  }
  return "Группа";
}

// The context group `id` sits in (the groups around it, outermost first).
export function groupPath(nodes: readonly StyledNode[], id: string): string[] {
  const member = nodes.find((node) => chainOf(node).some((ref) => ref.id === id));
  if (!member) return [];
  const chain = chainOf(member);
  return chain
    .slice(
      0,
      chain.findIndex((ref) => ref.id === id),
    )
    .map((ref) => ref.id);
}

// A name not yet used on the page: "Группа 1", "Группа 2"…
export function nextGroupName(nodes: readonly StyledNode[]): string {
  const names = new Set(nodes.flatMap((node) => chainOf(node).map((ref) => ref.name)));
  let n = 1;
  while (names.has(`Группа ${n}`)) n++;
  return `Группа ${n}`;
}

// Members' chains after grouping the selected `ids` (in `context`) into a new
// group: the new group goes right below the context.
export function chainsAfterGrouping(
  nodes: readonly StyledNode[],
  ids: readonly string[],
  context: readonly string[],
  group: GroupRef,
): Map<string, GroupRef[]> {
  const chosen = new Set(ids);
  const result = new Map<string, GroupRef[]>();
  for (const node of nodes) {
    if (!chosen.has(node.id)) continue;
    const chain = chainOf(node);
    if (!inContext(chain, context) || chain.length >= MAX_GROUP_DEPTH) continue;
    result.set(node.id, [...chain.slice(0, context.length), group, ...chain.slice(context.length)]);
  }
  return result;
}

// Members' chains after taking group `id` apart (its members move up a level).
export function chainsAfterUngrouping(
  nodes: readonly StyledNode[],
  id: string,
): Map<string, GroupRef[]> {
  const result = new Map<string, GroupRef[]>();
  for (const node of groupMembers(nodes, id)) {
    result.set(
      node.id,
      chainOf(node).filter((ref) => ref.id !== id),
    );
  }
  return result;
}

// Members' chains with group `id` renamed.
export function chainsAfterRenaming(
  nodes: readonly StyledNode[],
  id: string,
  name: string,
): Map<string, GroupRef[]> {
  const result = new Map<string, GroupRef[]>();
  for (const node of groupMembers(nodes, id)) {
    result.set(
      node.id,
      chainOf(node).map((ref) => (ref.id === id ? { ...ref, name } : ref)),
    );
  }
  return result;
}

// Chains of moved nodes without the groups they leave behind: a group some
// of whose members stay put (e.g. one member dropped into a frame).
export function chainsLeavingGroups(
  nodes: readonly StyledNode[],
  moved: ReadonlySet<string>,
): Map<string, GroupRef[]> {
  const result = new Map<string, GroupRef[]>();
  const whole = new Map<string, boolean>();
  const isWhole = (id: string) => {
    let value = whole.get(id);
    if (value === undefined) {
      value = groupMembers(nodes, id).every((member) => moved.has(member.id));
      whole.set(id, value);
    }
    return value;
  };
  for (const node of nodes) {
    if (!moved.has(node.id)) continue;
    const chain = chainOf(node);
    const kept = chain.filter((ref) => isWhole(ref.id));
    if (kept.length !== chain.length) result.set(node.id, kept);
  }
  return result;
}

// The z-order with the selected nodes brought together (at the place of the
// topmost one, keeping how they stack), so a group draws as one layer.
export function gatheredOrder(order: readonly string[], ids: ReadonlySet<string>): string[] {
  const last = order.findLastIndex((id) => ids.has(id));
  if (last === -1) return [...order];
  const before = order.slice(0, last + 1).filter((id) => !ids.has(id));
  const moved = order.filter((id) => ids.has(id));
  return [...before, ...moved, ...order.slice(last + 1)];
}

// Copies of nodes in groups: a group copied whole becomes a new group (same
// name), a group copied in part keeps its id when `existing` says it is on
// the page (the copies join it) and is dropped otherwise.
export function remapCopiedGroups(
  chains: readonly (readonly GroupRef[])[],
  copiedWhole: (id: string) => boolean,
  existing: (id: string) => boolean,
  newId: () => string,
): GroupRef[][] {
  const ids = new Map<string, string | null>();
  const target = (id: string) => {
    if (!ids.has(id)) {
      ids.set(id, copiedWhole(id) ? newId() : existing(id) ? id : null);
    }
    return ids.get(id) ?? null;
  };
  return chains.map((chain) =>
    chain.flatMap((ref) => {
      const id = target(ref.id);
      return id ? [{ id, name: ref.name }] : [];
    }),
  );
}
