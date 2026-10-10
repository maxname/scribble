// PlantUML component and deployment diagrams to a diagram (pure): elements
// (node, database, component, actor, cloud, queue…) become scribble shapes,
// arrows become lines, `package` / `frame` / `node … {` blocks become
// frames. Lines it does not understand that look like arrows are errors.
import type { ShapeId } from "../canvas/shapes";
import { type Diagram, type DiagramNode, emptyDiagram } from "./model";

const ELEMENTS: Record<string, ShapeId> = {
  node: "server",
  database: "database",
  component: "rect",
  actor: "user",
  person: "user",
  cloud: "cloud",
  queue: "queue",
  collections: "rect",
  rectangle: "rect",
  agent: "rect",
  artifact: "document",
  file: "document",
  folder: "rect",
  storage: "storage",
  interface: "ellipse",
  usecase: "ellipse",
  circle: "ellipse",
  boundary: "rect",
  control: "ellipse",
  entity: "rect",
  hexagon: "service",
  stack: "rect",
  card: "rect",
  label: "rect",
  frame: "rect",
  package: "rect",
};

// Containers when followed by «{».
const BOXES = new Set(["package", "frame", "node", "cloud", "folder", "rectangle", "together"]);

const unquote = (s: string) =>
  s
    .trim()
    .replace(/^"(.*)"$/s, "$1")
    .replace(/\\n/g, "\n");

const COLOR = /#([0-9a-f]{6}|[0-9a-f]{3})\b/i;
const color = (text: string | undefined) => {
  const m = text && COLOR.exec(text);
  if (!m) return undefined;
  const v = (m[1] as string).toLowerCase();
  return `#${v.length === 3 ? [...v].map((c) => c + c).join("") : v}`;
};

// «[BI Insight]», «"Name"» or an alias.
const REF = String.raw`(\[[^\]]+\]|"[^"]+"|[\p{L}\p{N}_.]+)`;
// An arrow: dashes or dots, optional direction word or colour in brackets,
// optional heads «<», «>», «*», «o», «#», «+».
const ARROW = String.raw`([<*o#+]?)((?:-+|\.+)(?:\[[^\]]*\]|left|right|up|down|le|ri|do)?(?:-+|\.+)?|-+|\.+)([>*o#+]?)`;
const RELATION = new RegExp(`^${REF}\\s*${ARROW}\\s*${REF}\\s*(?::\\s*(.*))?$`, "u");

export function parsePlantUml(code: string): Diagram {
  const diagram = emptyDiagram();
  const nodes = new Map<string, DiagramNode>();
  const boxes: string[] = [];
  let boxCount = 0;
  const lines = code.split(/\r?\n/);
  let started = false;

  const add = (id: string, label: string, shape: ShapeId, extra: Partial<DiagramNode> = {}) => {
    let found = nodes.get(id);
    if (!found) {
      found = { id, label, shape };
      const box = boxes.at(-1);
      if (box) found.box = box;
      nodes.set(id, found);
      diagram.nodes.push(found);
    }
    Object.assign(found, extra);
    return found;
  };
  // A reference in an arrow: an alias, «[Component]» or «"Name"».
  const ref = (token: string): string => {
    const t = token.trim();
    if (t.startsWith("[")) {
      const label = t.slice(1, -1).trim();
      for (const n of nodes.values()) if (n.label === label) return n.id;
      return add(label, label, "rect").id;
    }
    const id = unquote(t);
    if (!nodes.has(id)) add(id, id, "rect");
    return id;
  };

  lines.forEach((raw, index) => {
    const line = index + 1;
    const text = raw.replace(/^\s*'.*$/, "").trim();
    if (!text) return;
    if (/^@startuml/i.test(text)) {
      started = true;
      return;
    }
    if (/^@enduml/i.test(text)) return;
    if (!started) started = true;
    if (/^left to right direction$/i.test(text)) {
      diagram.direction = "LR";
      return;
    }
    if (/^top to bottom direction$/i.test(text)) {
      diagram.direction = "TB";
      return;
    }
    if (text === "}") {
      if (!boxes.pop()) diagram.errors.push({ line, message: `Строка ${line}: лишняя «}»` });
      return;
    }
    if (
      /^(skinparam|title|caption|header|footer|legend|note|hide|show|scale|!|end\s|endlegend|end note)/i.test(
        text,
      )
    ) {
      return;
    }
    // An element: «database "Postgres Pro" as pg #E6EEFB {».
    let m =
      /^([a-z]+)\s+("[^"]+"|\[[^\]]+\]|[\p{L}\p{N}_.]+)(?:\s+as\s+("[^"]+"|[\p{L}\p{N}_.]+))?(?:\s*<<[^>]*>>)?\s*(#[0-9a-f]{3,6})?\s*(\{)?\s*$/iu.exec(
        text,
      );
    if (
      m &&
      (ELEMENTS[(m[1] as string).toLowerCase()] || (m[1] as string).toLowerCase() === "together")
    ) {
      const kind = (m[1] as string).toLowerCase();
      const name = unquote((m[2] as string).replace(/^\[(.*)\]$/, "$1"));
      const alias = m[3] ? unquote(m[3]) : name;
      if (m[5] && BOXES.has(kind)) {
        const id = `box:${++boxCount}`;
        diagram.boxes.push({
          id,
          label: kind === "together" ? "" : name,
          frame: kind !== "together",
          ...(boxes.at(-1) && { parent: boxes.at(-1) }),
          ...(color(m[4]) && { fill: color(m[4]) }),
        });
        boxes.push(id);
        return;
      }
      add(alias, name, ELEMENTS[kind] ?? "rect", color(m[4]) ? { fill: color(m[4]) } : {});
      return;
    }
    // A component on its own: «[Airflow] as af».
    m = /^\[([^\]]+)\](?:\s+as\s+([\p{L}\p{N}_.]+))?\s*(#[0-9a-f]{3,6})?$/iu.exec(text);
    if (m) {
      add(
        m[2] ?? (m[1] as string).trim(),
        (m[1] as string).trim(),
        "rect",
        color(m[3]) ? { fill: color(m[3]) } : {},
      );
      return;
    }
    // A relation.
    m = RELATION.exec(text);
    if (m) {
      const [, a, back, body, head, b, label] = m as unknown as string[];
      const from = ref(a as string);
      const to = ref(b as string);
      diagram.edges.push({
        from,
        to,
        ...((body as string).includes(".") && { dashed: true }),
        ...(back && { startArrow: true }),
        ...(head && { endArrow: true }),
        ...(label?.trim() && { label: label.trim() }),
      });
      return;
    }
    // Something with an arrow-like token PlantUML would reject.
    const arrow = /\s((?:<|-|\.|=)[-.=<>]*(?:>|-|\.)+)\s/.exec(` ${text} `);
    if (arrow) {
      diagram.errors.push({
        line,
        message: `Строка ${line}: неизвестная стрелка «${arrow[1]}»`,
        hint: "Используйте «->», «-->» или «..>».",
      });
      return;
    }
    diagram.errors.push({ line, message: `Строка ${line}: не понимаю «${text.slice(0, 40)}»` });
  });
  if (boxes.length > 0) {
    diagram.errors.push({ line: lines.length, message: "Не закрыта «{»", hint: "Добавьте «}»." });
  }
  return diagram;
}
