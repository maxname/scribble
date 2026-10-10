// Mermaid flowcharts (`flowchart` / `graph`) to a diagram (pure): node forms
// become scribble shapes, links become lines (dotted, thick, labelled, with
// arrows or not), `subgraph … end` becomes a frame, `classDef` / `class` /
// `:::` / `style` give colours. Other diagram types are refused.
import type { ShapeId } from "../canvas/shapes";
import { type Diagram, type DiagramEdge, type DiagramNode, emptyDiagram } from "./model";

interface Form {
  open: string;
  close: string;
  shape: ShapeId;
  radius?: number;
}

// Longest openers first, so «[(» wins over «[».
const FORMS: Form[] = [
  { open: "(((", close: ")))", shape: "ellipse" },
  { open: "([", close: "])", shape: "terminator" },
  { open: "[[", close: "]]", shape: "process" },
  { open: "[(", close: ")]", shape: "database" },
  { open: "((", close: "))", shape: "ellipse" },
  { open: "{{", close: "}}", shape: "service" },
  { open: "[/", close: "/]", shape: "manual-input" },
  { open: "[\\", close: "\\]", shape: "manual-input" },
  { open: "[/", close: "\\]", shape: "storage" },
  { open: "[", close: "]", shape: "rect" },
  { open: "(", close: ")", shape: "rect", radius: 12 },
  { open: "{", close: "}", shape: "decision" },
  { open: ">", close: "]", shape: "rect" },
];

interface Style {
  fill?: string;
  stroke?: string;
  text?: string;
  dashed?: boolean;
}

const hex = (value: string | undefined) => {
  if (!value) return undefined;
  const v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${[...v.slice(1)].map((c) => c + c).join("")}`;
  return undefined;
};

function parseStyle(text: string): Style {
  const style: Style = {};
  for (const part of text.split(",")) {
    const [key, value] = part.split(":").map((s) => s.trim());
    if (key === "fill") style.fill = hex(value);
    if (key === "stroke") style.stroke = hex(value);
    if (key === "color") style.text = hex(value);
    if (key === "stroke-dasharray") style.dashed = true;
  }
  return style;
}

const clean = (label: string) =>
  label
    .trim()
    .replace(/^"(.*)"$/s, "$1")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

// A link between two node references: the arrow, optionally with a label
// inside it («-- text -->», «-. text .->», «== text ==>») or after it («|text|»).
const LINK =
  /^\s*(<)?(--|==|-\.)(?:\s*([^-=.|>][^|]*?)\s*(--|==|\.-))?(-{0,6}|={0,6}|\.{0,6}-?)(>|o|x)?(?:\|([^|]*)\|)?\s*/;

interface Link {
  edge: Omit<DiagramEdge, "from" | "to">;
  length: number;
}

function readLink(text: string): Link | null {
  // Bad arrows people type for Mermaid.
  const m = LINK.exec(text);
  if (!m || m[0].length === 0) return null;
  const [all, back, start, inner, , tail, head, piped] = m;
  const body = `${start}${tail ?? ""}`;
  const dashed = start === "-." || body.includes(".");
  const thick = start === "==";
  // «---» / «===» (no head) are plain lines; «--» alone needs a head or more dashes.
  if (!head && (tail ?? "").length === 0 && !inner) return null;
  return {
    edge: {
      ...(dashed && { dashed: true }),
      ...(thick && { thick: true }),
      ...(back === "<" && { startArrow: true }),
      ...(head === ">" && { endArrow: true }),
      ...((inner ?? piped)?.trim() && { label: clean((inner ?? piped) as string) }),
    },
    length: (all as string).length,
  };
}

interface NodeRef {
  ids: string[];
  length: number;
}

export function parseMermaid(code: string): Diagram {
  const diagram = emptyDiagram();
  const nodes = new Map<string, DiagramNode>();
  const classes = new Map<string, Style>();
  const assigned: [string, string][] = [];
  const styled: [string, Style][] = [];
  const boxes: string[] = [];
  const lines = code.split(/\r?\n/);
  let header = false;

  const node = (id: string, line: number): DiagramNode => {
    let found = nodes.get(id);
    if (!found) {
      found = { id, label: id, shape: "rect" };
      const box = boxes.at(-1);
      if (box) found.box = box;
      nodes.set(id, found);
      diagram.nodes.push(found);
    }
    void line;
    return found;
  };

  // One node reference with an optional form and label («pg[(Postgres)]»),
  // or several joined by «&».
  const readNodes = (text: string, line: number): NodeRef | string => {
    const ids: string[] = [];
    let at = 0;
    for (;;) {
      const rest = text.slice(at);
      const idMatch = /^\s*([\p{L}\p{N}_][\p{L}\p{N}_-]*)/u.exec(rest);
      if (!idMatch) return ids.length > 0 ? { ids, length: at } : "ожидалось имя блока";
      const id = idMatch[1] as string;
      at += idMatch[0].length;
      const target = node(id, line);
      const after = text.slice(at);
      const form = FORMS.find((f) => after.startsWith(f.open));
      if (form) {
        const end = after.indexOf(form.close, form.open.length);
        if (end === -1) return `не закрыта скобка «${form.open}»`;
        target.label = clean(after.slice(form.open.length, end));
        target.shape = form.shape;
        if (form.radius) target.radius = form.radius;
        at += end + form.close.length;
      }
      const cls = /^:::([\p{L}\p{N}_-]+)/u.exec(text.slice(at));
      if (cls) {
        assigned.push([id, cls[1] as string]);
        at += cls[0].length;
      }
      ids.push(id);
      const amp = /^\s*&\s*/.exec(text.slice(at));
      if (!amp) return { ids, length: at };
      at += amp[0].length;
    }
  };

  lines.forEach((raw, index) => {
    const line = index + 1;
    const text = raw.replace(/%%.*$/, "").trim();
    if (!text) return;
    if (!header) {
      const m = /^(flowchart|graph)(?:\s+(TB|TD|BT|LR|RL))?\s*;?$/i.exec(text);
      if (!m) {
        diagram.errors.push({
          line,
          message: "Нужна схема flowchart",
          hint: "Начните с «flowchart LR» или «flowchart TD»; другие виды диаграмм не поддерживаются.",
        });
        header = true;
        return;
      }
      const dir = (m[2] ?? "TB").toUpperCase();
      diagram.direction = dir === "LR" || dir === "RL" ? "LR" : "TB";
      header = true;
      return;
    }
    let m = /^subgraph\s+([^\s[]+)(?:\s*\[(.*)\])?\s*$/.exec(text);
    if (m) {
      const id = `sg:${m[1]}`;
      diagram.boxes.push({
        id,
        label: clean(m[2] ?? (m[1] as string)),
        frame: true,
        ...(boxes.at(-1) && { parent: boxes.at(-1) }),
      });
      boxes.push(id);
      return;
    }
    if (text === "end") {
      if (!boxes.pop()) diagram.errors.push({ line, message: "Лишний «end»" });
      return;
    }
    if (/^direction\s+/i.test(text)) return;
    m = /^classDef\s+([\p{L}\p{N}_,-]+)\s+(.+?);?$/u.exec(text);
    if (m) {
      for (const name of (m[1] as string).split(",")) classes.set(name, parseStyle(m[2] as string));
      return;
    }
    m = /^class\s+([\p{L}\p{N}_,\s-]+?)\s+([\p{L}\p{N}_-]+);?$/u.exec(text);
    if (m) {
      for (const id of (m[1] as string).split(",")) assigned.push([id.trim(), m[2] as string]);
      return;
    }
    m = /^style\s+([\p{L}\p{N}_-]+)\s+(.+?);?$/u.exec(text);
    if (m) {
      styled.push([m[1] as string, parseStyle(m[2] as string)]);
      return;
    }
    if (/^(linkStyle|click|accTitle|accDescr|title)\b/.test(text)) return;
    // A statement: nodes, then (link, nodes)*.
    let at = 0;
    const first = readNodes(text, line);
    if (typeof first === "string") {
      diagram.errors.push({ line, message: `Строка ${line}: ${first}` });
      return;
    }
    let left = first.ids;
    at = first.length;
    while (at < text.replace(/;\s*$/, "").length) {
      const rest = text.slice(at);
      const bad = /^\s*(-->>|->>|->(?!>)|<-(?!-)|=>(?!>))/.exec(rest);
      const link = bad ? null : readLink(rest);
      if (!link) {
        const token = /^\s*(\S+)/.exec(rest)?.[1] ?? rest;
        diagram.errors.push({
          line,
          message: `Строка ${line}: неизвестная стрелка «${token}»`,
          hint: "Используйте «-->», «---», «-.->» или «==>».",
        });
        return;
      }
      at += link.length;
      const right = readNodes(text.slice(at), line);
      if (typeof right === "string") {
        diagram.errors.push({ line, message: `Строка ${line}: ${right} после стрелки` });
        return;
      }
      for (const from of left) {
        for (const to of right.ids) diagram.edges.push({ from, to, ...link.edge });
      }
      left = right.ids;
      at += right.length;
    }
  });

  if (boxes.length > 0) {
    diagram.errors.push({
      line: lines.length,
      message: "Не закрыт subgraph",
      hint: "Добавьте «end».",
    });
  }
  const apply = (id: string, style: Style | undefined) => {
    const target = nodes.get(id);
    if (!target || !style) return;
    if (style.fill) target.fill = style.fill;
    if (style.stroke) target.stroke = style.stroke;
    if (style.text) target.text = style.text;
    if (style.dashed) target.dashed = true;
  };
  if (classes.has("default")) {
    for (const n of nodes.values()) apply(n.id, classes.get("default"));
  }
  for (const [id, name] of assigned) apply(id, classes.get(name));
  for (const [id, style] of styled) {
    if (nodes.has(id)) apply(id, style);
    const box = diagram.boxes.find((b) => b.id === `sg:${id}`);
    if (box) {
      if (style.fill) box.fill = style.fill;
      if (style.stroke) box.stroke = style.stroke;
    }
  }
  return diagram;
}
