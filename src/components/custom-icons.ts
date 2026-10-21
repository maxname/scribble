import { createReactComponent } from "@tabler/icons-react";

// Icons the Tabler set lacks, drawn on its 24px grid (from the design).

// A dashed box round two shapes.
export const IconGroup = createReactComponent("outline", "group", "Group", [
  [
    "rect",
    { x: "3", y: "3", width: "18", height: "18", rx: "2", strokeDasharray: "3 2.5", key: "a" },
  ],
  ["rect", { x: "7", y: "7", width: "6", height: "5", rx: "1", key: "b" }],
  ["rect", { x: "11", y: "13", width: "6", height: "5", rx: "1", key: "c" }],
]);

// Two shapes with the box round them broken.
export const IconUngroup = createReactComponent("outline", "ungroup", "Ungroup", [
  ["rect", { x: "3", y: "3", width: "8", height: "7", rx: "1.5", key: "a" }],
  ["rect", { x: "13", y: "14", width: "8", height: "7", rx: "1.5", key: "b" }],
  [
    "path",
    { d: "M15 3h4a2 2 0 0 1 2 2v4M9 21H5a2 2 0 0 1-2-2v-4", strokeDasharray: "2.5 2.5", key: "c" },
  ],
]);

// Several selected shapes.
export const IconSelectionMany = createReactComponent(
  "outline",
  "selection-many",
  "SelectionMany",
  [
    ["rect", { x: "3", y: "4", width: "10", height: "7", rx: "1.5", key: "a" }],
    ["rect", { x: "11", y: "13", width: "10", height: "7", rx: "1.5", key: "b" }],
  ],
);

// Space between two paragraphs.
export const IconParagraphSpacing = createReactComponent(
  "outline",
  "paragraph-spacing",
  "ParagraphSpacing",
  [
    ["rect", { x: "4", y: "3", width: "16", height: "6", rx: "1", key: "a" }],
    ["rect", { x: "4", y: "15", width: "16", height: "6", rx: "1", key: "b" }],
    ["path", { d: "M12 10.5v3", key: "c" }],
  ],
);

// A block with a port on its side.
export const IconBlockPort = createReactComponent("outline", "block-port", "BlockPort", [
  ["rect", { x: "4", y: "5", width: "10", height: "14", rx: "2", key: "a" }],
  ["circle", { cx: "17.5", cy: "12", r: "2.5", key: "b" }],
]);
