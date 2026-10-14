import type { RawNode } from "../../shared/preview.ts";

// The open page as text for the agent: frames with their content (indented),
// then the connections between blocks, the groups and what is selected. Ids
// are kept so the agent can name elements back (@[id]).

// More than this many elements are summarized by a count.
export const MAX_DESCRIBED_NODES = 1500;
const MAX_LABEL = 160;

const TYPE_NAMES: Record<string, string> = {
  frame: "фрейм",
  rect: "прямоугольник",
  ellipse: "эллипс",
  triangle: "треугольник",
  shape: "фигура",
  sticker: "стикер (заметка поверх схемы, не печатается)",
};

const str = (value: unknown) => (typeof value === "string" ? value : "");
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

function label(node: RawNode, max = MAX_LABEL): string {
  const text = str(node.text).replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text.length > max ? `«${text.slice(0, max)}…»` : `«${text}»`;
}

// Line ends repeat their block's name only briefly (the block's own line has it).
const END_LABEL = 32;

function colour(value: unknown): string {
  const text = str(value);
  return text === "ink" ? "чёрный" : text === "paper" ? "белый" : text;
}

function shapeLine(node: RawNode, alias: (id: string) => string): string {
  const kind = node.type === "shape" && str(node.kind) ? ` ${str(node.kind)}` : "";
  const parts = [
    `${alias(String(node.id))} · ${TYPE_NAMES[str(node.type)] ?? str(node.type)}${kind}`,
    label(node),
    `(${Math.round(num(node.x))}, ${Math.round(num(node.y))}, ${Math.round(num(node.width))}×${Math.round(num(node.height))})`,
  ];
  const fillStyle = str(node.fillStyle);
  if (fillStyle && fillStyle !== "none") parts.push(`заливка ${colour(node.fillColor)}`);
  if (node.strokeStyle === "none") parts.push("без границы");
  else if (node.strokeColor && node.strokeColor !== "ink")
    parts.push(`граница ${colour(node.strokeColor)}`);
  if (Array.isArray(node.icons) && node.icons.length > 0) parts.push(`иконок ${node.icons.length}`);
  return parts.filter(Boolean).join(" ");
}

interface Binding {
  nodeId: string;
}
const bound = (value: unknown) =>
  typeof value === "object" && value !== null && typeof (value as Binding).nodeId === "string"
    ? (value as Binding).nodeId
    : null;

// Ids are shortened to their first 8 characters (uuids: 36), which saves a
// good part of the text; the client resolves a reference by that prefix. Ids
// whose prefix is shared keep their full form.
const SHORT_ID = 8;
export function shortIds(ids: readonly string[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const id of ids) {
    const prefix = id.slice(0, SHORT_ID);
    count.set(prefix, (count.get(prefix) ?? 0) + 1);
  }
  return new Map(
    ids.map((id) => {
      const prefix = id.slice(0, SHORT_ID);
      return [id, count.get(prefix) === 1 ? prefix : id];
    }),
  );
}

export function describePage(
  pageName: string,
  nodes: readonly RawNode[],
  selection: readonly string[] = [],
): string {
  const byId = new Map(nodes.map((node) => [String(node.id), node]));
  const short = shortIds([...byId.keys()]);
  const alias = (id: string) => short.get(id) ?? id;
  const shapes = nodes.filter((node) => node.type !== "line");
  const lines = nodes.filter((node) => node.type === "line");
  const children = new Map<string, RawNode[]>();
  const roots: RawNode[] = [];
  for (const node of shapes) {
    const parent = str(node.parent);
    // A parent that is missing, not a frame, or a cycle leaves the node on the page.
    const ok = parent && byId.get(parent)?.type === "frame" && !inCycle(byId, String(node.id));
    if (ok) {
      const list = children.get(parent) ?? [];
      list.push(node);
      children.set(parent, list);
    } else {
      roots.push(node);
    }
  }

  const out: string[] = [`Страница «${pageName}». Координаты в px: x, y, ширина×высота.`];
  if (nodes.length === 0) {
    out.push("Страница пустая.");
    return out.join("\n");
  }
  let budget = MAX_DESCRIBED_NODES;
  let skipped = 0;
  const walk = (list: readonly RawNode[], depth: number) => {
    for (const node of list) {
      if (budget <= 0) {
        skipped++;
      } else {
        budget--;
        out.push(`${"  ".repeat(depth)}- ${shapeLine(node, alias)}`);
      }
      walk(children.get(String(node.id)) ?? [], depth + 1);
    }
  };
  out.push("", "Элементы (порядок — снизу вверх):");
  walk(roots, 0);

  if (lines.length > 0) {
    out.push("", "Линии:");
    const end = (id: string | null, x: unknown, y: unknown) => {
      const node = id ? byId.get(id) : undefined;
      return node
        ? `${alias(String(id))}${label(node) ? ` ${label(node, END_LABEL)}` : ""}`
        : `точка (${Math.round(num(x))}, ${Math.round(num(y))})`;
    };
    for (const line of lines) {
      if (budget <= 0) {
        skipped++;
        continue;
      }
      budget--;
      const arrows = [line.startArrow, line.endArrow].some((a) => a && a !== "none")
        ? ` стрелки ${str(line.startArrow) || "none"}/${str(line.endArrow) || "none"}`
        : "";
      const style =
        line.strokeStyle && line.strokeStyle !== "solid" ? ` ${str(line.strokeStyle)}` : "";
      out.push(
        `- ${alias(String(line.id))}: ${end(bound(line.startBinding), line.x1, line.y1)} → ${end(bound(line.endBinding), line.x2, line.y2)}${label(line) ? ` подпись ${label(line)}` : " без подписи"}${arrows}${style}`,
      );
    }
  }

  const groups = new Map<string, { name: string; ids: string[] }>();
  for (const node of nodes) {
    if (!Array.isArray(node.groups)) continue;
    for (const group of node.groups as { id?: unknown; name?: unknown }[]) {
      const id = str(group?.id);
      if (!id) continue;
      const entry = groups.get(id) ?? { name: str(group.name), ids: [] };
      entry.ids.push(alias(String(node.id)));
      groups.set(id, entry);
    }
  }
  if (groups.size > 0) {
    out.push("", "Группы:");
    for (const { name, ids } of groups.values()) {
      out.push(`- «${name || "Группа"}»: ${ids.join(", ")}`);
    }
  }

  if (skipped > 0) out.push("", `…и ещё ${skipped} элементов не показаны.`);
  const picked = selection.filter((id) => byId.has(id));
  out.push(
    "",
    picked.length > 0 ? `Выделено: ${picked.map(alias).join(", ")}.` : "Ничего не выделено.",
  );
  return out.join("\n");
}

function inCycle(byId: Map<string, RawNode>, id: string): boolean {
  const seen = new Set<string>([id]);
  let current = str(byId.get(id)?.parent);
  while (current) {
    if (seen.has(current)) return true;
    seen.add(current);
    current = str(byId.get(current)?.parent);
  }
  return false;
}
