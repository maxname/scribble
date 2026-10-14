// Frame types (pure): a frame is a sheet of one kind — a schema (blocks,
// contours, lines: what frames always were), a sequence diagram, a mind map,
// a flowchart or a data model. The type is chosen when the frame is drawn and
// never changes; it decides the bottom toolbar's tools, the properties
// panel's sections and how the content is laid out. Printing, PNG, the cover
// and thumbnails treat every frame as a sheet, whatever its type.

export const FRAME_TYPES = ["schema", "sequence", "mindmap", "flow", "er"] as const;
export type FrameType = (typeof FRAME_TYPES)[number];

export interface FrameTypeInfo {
  id: FrameType;
  name: string;
  // What it holds (the «Новый фрейм» menu).
  hint: string;
  // The tile behind its icon in the menu.
  tint: { bg: string; fg: string };
  // Its icon: SVG path data in a 24×24 box, stroked (the design's).
  icon: string;
  // Whether it can be created yet (the others are still being built).
  ready: boolean;
}

export const FRAME_TYPE_INFO: Record<FrameType, FrameTypeInfo> = {
  schema: {
    id: "schema",
    name: "Схема",
    hint: "блоки, контуры, связи",
    tint: { bg: "#e6eefb", fg: "#1e3a6e" },
    icon: "M8 3v18M16 3v18M3 8h18M3 16h18",
    ready: true,
  },
  sequence: {
    id: "sequence",
    name: "Последовательность",
    hint: "участники и сообщения по порядку",
    tint: { bg: "#eee7fb", fg: "#4c1d95" },
    icon: "M4 3h4a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM16 3h4a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM6 7v14M18 7v14M6 12h10.5M15 10.5l2 1.5-2 1.5",
    ready: false,
  },
  mindmap: {
    id: "mindmap",
    name: "Карта мыслей",
    hint: "узлы от центра, 7 структур",
    tint: { bg: "#e3f2ea", fg: "#14532d" },
    icon: "M11 10h2a2 2 0 0 1 0 4h-2a2 2 0 0 1 0-4zM9 12C6 12 6 6 3 6M9 12C6 12 6 18 3 18M15 12c3 0 3-6 6-6M15 12c3 0 3 6 6 6",
    ready: false,
  },
  flow: {
    id: "flow",
    name: "Блок-схема",
    hint: "шаги, решения, дорожки",
    tint: { bg: "#fdebdd", fg: "#7c3a0e" },
    icon: "M12 3l5 5-5 5-5-5zM12 13v4M9 17h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1z",
    ready: false,
  },
  er: {
    id: "er",
    name: "Модель данных",
    hint: "таблицы и связи колонок",
    tint: { bg: "#fcf3d2", fg: "#5c4500" },
    icon: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 9h18M9 9v11",
    ready: false,
  },
};

export function isFrameType(value: unknown): value is FrameType {
  return (FRAME_TYPES as readonly unknown[]).includes(value);
}

// A stored type, or a schema (frames made before types existed, odd values).
export function frameTypeOf(node: { frameType?: unknown }): FrameType {
  return isFrameType(node.frameType) ? node.frameType : "schema";
}

// The name a new frame of this type gets: «Фрейм 3», «Последовательность 2».
export function newFrameName(type: FrameType, existing: number): string {
  return `${type === "schema" ? "Фрейм" : FRAME_TYPE_INFO[type].name} ${existing + 1}`;
}
