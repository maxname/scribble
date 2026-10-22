// Z-order operations on the node list (bottom first), pure.
import { type Box, type CanvasNode, nodeBounds } from "./geometry";

export type ArrangeOp = "front" | "forward" | "backward" | "back";

function overlaps(a: Box, b: Box): boolean {
  return (
    a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
  );
}

// Returns the new z-order of ids. Front/back move the selection to the top or
// bottom keeping its internal order. Forward/backward move each selected node
// past the nearest unselected node it overlaps (a step past a node that does
// not overlap it would change nothing visible); a node with nothing to pass
// stays put.
export function arrange(
  nodes: readonly CanvasNode[],
  selected: ReadonlySet<string>,
  op: ArrangeOp,
): string[] {
  const ids = nodes.map((node) => node.id);
  const isSelected = (id: string) => selected.has(id);
  if (op === "front") {
    return [...ids.filter((id) => !isSelected(id)), ...ids.filter(isSelected)];
  }
  if (op === "back") {
    return [...ids.filter(isSelected), ...ids.filter((id) => !isSelected(id))];
  }
  const bounds = new Map(nodes.map((node) => [node.id, nodeBounds(node)]));
  const order = [...ids];
  const forward = op === "forward";
  // Topmost first when moving up (so a block does not leapfrog itself), bottom first when moving down.
  const queue = ids.filter(isSelected);
  if (forward) {
    queue.reverse();
  }
  for (const id of queue) {
    const from = order.indexOf(id);
    const own = bounds.get(id) as Box;
    let to = -1;
    if (forward) {
      for (let j = from + 1; j < order.length; j++) {
        const other = order[j] as string;
        if (!isSelected(other) && overlaps(own, bounds.get(other) as Box)) {
          to = j;
          break;
        }
      }
    } else {
      for (let j = from - 1; j >= 0; j--) {
        const other = order[j] as string;
        if (!isSelected(other) && overlaps(own, bounds.get(other) as Box)) {
          to = j;
          break;
        }
      }
    }
    if (to !== -1) {
      order.splice(from, 1);
      // Removing an earlier element shifts `to` down by one: inserting at `to`
      // lands just above the passed node (forward) or just below it (backward).
      order.splice(to, 0, id);
    }
  }
  return order;
}

// «Порядок» for a part of a diagram (a sequence's row or participant, a
// map's node among its siblings, a table's column — the design's 2.5–2.9):
// `step` moves it one place (-1 up, 1 down; null or an equal value: it
// cannot); «forward»/«backward» take one step, «front»/«back» as many as it
// goes. Null when nothing changes.
export function arrangeSteps<T>(
  value: T,
  op: ArrangeOp,
  step: (current: T, by: -1 | 1) => T | null,
): T | null {
  const by = op === "front" || op === "forward" ? -1 : 1;
  const times = op === "forward" || op === "backward" ? 1 : 10_000;
  let current = value;
  let seen = JSON.stringify(value);
  let changed = false;
  for (let i = 0; i < times; i++) {
    const next = step(current, by);
    const text = next === null ? seen : JSON.stringify(next);
    if (next === null || text === seen) break;
    current = next;
    seen = text;
    changed = true;
  }
  return changed ? current : null;
}
