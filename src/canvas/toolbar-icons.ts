import { createReactComponent, type IconNode } from "@tabler/icons-react";

// The canvas toolbar's icons as the design draws them (its «Панель холста»:
// 24-unit paths, stroked 1.75 with round caps and joins), made Tabler
// components so they go through `Icon` like the rest of the set.

const icon = (name: string, nodes: IconNode) =>
  createReactComponent(
    "outline",
    `scribble-${name}`,
    `Scribble${name}`,
    nodes.map(([tag, attrs], index) => [tag, { ...attrs, key: `svg-${index}` }]),
  );

export const ToolbarPointer = icon("pointer", [["path", { d: "M4 3l7 17 2.5-7.5L21 10z" }]]);
export const ToolbarFrame = icon("frame", [["path", { d: "M8 3v18M16 3v18M3 8h18M3 16h18" }]]);
export const ToolbarRect = icon("rect", [
  ["rect", { x: "4", y: "5", width: "16", height: "14", rx: "2" }],
]);
export const ToolbarEllipse = icon("ellipse", [["circle", { cx: "12", cy: "12", r: "8" }]]);
export const ToolbarTriangle = icon("triangle", [["path", { d: "M12 4.5 20.5 19.5h-17z" }]]);
export const ToolbarLine = icon("line", [["path", { d: "M5 19 19 5M12 5h7v7" }]]);
// «Текст»: a «T» with serifs at its foot.
export const ToolbarText = icon("text", [["path", { d: "M5 7V4.5h14V7M12 4.5v15M9 19.5h6" }]]);
export const ToolbarSticker = icon("sticker", [
  ["path", { d: "M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5z" }],
  ["path", { d: "M15 3v5a1 1 0 0 0 1 1h5" }],
]);
// «+ Вставить»: drawn 18 px (the others 16).
export const ToolbarInsert = icon("insert", [
  ["rect", { x: "3.5", y: "3.5", width: "17", height: "17", rx: "4" }],
  ["path", { d: "M12 8v8M8 12h8" }],
]);
export const ToolbarUndo = icon("undo", [
  ["path", { d: "M9 14 4 9l5-5" }],
  ["path", { d: "M4 9h10.5a5.5 5.5 0 0 1 0 11H11" }],
]);
export const ToolbarRedo = icon("redo", [
  ["path", { d: "m15 14 5-5-5-5" }],
  ["path", { d: "M20 9H9.5a5.5 5.5 0 0 0 0 11H13" }],
]);
export const ToolbarZoomOut = icon("zoom-out", [
  ["circle", { cx: "11", cy: "11", r: "7" }],
  ["path", { d: "m20 20-3.5-3.5M8 11h6" }],
]);
export const ToolbarZoomIn = icon("zoom-in", [
  ["circle", { cx: "11", cy: "11", r: "7" }],
  ["path", { d: "m20 20-3.5-3.5M8 11h6M11 8v6" }],
]);
export const ToolbarExport = icon("export", [
  ["path", { d: "M12 15V3M7 10l5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" }],
]);

// A sequence's tools: a participant (its head, a dashed lifeline), a
// message between two lifelines, a fragment (a box with its tag), a note.
export const ToolbarParticipant = icon("participant", [
  ["rect", { x: "6", y: "3", width: "12", height: "6", rx: "1.5" }],
  ["path", { d: "M12 9v12", strokeDasharray: "2 2.5" }],
]);
export const ToolbarMessage = icon("message", [
  ["path", { d: "M5 4v16M19 4v16M5 10h11M13 7l3 3-3 3M19 15H8" }],
]);
export const ToolbarFragment = icon("fragment", [
  ["rect", { x: "3", y: "4", width: "18", height: "16", rx: "2" }],
  ["path", { d: "M3 9h6l2-2V4" }],
]);
export const ToolbarNote = icon("note", [["path", { d: "M5 4h10l4 4v12H5z M15 4v4h4" }]]);

// A data model's: a table, a link between two tables' columns.
export const ToolbarTable = icon("table", [
  ["rect", { x: "3", y: "4", width: "18", height: "16", rx: "2" }],
  ["path", { d: "M3 9h18M9 9v11" }],
]);
export const ToolbarColumnLink = icon("column-link", [
  ["path", { d: "M4 7h6M4 12h6M14 12h6M14 17h6M10 12h4" }],
]);

// A mind map's: a node, a branch's structure.
export const ToolbarMindNode = icon("mind-node", [
  ["circle", { cx: "7", cy: "12", r: "3" }],
  ["path", { d: "M10 12h4c2 0 3-5 6-5M14 12c2 0 3 5 6 5" }],
]);
export const ToolbarBranchLayout = icon("branch-layout", [
  ["rect", { x: "2", y: "9", width: "6", height: "6", rx: "1.5" }],
  ["path", { d: "M8 12h4M12 6v12M12 6h7M12 12h7M12 18h7" }],
]);
