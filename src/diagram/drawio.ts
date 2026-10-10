// draw.io files (.drawio / exported XML) to diagrams, one per page (pure).
// Pages may be stored compressed (base64 + raw deflate + URI encoding).
// Vertices keep their place and size; their style picks a scribble shape
// (unknown ones become rectangles and are listed); edges keep their bends,
// labels and arrows; containers become groups (a visible container also a
// block behind its content); embedded pictures come along as data URLs.
import { inflateSync, strFromU8 } from "fflate";
import type { ShapeId } from "../canvas/shapes";
import { type Diagram, type DiagramNode, emptyDiagram } from "./model";
import { parseXml, walk, type XmlElement } from "./xml";

export interface DrawioPage {
  name: string;
  diagram: Diagram;
  // Labels of shapes that became rectangles (no similar form in scribble).
  // Shapes scribble has no form for (drawn as rectangles): label, draw.io shape.
  unknown: { label: string; shape: string }[];
  // Embedded pictures (data URLs) by node id.
  images: number;
}

export interface DrawioFile {
  pages: DrawioPage[];
}

function inflate(text: string): string | null {
  try {
    const bytes = Uint8Array.from(atob(text.trim()), (c) => c.charCodeAt(0));
    return decodeURIComponent(strFromU8(inflateSync(bytes)));
  } catch {
    return null;
  }
}

function styleOf(style: string): Record<string, string> & { _first?: string } {
  const out: Record<string, string> & { _first?: string } = {};
  for (const part of style.split(";")) {
    if (!part) continue;
    const eq = part.indexOf("=");
    if (eq === -1) {
      out[part] = "1";
      if (!out._first) out._first = part;
    } else {
      out[part.slice(0, eq)] = part.slice(eq + 1);
    }
  }
  return out;
}

// A stencil (a shape drawn inline, compressed — files converted from Visio
// are full of them) that is really a plain form: a rectangle, an ellipse or
// a cylinder in the stencil's 0…100 box; null for real drawings.
export function stencilShape(stencil: string): ShapeId | null {
  const xml = inflate(stencil);
  const root = xml ? parseXml(xml) : null;
  if (!root) return null;
  const paths = [...walk(root)].filter((el) => el.name === "path");
  const first = paths[0];
  if (!first) return null;
  const ops = first.children;
  const num = (el: XmlElement, key: string) => Number(el.attrs[key]);
  const edge = (v: number) => Math.abs(v) < 0.5 || Math.abs(v - 100) < 0.5;
  if (
    paths.length === 1 &&
    ops.every((op) => op.name === "move" || op.name === "line" || op.name === "close") &&
    ops.filter((op) => op.name !== "close").length >= 4 &&
    ops.every((op) => op.name === "close" || (edge(num(op, "x")) && edge(num(op, "y"))))
  ) {
    return "rect";
  }
  const arcs = ops.filter((op) => op.name === "arc");
  if (arcs.length === 0 || !arcs.every((a) => Math.abs(num(a, "rx") - 50) < 0.5)) return null;
  if (
    paths.length === 1 &&
    ops.every((op) => op.name === "move" || op.name === "arc" || op.name === "close")
  ) {
    return arcs.every((a) => Math.abs(num(a, "ry") - 50) < 0.5) ? "ellipse" : null;
  }
  const sides = ops.filter((op) => op.name === "line").map((op) => num(op, "x"));
  return arcs.every((a) => num(a, "ry") <= 25) &&
    sides.some((x) => x < 0.5) &&
    sides.some((x) => x > 99.5)
    ? "database"
    : null;
}

// draw.io shape → scribble form; null for unknown ones.
function shapeFor(style: Record<string, string> & { _first?: string }): ShapeId | null {
  if (style.shape?.startsWith("stencil(")) return stencilShape(style.shape.slice(8, -1));
  const shape = (style.shape ?? style._first ?? "").toLowerCase();
  if (!shape || shape === "rounded" || shape === "whitespace" || shape === "html") return "rect";
  const table: [RegExp, ShapeId][] = [
    [
      /^ellipse$|doubleellipse|sumellipse|orellipse|flowchart\.on-page|flowchart\.start_1/,
      "ellipse",
    ],
    [/^rhombus$|flowchart\.decision/, "decision"],
    [
      /cylinder|datastore|flowchart\.database|flowchart\.stored_data|flowchart\.direct_data/,
      "database",
    ],
    [/^cloud$|flowchart\.cloud/, "cloud"],
    [/hexagon|flowchart\.preparation/, "service"],
    [/^triangle$|flowchart\.extract|flowchart\.merge/, "triangle"],
    [/^process$|flowchart\.process|flowchart\.predefined/, "process"],
    [/^document$|flowchart\.document|flowchart\.multi-document|^note2?$/, "document"],
    [/flowchart\.terminator|^stadium$/, "terminator"],
    [/manualinput|flowchart\.manual_input|^parallelogram$/, "manual-input"],
    [/^trapezoid$|flowchart\.manual_operation/, "storage"],
    [/umlactor|mxgraph\.basic\.person|mxgraph\.c4\.person|^actor$/, "user"],
    [/^cube$|isocube|container/, "container"],
    [
      /^card$|^line$|^rect$|^rectangle$|^label$|^swimlane$|^table$|^text$|^image$|^group$|^step$|^square$/,
      "rect",
    ],
    [/mxgraph\.cisco\.routers|router|gateway/, "router"],
    [/mxgraph\.(?:cisco|network)\.(?:switches|switch)|switch/, "switch"],
    [/firewall/, "firewall"],
    [/load_balancer|loadbalancer|elastic_load/, "balancer"],
    [
      /mxgraph\.(?:cisco|network)\.(?:servers|server)|\.server$|server_|_server|server_farm/,
      "server",
    ],
    [/laptop/, "laptop"],
    [/mobile|phone|iphone/, "phone"],
    [/pc$|desktop|monitor|workstation/, "computer"],
    [/internet|globe/, "internet"],
    [/users|people/, "users"],
    [/queue|mq$/, "queue"],
  ];
  for (const [re, id] of table) if (re.test(shape)) return id;
  return null;
}

// HTML labels to plain text (line breaks kept).
export function labelText(value: string): string {
  if (!/[<&]/.test(value)) return value.trim();
  return value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(div|p|li|h\d)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

// draw.io drops ";base64" from data URLs (";" separates style entries):
// "data:image/svg+xml,PHN2Zy…" is base64, "data:image/svg+xml,%3Csvg…" is
// plain text. Anything but an image data URL (links to the web) is left out.
export function imageDataUrl(value: string): string | undefined {
  const m = /^data:(image\/[\w.+-]+)(;base64)?,(.*)$/s.exec(value.trim());
  if (!m) return undefined;
  const [, mime, base64, data = ""] = m;
  if (base64 || !/^\s*(<|%3C)/i.test(data)) return `data:${mime};base64,${data}`;
  return `data:${mime},${data}`;
}

const hex = (value: string | undefined) => {
  const v = value?.toLowerCase();
  return v && /^#[0-9a-f]{6}$/.test(v) ? v : undefined;
};

function pageDiagram(model: XmlElement): Omit<DrawioPage, "name"> {
  const diagram = emptyDiagram();
  const unknown: { label: string; shape: string }[] = [];
  let images = 0;
  const cells = [...walk(model)].filter(
    (el) => el.name === "mxCell" || el.name === "UserObject" || el.name === "object",
  );
  // UserObject/object wrap an mxCell and carry the label and id.
  const flat: XmlElement[] = cells.flatMap((el) => {
    if (el.name === "mxCell") return [];
    const inner = el.children.find((c) => c.name === "mxCell");
    if (!inner) return [];
    const attrs: Record<string, string> = {
      ...inner.attrs,
      id: el.attrs.id ?? "",
      value: el.attrs.label ?? el.attrs.value ?? "",
    };
    return [{ ...inner, attrs }];
  });
  const all = [
    ...cells.filter((el) => el.name === "mxCell" && !flat.some((f) => f.attrs.id === el.attrs.id)),
    ...flat,
  ];
  const byId = new Map(all.map((el) => [el.attrs.id ?? "", el]));
  const geometry = (el: XmlElement) => el.children.find((c) => c.name === "mxGeometry");
  // Absolute position: parents' offsets added (except the layer cells).
  const origin = (id: string | undefined): { x: number; y: number } => {
    const parent = id ? byId.get(id) : undefined;
    if (parent?.attrs.vertex !== "1") return { x: 0, y: 0 };
    const g = geometry(parent);
    const up = origin(parent.attrs.parent);
    return { x: up.x + Number(g?.attrs.x ?? 0), y: up.y + Number(g?.attrs.y ?? 0) };
  };
  const parents = new Set(all.filter((el) => el.attrs.vertex === "1").map((el) => el.attrs.parent));
  const containerIds = new Set(
    all
      .filter(
        (el) =>
          el.attrs.vertex === "1" &&
          (parents.has(el.attrs.id) || /container=1|swimlane|^group/.test(el.attrs.style ?? "")),
      )
      .map((el) => el.attrs.id ?? ""),
  );
  const boxOf = (parentId: string | undefined) =>
    parentId && containerIds.has(parentId) ? `box:${parentId}` : undefined;

  for (const el of all) {
    const id = el.attrs.id ?? "";
    const style = styleOf(el.attrs.style ?? "");
    if (el.attrs.vertex === "1") {
      if (/edgeLabel/.test(el.attrs.style ?? "")) continue;
      const g = geometry(el);
      const at = origin(el.attrs.parent);
      const x = at.x + Number(g?.attrs.x ?? 0);
      const y = at.y + Number(g?.attrs.y ?? 0);
      const width = Number(g?.attrs.width ?? 120);
      const height = Number(g?.attrs.height ?? 60);
      const label = labelText(el.attrs.value ?? "");
      if (containerIds.has(id)) {
        const invisible =
          style._first === "group" || (style.fillColor === "none" && style.strokeColor === "none");
        diagram.boxes.push({
          id: `box:${id}`,
          label,
          frame: false,
          ...(boxOf(el.attrs.parent) && { parent: boxOf(el.attrs.parent) }),
          x,
          y,
          width,
          height,
        });
        if (invisible) continue;
      }
      let shape = shapeFor(style);
      if (!shape) {
        unknown.push({ label, shape: style.shape ?? style._first ?? "" });
        shape = "rect";
      }
      const image = style.image ? imageDataUrl(style.image) : undefined;
      if (image) images++;
      const node: DiagramNode = {
        id,
        label,
        shape,
        x,
        y,
        width,
        height,
        ...((boxOf(el.attrs.parent) ?? (containerIds.has(id) ? `box:${id}` : undefined)) && {
          box: boxOf(el.attrs.parent) ?? `box:${id}`,
        }),
        ...(style.rounded === "1" && shape === "rect" && { radius: 8 }),
        ...(hex(style.fillColor) && { fill: hex(style.fillColor) }),
        ...(hex(style.strokeColor) && { stroke: hex(style.strokeColor) }),
        ...(hex(style.fontColor) && { text: hex(style.fontColor) }),
        ...(style.dashed === "1" && { dashed: true }),
        ...(image && { image }),
        ...((containerIds.has(id) || style.verticalAlign === "top") && { labelTop: true }),
        ...((style._first === "text" ||
          image ||
          (style.fillColor === "none" && style.strokeColor === "none")) && { bare: true }),
      };
      diagram.nodes.push(node);
    } else if (el.attrs.edge === "1") {
      const g = geometry(el);
      const points = (
        g?.children.find((c) => c.name === "Array" && c.attrs.as === "points")?.children ?? []
      )
        .filter((p) => p.name === "mxPoint")
        .map((p) => ({ x: Number(p.attrs.x ?? 0), y: Number(p.attrs.y ?? 0) }));
      const labelCell = all.find(
        (c) => c.attrs.parent === id && c.attrs.vertex === "1" && c.attrs.value,
      );
      const label = labelText(el.attrs.value || labelCell?.attrs.value || "");
      if (!el.attrs.source || !el.attrs.target) continue;
      diagram.edges.push({
        from: el.attrs.source,
        to: el.attrs.target,
        ...(label && { label }),
        ...(style.dashed === "1" && { dashed: true }),
        ...(style.startArrow && style.startArrow !== "none" && { startArrow: true }),
        ...(style.endArrow !== "none" && { endArrow: true }),
        ...(/orthogonal|elbow/.test(style.edgeStyle ?? "") &&
          points.length === 0 && { orthogonal: true }),
        ...(points.length > 0 && { points }),
      });
    }
  }
  // Edges between boxes' blocks only (an edge to a missing cell is dropped).
  const ids = new Set(diagram.nodes.map((n) => n.id));
  diagram.edges = diagram.edges.filter((e) => ids.has(e.from) && ids.has(e.to));
  return { diagram, unknown, images };
}

export function parseDrawio(source: string): DrawioFile | { error: string } {
  const root = parseXml(source);
  if (!root) return { error: "Это не файл draw.io" };
  const pages: DrawioPage[] = [];
  if (root.name === "mxGraphModel") {
    pages.push({ name: "Страница 1", ...pageDiagram(root) });
  } else if (root.name === "mxfile") {
    root.children
      .filter((c) => c.name === "diagram")
      .forEach((d, i) => {
        let model = d.children.find((c) => c.name === "mxGraphModel");
        if (!model && d.text.trim()) {
          const xml = inflate(d.text);
          model = xml ? (parseXml(xml) ?? undefined) : undefined;
        }
        if (model) pages.push({ name: d.attrs.name || `Страница ${i + 1}`, ...pageDiagram(model) });
      });
  } else {
    return { error: "Это не файл draw.io" };
  }
  if (pages.length === 0) return { error: "В файле нет страниц" };
  return { pages };
}
