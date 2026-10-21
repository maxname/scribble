// A diagram to canvas nodes (pure): laid out when the source has no
// positions (dagre, layered, in the chosen direction), sized to fit labels,
// on the 16px grid, coloured from the source or from the schemes' palette,
// lines attached to their blocks, subgraphs/packages as containers (four
// levels deep at most: deeper ones stand in the fourth level's container),
// draw.io containers as groups, all inside one new frame when asked.
import dagre from "@dagrejs/dagre";
import { MAX_CONTAINER_DEPTH } from "@shared/containers";
import { parseContainer } from "../canvas/container";
import type { NewNode } from "../canvas/doc";
import type { GroupRef } from "../canvas/geometry";
import { GRID } from "../canvas/geometry";
import { labelBelow, type ShapeId, shapeInfo } from "../canvas/shapes";
import { BUILT_IN_PRESETS, type NodeStyle } from "../canvas/style";
import type { Diagram, DiagramNode, Direction } from "./model";

export interface ConvertOptions {
  // Layout direction for laid-out diagrams (draw.io keeps its positions).
  direction: Direction;
  // Colours: the source's, or the nearest preset of the palette.
  colors: "source" | "palette";
  // The user's style for new nodes (the base of every block and line).
  style: NodeStyle;
  // A frame round everything, with this name; null: no frame.
  frame: string | null;
  // Library images already uploaded for the source's pictures (data URL → asset id).
  icons?: ReadonlyMap<string, string>;
  newId?: () => string;
}

export interface Converted {
  nodes: { id: string; node: NewNode }[];
  // The frame round everything (when asked).
  frameId: string | null;
  width: number;
  height: number;
}

const snap = (v: number) => Math.round(v / GRID) * GRID;
const ceil = (v: number) => Math.max(GRID, Math.ceil(v / GRID) * GRID);

// Room a label needs (14px text, rough average glyph width).
function labelSize(label: string): { width: number; height: number } {
  const lines = label.split("\n");
  const longest = Math.max(0, ...lines.map((line) => line.length));
  return { width: longest * 7.6 + 32, height: lines.length * 18 + 24 };
}

function nodeSize(node: DiagramNode): { width: number; height: number } {
  const [w, h] = shapeInfo(node.shape).size;
  if (
    node.shape !== "rect" &&
    node.shape !== "ellipse" &&
    node.shape !== "triangle" &&
    labelBelow(node.shape)
  ) {
    return { width: w, height: h };
  }
  const text = labelSize(node.label);
  return {
    width: ceil(Math.max(w, Math.min(text.width, 320))),
    height: ceil(Math.max(h, text.height)),
  };
}

const FRAME_PAD = 32;
const FRAME_TOP = 48;

// Positions for a diagram without them (in place).
export function layoutDiagram(diagram: Diagram, direction: Direction): void {
  const g = new dagre.graphlib.Graph({ compound: true, multigraph: true });
  g.setGraph({ rankdir: direction, nodesep: 48, ranksep: 72, marginx: 0, marginy: 0 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const box of diagram.boxes) {
    g.setNode(box.id, {
      paddingTop: FRAME_TOP,
      paddingLeft: 24,
      paddingRight: 24,
      paddingBottom: 24,
    });
  }
  for (const box of diagram.boxes) if (box.parent) g.setParent(box.id, box.parent);
  for (const node of diagram.nodes) {
    const size = nodeSize(node);
    // A label under the block takes room below it.
    const below = node.shape !== "rect" && labelBelow(node.shape as never) ? 32 : 0;
    g.setNode(node.id, { width: size.width, height: size.height + below });
    if (node.box) g.setParent(node.id, node.box);
  }
  diagram.edges.forEach((edge, i) => {
    g.setEdge(
      edge.from,
      edge.to,
      { minlen: 1, ...(edge.label && { width: edge.label.length * 7, height: 18 }) },
      `e${i}`,
    );
  });
  dagre.layout(g);
  for (const node of diagram.nodes) {
    const laid = g.node(node.id) as { x: number; y: number; width: number; height: number };
    const size = nodeSize(node);
    node.width = size.width;
    node.height = size.height;
    node.x = laid.x - laid.width / 2;
    node.y = laid.y - laid.height / 2;
  }
  for (const box of diagram.boxes) {
    const laid = g.node(box.id) as
      | { x: number; y: number; width: number; height: number }
      | undefined;
    if (!laid) continue;
    box.x = laid.x - laid.width / 2;
    box.y = laid.y - laid.height / 2 - FRAME_TOP / 2;
    box.width = laid.width;
    box.height = laid.height + FRAME_TOP / 2;
  }
}

function rgb(hexColor: string): [number, number, number] {
  const n = Number.parseInt(hexColor.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// The palette's solid preset closest to a colour.
function nearestPreset(color: string): Partial<NodeStyle> {
  const target = rgb(color);
  let best = BUILT_IN_PRESETS[0]?.style ?? {};
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const preset of BUILT_IN_PRESETS) {
    if (preset.style.fillStyle !== "solid" || !preset.style.fillColor?.startsWith("#")) continue;
    const c = rgb(preset.style.fillColor);
    const d = (c[0] - target[0]) ** 2 + (c[1] - target[1]) ** 2 + (c[2] - target[2]) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = preset.style;
    }
  }
  return best;
}

export function diagramToNodes(source: Diagram, options: ConvertOptions): Converted {
  const diagram: Diagram = structuredClone(source);
  const newId = options.newId ?? (() => crypto.randomUUID());
  if (diagram.nodes.some((n) => n.x === undefined)) layoutDiagram(diagram, options.direction);
  // Everything from the top-left corner (inside the frame, past its padding).
  const all = [
    ...diagram.nodes.map((n) => ({
      x: n.x ?? 0,
      y: n.y ?? 0,
      r: (n.x ?? 0) + (n.width ?? 0),
      b: (n.y ?? 0) + (n.height ?? 0),
    })),
    ...diagram.boxes
      .filter((b) => b.x !== undefined)
      .map((b) => ({
        x: b.x ?? 0,
        y: b.y ?? 0,
        r: (b.x ?? 0) + (b.width ?? 0),
        b: (b.y ?? 0) + (b.height ?? 0),
      })),
  ];
  const left = all.length > 0 ? Math.min(...all.map((a) => a.x)) : 0;
  const top = all.length > 0 ? Math.min(...all.map((a) => a.y)) : 0;
  const pad = options.frame !== null ? FRAME_PAD : 0;
  const dx = (v: number) => snap(v - left + pad);
  const dy = (v: number) => snap(v - top + pad);

  const out: { id: string; node: NewNode }[] = [];
  const frameId = options.frame !== null ? newId() : null;
  const ids = new Map<string, string>();
  for (const node of diagram.nodes) ids.set(node.id, newId());
  const boxIds = new Map<string, string>();
  for (const box of diagram.boxes) boxIds.set(box.id, newId());

  const base = options.style;
  const colours = (fill?: string, stroke?: string, text?: string): Partial<NodeStyle> => {
    if (!fill && !stroke && !text) return {};
    if (options.colors === "palette") return fill ? nearestPreset(fill) : {};
    return {
      ...(fill && { fillColor: fill, fillStyle: "solid" as const }),
      ...(stroke && { strokeColor: stroke }),
      ...(text && { textColor: text }),
    };
  };
  // A box's chain of groups (outermost first) and the frame a node is in.
  const groupChain = (boxId: string | undefined): GroupRef[] => {
    const chain: GroupRef[] = [];
    for (let id = boxId; id; ) {
      const box = diagram.boxes.find((b) => b.id === id);
      if (!box) break;
      if (!box.frame)
        chain.unshift({ id: boxIds.get(box.id) as string, name: box.label || "Группа" });
      id = box.parent;
    }
    return chain;
  };
  const frameOf = (boxId: string | undefined): string | null => {
    for (let id = boxId; id; ) {
      const box = diagram.boxes.find((b) => b.id === id);
      if (!box) break;
      if (box.frame) return boxIds.get(box.id) as string;
      id = box.parent;
    }
    return frameId;
  };

  let right = 0;
  let bottom = 0;
  const grow = (x: number, y: number, w: number, h: number) => {
    right = Math.max(right, x + w);
    bottom = Math.max(bottom, y + h);
  };

  // Containers first (behind their content), outer ones before inner ones.
  const depth = (id: string | undefined): number => {
    const box = diagram.boxes.find((b) => b.id === id);
    return box?.parent ? 1 + depth(box.parent) : 0;
  };
  // A subgraph's containers from the outermost to itself.
  const containerChain = (box: (typeof diagram.boxes)[number]): string[] => {
    const chain: string[] = [];
    for (let id: string | undefined = box.id; id; ) {
      const at = diagram.boxes.find((b) => b.id === id);
      if (!at) break;
      if (at.frame) chain.unshift(boxIds.get(at.id) as string);
      id = at.parent;
    }
    return chain;
  };
  for (const box of [...diagram.boxes]
    .filter((b) => b.frame)
    .sort((a, b) => depth(a.id) - depth(b.id))) {
    const x = dx(box.x ?? 0);
    const y = dy(box.y ?? 0);
    const width = ceil(box.width ?? 160);
    const height = ceil(box.height ?? 120);
    grow(x, y, width, height);
    // Deeper than four levels: in the fourth level's parent, beside the rest.
    const chain = containerChain(box);
    const parent =
      chain.length > MAX_CONTAINER_DEPTH
        ? (chain[MAX_CONTAINER_DEPTH - 2] as string)
        : frameOf(box.parent);
    // The source's colour (its border, else its fill) when it is kept.
    const source = [box.stroke, box.fill].find(
      (value) => value !== undefined && /^#[\da-f]{6}$/i.test(value),
    );
    const own = options.colors === "source" && source !== undefined;
    out.push({
      id: boxIds.get(box.id) as string,
      node: {
        type: "container",
        x,
        y,
        width,
        height,
        ...(parent && { parent }),
        text: box.label,
        container: parseContainer({
          layout: "free",
          border: "solid",
          cornerLabel: true,
          fill: true,
          ...(own ? { color: source, ownColor: true } : { ownColor: false }),
        }),
      },
    });
  }
  for (const node of diagram.nodes) {
    const x = dx(node.x ?? 0);
    const y = dy(node.y ?? 0);
    const width = ceil(node.width ?? 160);
    const height = ceil(node.height ?? 80);
    grow(x, y, width, height + (node.shape !== "rect" && labelBelow(node.shape as never) ? 32 : 0));
    const basic = node.shape === "rect" || node.shape === "ellipse" || node.shape === "triangle";
    const parent = frameOf(node.box);
    const groups = groupChain(node.box);
    const icon = node.image ? options.icons?.get(node.image) : undefined;
    const style: Partial<NodeStyle> = {
      ...base,
      ...colours(node.fill, node.stroke, node.text),
      ...(node.radius !== undefined && { radius: node.radius }),
      ...(node.dashed && { strokeStyle: "dashed" as const }),
      ...(node.bare && { fillStyle: "none" as const, strokeStyle: "none" as const }),
      ...(icon && { iconCorner: "center" as const, iconSize: 32 as const }),
      ...(node.labelTop && { verticalAlign: "top" as const }),
    };
    out.push({
      id: ids.get(node.id) as string,
      node: {
        ...(basic
          ? { type: node.shape as "rect" | "ellipse" | "triangle" }
          : {
              type: "shape" as const,
              kind: node.shape as Exclude<ShapeId, "rect" | "ellipse" | "triangle">,
            }),
        x,
        y,
        width,
        height,
        ...(parent && { parent }),
        ...(groups.length > 0 && { groups }),
        ...(icon && { icons: [icon] }),
        text: node.label,
        style,
      },
    });
  }
  const centre = (id: string) => {
    const n = diagram.nodes.find((node) => node.id === id);
    return { x: dx((n?.x ?? 0) + (n?.width ?? 0) / 2), y: dy((n?.y ?? 0) + (n?.height ?? 0) / 2) };
  };
  for (const edge of diagram.edges) {
    const a = centre(edge.from);
    const b = centre(edge.to);
    const orthogonal = edge.points ? false : (edge.orthogonal ?? true);
    out.push({
      id: newId(),
      node: {
        type: "line",
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        ...(edge.points && { points: edge.points.map((p) => ({ x: dx(p.x), y: dy(p.y) })) }),
        startBinding: { nodeId: ids.get(edge.from) as string, side: null },
        endBinding: { nodeId: ids.get(edge.to) as string, side: null },
        text: edge.label ?? "",
        style: {
          ...base,
          routing: orthogonal ? "orthogonal" : "straight",
          startArrow: edge.startArrow ? "arrow" : "none",
          endArrow: edge.endArrow ? "arrow" : "none",
          strokeStyle: edge.dashed ? "dashed" : "solid",
          strokeWidth: edge.thick ? 3 : Math.min(base.strokeWidth, 2),
          ...(options.colors === "source" && { strokeColor: base.strokeColor }),
        },
      },
    });
  }
  const width = ceil(right + pad);
  const height = ceil(bottom + pad);
  if (frameId) {
    out.unshift({
      id: frameId,
      node: {
        type: "frame",
        x: 0,
        y: 0,
        width,
        height,
        text: options.frame ?? "",
        style: {
          ...base,
          fillStyle: "solid",
          fillColor: "paper",
          strokeStyle: "none",
          shadow: true,
        },
      },
    });
  }
  return { nodes: out, frameId, width, height };
}

// The scribble forms a diagram uses, for «фигуры: процесс, база данных».
export function shapeNames(diagram: Diagram): string[] {
  const names = new Map<ShapeId, string>();
  for (const node of diagram.nodes) {
    const name = node.shape === "rect" ? "процесс" : shapeInfo(node.shape).name.toLowerCase();
    names.set(node.shape, name);
  }
  return [...new Set(names.values())];
}

// The nodes moved by (dx, dy) (where they land on a page).
export function offsetNodes(
  items: readonly { id: string; node: NewNode }[],
  dx: number,
  dy: number,
): { id: string; node: NewNode }[] {
  return items.map(({ id, node }) => {
    if (node.type === "line") {
      return {
        id,
        node: {
          ...node,
          x1: node.x1 + dx,
          y1: node.y1 + dy,
          x2: node.x2 + dx,
          y2: node.y2 + dy,
          ...(node.points && { points: node.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) }),
        },
      };
    }
    return { id, node: { ...node, x: node.x + dx, y: node.y + dy } };
  });
}
