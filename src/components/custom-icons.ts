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

// «В контейнер» (the design's 1.6): blocks inside a dashed box.
export const IconWrapContainer = createReactComponent(
  "outline",
  "wrap-container",
  "WrapContainer",
  [
    [
      "rect",
      {
        x: "2.5",
        y: "3.5",
        width: "19",
        height: "17",
        rx: "2.5",
        strokeDasharray: "3 2.2",
        key: "a",
      },
    ],
    ["rect", { x: "6.5", y: "8.5", width: "5", height: "4.5", rx: "1", key: "b" }],
    ["rect", { x: "12.5", y: "12", width: "5", height: "4.5", rx: "1", key: "c" }],
  ],
);

// «Открыть как Mermaid» (the design's 1.7): two chevrons, no slash.
export const IconCodeChevrons = createReactComponent("outline", "code-chevrons", "CodeChevrons", [
  ["path", { d: "m8 7-5 5 5 5M16 7l5 5-5 5", key: "a" }],
]);

// Links gathered from one end (the design's 5.9 heading of lines, bundles).
export const IconBundleLinks = createReactComponent("outline", "bundle-links", "BundleLinks", [
  ["path", { d: "M3 12h8M11 12c4 0 5-6 10-6M11 12h10M11 12c4 0 5 6 10 6", key: "a" }],
]);

// «Структура страницы» (the design's outline glyphs, 13px on its rows).

// A frame: a thin «#», like the toolbar's frame tool.
export const IconOutlineFrame = createReactComponent("outline", "outline-frame", "OutlineFrame", [
  ["path", { d: "M8 3v18M16 3v18M3 8h18M3 16h18", key: "a" }],
]);

// A container: a box of fine dots (butt caps: round ones stretch the dashes
// into a long-dashed box at 13px).
export const IconOutlineContainer = createReactComponent(
  "outline",
  "outline-container",
  "OutlineContainer",
  [
    [
      "rect",
      {
        x: "3",
        y: "4",
        width: "18",
        height: "16",
        rx: "2",
        strokeDasharray: "3 2.5",
        strokeLinecap: "butt",
        key: "a",
      },
    ],
  ],
);

// A block: a rounded box.
export const IconOutlineBlock = createReactComponent("outline", "outline-block", "OutlineBlock", [
  ["rect", { x: "4", y: "6", width: "16", height: "12", rx: "2", key: "a" }],
]);

// A text element: a «T».
export const IconOutlineText = createReactComponent("outline", "outline-text", "OutlineText", [
  ["path", { d: "M6 7V5.5h12V7M12 5.5v13M9.5 18.5h5", key: "a" }],
]);

// Lines (a level's folder and each line in it): a right-angled link.
export const IconOutlineLine = createReactComponent("outline", "outline-line", "OutlineLine", [
  ["path", { d: "M5 19v-7h14V5", key: "a" }],
]);

// A sequence diagram: two heads, their lifelines and a message.
export const IconOutlineSequence = createReactComponent(
  "outline",
  "outline-sequence",
  "OutlineSequence",
  [
    ["rect", { x: "3", y: "3", width: "6", height: "4", rx: "1", key: "a" }],
    ["rect", { x: "15", y: "3", width: "6", height: "4", rx: "1", key: "b" }],
    ["path", { d: "M6 7v14M18 7v14M6 12h10.5M15 10.5 17 12l-2 1.5", key: "c" }],
  ],
);

// A mind map: a centre with branches both ways.
export const IconOutlineMindmap = createReactComponent(
  "outline",
  "outline-mindmap",
  "OutlineMindmap",
  [
    ["rect", { x: "9", y: "10", width: "6", height: "4", rx: "2", key: "a" }],
    [
      "path",
      { d: "M9 12C6 12 6 6 3 6M9 12C6 12 6 18 3 18M15 12c3 0 3-6 6-6M15 12c3 0 3 6 6 6", key: "b" },
    ],
  ],
);

// A data model: a table.
export const IconOutlineTable = createReactComponent("outline", "outline-table", "OutlineTable", [
  ["rect", { x: "3", y: "4", width: "18", height: "16", rx: "2", key: "a" }],
  ["path", { d: "M3 9h18M9 9v11", key: "b" }],
]);

// A sequence's participant: a head and its lifeline.
export const IconOutlineParticipant = createReactComponent(
  "outline",
  "outline-participant",
  "OutlineParticipant",
  [
    ["rect", { x: "7", y: "3", width: "10", height: "6", rx: "1.5", key: "a" }],
    ["path", { d: "M12 9v12", strokeDasharray: "2 2.5", key: "b" }],
  ],
);

// A sequence's message: an arrow.
export const IconOutlineMessage = createReactComponent(
  "outline",
  "outline-message",
  "OutlineMessage",
  [["path", { d: "M4 12h15M15 8l4 4-4 4", key: "a" }]],
);

// A map's node: a dot with its branches.
export const IconOutlineMindNode = createReactComponent(
  "outline",
  "outline-mind-node",
  "OutlineMindNode",
  [
    ["circle", { cx: "7", cy: "12", r: "3", key: "a" }],
    ["path", { d: "M10 12h4c2 0 3-5 6-5M14 12c2 0 3 5 6 5", key: "b" }],
  ],
);

// The properties panel's headings (the design's own glyphs).

// A treemap: a box cut into tiles.
export const IconTreemap = createReactComponent("outline", "treemap", "Treemap", [
  ["rect", { x: "3", y: "4", width: "18", height: "16", rx: "2", key: "a" }],
  ["path", { d: "M10 4v16M10 11h11M16 11v9", key: "b" }],
]);

// A sheet's legend: a box of samples and their words.
export const IconLegendSheet = createReactComponent("outline", "legend-sheet", "LegendSheet", [
  ["rect", { x: "3", y: "4", width: "18", height: "16", rx: "2", key: "a" }],
  ["path", { d: "M7 9h3M13 9h4M7 14h3M13 14h4", key: "b" }],
]);

// A bus: one line, its branches at right angles.
export const IconBundleBus = createReactComponent("outline", "bundle-bus", "BundleBus", [
  ["path", { d: "M3 12h18M8 12v6M14 12v6M19 12V5", key: "a" }],
]);

// A metro bundle: lines side by side parting at their places.
export const IconBundleMetro = createReactComponent("outline", "bundle-metro", "BundleMetro", [
  ["path", { d: "M3 12h7M10 12c3 0 4-6 8-6M10 12h8M10 12c3 0 4 6 8 6", key: "a" }],
]);

// One link of a bundle: an arrow out.
export const IconBundleLink = createReactComponent("outline", "bundle-link", "BundleLink", [
  ["path", { d: "M5 19 19 5M12 5h7v7", key: "a" }],
]);
