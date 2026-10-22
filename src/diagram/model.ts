// Diagrams brought in from text (Mermaid, PlantUML) or draw.io files, before
// they become canvas nodes (pure). A graph of nodes (with a scribble form),
// edges and boxes (subgraphs, packages, containers); positions only when
// the source has them (draw.io), else they are laid out (layout.ts).
import type { ShapeId } from "../canvas/shapes";

export type Direction = "TB" | "LR";

export interface DiagramNode {
  id: string;
  label: string;
  shape: ShapeId;
  // Rounded corners (Mermaid "(…)", draw.io rounded=1), world px.
  radius?: number;
  // Colours from the source (#rrggbb), when it has them.
  fill?: string;
  stroke?: string;
  text?: string;
  dashed?: boolean;
  // The box it is in.
  box?: string;
  // Source position and size (draw.io); absent: laid out.
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  // A picture from the source (draw.io image), as a data URL.
  image?: string;
  // No fill and no border (draw.io text).
  bare?: boolean;
  // Label at the top (draw.io containers and swimlanes).
  labelTop?: boolean;
}

export interface DiagramEdge {
  from: string;
  to: string;
  label?: string;
  dashed?: boolean;
  thick?: boolean;
  startArrow?: boolean;
  endArrow?: boolean;
  orthogonal?: boolean;
  // Bends from the source (draw.io waypoints).
  points?: { x: number; y: number }[];
}

// A box round some nodes: a Mermaid subgraph, a PlantUML package, a draw.io
// container. `frame`: drawn as a container (with its name); otherwise a group.
export interface DiagramBox {
  id: string;
  label: string;
  parent?: string;
  frame: boolean;
  fill?: string;
  stroke?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

export interface DiagramError {
  // 1-based line of the source.
  line: number;
  message: string;
  hint?: string;
}

export interface Diagram {
  direction: Direction;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  boxes: DiagramBox[];
  errors: DiagramError[];
}

export function emptyDiagram(direction: Direction = "TB"): Diagram {
  return { direction, nodes: [], edges: [], boxes: [], errors: [] };
}

// «7 блоков, 6 связей».
export function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  const word =
    mod10 === 1 && mod100 !== 11
      ? one
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? few
        : many;
  return `${n} ${word}`;
}

export function diagramSummary(diagram: Diagram): string {
  return `${plural(diagram.nodes.length, "блок", "блока", "блоков")}, ${plural(diagram.edges.length, "связь", "связи", "связей")}`;
}
