import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowsHorizontal,
  IconArrowsLeftRight,
  IconArrowsVertical,
  IconArrowUp,
  IconBinaryTree2,
  IconCategory,
  IconChevronDown,
  IconChevronUp,
  IconCircle,
  IconCornerDownRight,
  IconFrame,
  IconInfoCircle,
  IconLayoutAlignBottom,
  IconLayoutAlignCenter,
  IconLayoutAlignLeft,
  IconLayoutAlignMiddle,
  IconLayoutAlignRight,
  IconLayoutAlignTop,
  IconLayoutDistributeHorizontal,
  IconLayoutDistributeVertical,
  IconLayoutRows,
  IconLine,
  IconLineHeight,
  IconLink,
  IconListDetails,
  IconListNumbers,
  IconMessage2,
  IconNote,
  IconPlus,
  IconShield,
  IconSquare,
  IconSquarePlus,
  IconStackBack,
  IconStackBackward,
  IconStackForward,
  IconStackFront,
  IconTable,
  IconTableColumn,
  IconTrash,
  IconTriangle,
  IconUnlink,
  IconWand,
  IconX,
} from "@tabler/icons-react";
import { cn } from "cn";
import { type CSSProperties, type ReactNode, useEffect, useId, useState } from "react";
import {
  IconGroup,
  IconParagraphSpacing,
  IconSelectionMany,
  IconUngroup,
} from "@/components/custom-icons";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { plural } from "@/lib/plural";
import { type AlignOp, countLabel } from "./align";
import type { ArrangeOp } from "./arrange";
import {
  type BlockBadges,
  badgeCount,
  MAX_BADGES,
  MAX_REPLICAS,
  type Replicas,
} from "./block-meta";
import type { BlockPort } from "./block-ports";
import { ColorPicker } from "./ColorPicker";
import {
  CALLOUT_INFO,
  CALLOUT_KINDS,
  type CalloutKind,
  type CalloutSettings,
  calloutPrinted,
} from "./callout";
import { DEFAULT_SHOWN, type TableSettings, visibleColumns } from "./er";
import { FrameTypeIcon } from "./FrameTypeMenu";
import { FLOW_INFO, FLOW_KINDS, type FlowKind } from "./flow";
import { FRAME_TYPE_INFO, type FrameType } from "./frame-types";
import type { CanvasNode, Side } from "./geometry";
import type { LanesSettings } from "./lanes";
import type { LegendRow, LegendSettings } from "./legend";
import { LINE_KIND_INFO, LINE_KINDS, type LineKind, lineKindOf } from "./line-kinds";
import { type MindmapPanelProps, MindmapSections } from "./MindmapPanel";
import { type SequencePanelProps, SequenceSections } from "./SequencePanel";
import { ShapeFormField } from "./ShapeFormField";
import { ShapeGlyph } from "./ShapeGlyph";
import type { ShapeId } from "./shapes";
import { STAMP_STATUS_INFO, STAMP_STATUSES, type StampFields, type StampValues } from "./stamp";
import { fitNumber, typedNumber } from "./stepper";
import { STICKER_COLORS, STICKER_TONES, type StickerNote, type StickerSize } from "./sticker";
import {
  type ArrowHead,
  BUILT_IN_PRESETS,
  colorToCss,
  DEFAULT_STYLE,
  type FillStyle,
  FONT_SIZES,
  FONT_STACKS,
  type FontFamily,
  type GradientDirection,
  ICON_SIZES,
  type IconCorner,
  type IconFlow,
  type IconSize,
  MAX_LINE_HEIGHT,
  MAX_PARAGRAPH_SPACING,
  MAX_RADIUS,
  MAX_STROKE_WIDTH,
  MIN_LINE_HEIGHT,
  MIN_STROKE_WIDTH,
  type NodeStyle,
  type Routing,
  resolveGradientEnd,
  type StrokeStyle,
  type StylePreset,
  type TextAlign,
  toCss,
  type VerticalAlign,
} from "./style";
import { iconCell } from "./text";
import { ZONE_INFO, ZONE_KINDS, type ZoneKind, type ZoneSettings } from "./zone";

// What the panel edits: the selected node's type, or "any" for the defaults
// of new nodes when nothing is selected.
export type StyleTarget = CanvasNode["type"] | "any";

// SVG dash arrays for the stroke style previews (in a 2px-wide sample).
const STROKE_ITEMS: { value: StrokeStyle; label: string; dash: string | null }[] = [
  { value: "solid", label: "Сплошная", dash: "" },
  { value: "dashed", label: "Пунктир", dash: "6 4" },
  { value: "longdash", label: "Длинный пунктир", dash: "12 5" },
  { value: "dotted", label: "Точки", dash: "0.1 4" },
  { value: "dashdot", label: "Штрих-пунктир", dash: "8 3 0.1 3" },
  { value: "double", label: "Двойная", dash: "double" },
  { value: "none", label: "Без границы", dash: null },
];

// `short`: what the narrow select button shows when the label is too long.
const FILL_ITEMS: { value: FillStyle; label: string; short?: string }[] = [
  { value: "none", label: "Нет" },
  { value: "solid", label: "Сплошная" },
  { value: "gradient", label: "Градиент" },
  { value: "hatch", label: "Штриховка", short: "Штрих." },
  { value: "crosshatch", label: "Сетка" },
  { value: "dots", label: "Точки" },
];

const DIRECTION_ITEMS: { value: GradientDirection; label: string; icon: typeof IconArrowDown }[] = [
  { value: "south", label: "Вниз", icon: IconArrowDown },
  { value: "north", label: "Вверх", icon: IconArrowUp },
  { value: "east", label: "Вправо", icon: IconArrowRight },
  { value: "west", label: "Влево", icon: IconArrowLeft },
];

const ARROW_ITEMS: { value: ArrowHead; label: string; short?: string }[] = [
  { value: "none", label: "Нет" },
  { value: "arrow", label: "Стрелка" },
  { value: "triangle", label: "Треугольник", short: "Треуг." },
  { value: "circle", label: "Круг" },
  { value: "diamond", label: "Ромб" },
];

const FONT_ITEMS: { value: FontFamily; label: string }[] = [
  { value: "sans", label: "Без засечек" },
  { value: "mono", label: "Моноширинный" },
  { value: "serif", label: "С засечками" },
];

type IconType = typeof IconLine;

// The 3×3 text position grid: columns are the horizontal alignment, rows
// the vertical one.
const ALIGN_COLUMNS: readonly TextAlign[] = ["left", "center", "right"];
const ALIGN_ROWS: readonly VerticalAlign[] = ["top", "middle", "bottom"];
const POSITION_NAMES = [
  ["Сверху слева", "Сверху", "Сверху справа"],
  ["Слева", "По центру", "Справа"],
  ["Снизу слева", "Снизу", "Снизу справа"],
] as const;

// Icon positions by cell of the 3×3 grid ([row][column]).
const ICON_POSITIONS: readonly (readonly IconCorner[])[] = [
  ["top-left", "top", "top-right"],
  ["left", "center", "right"],
  ["bottom-left", "bottom", "bottom-right"],
];

const EMPHASIS_ITEMS = [
  { value: "bold", label: "Жирный", glyph: "Ж", className: "font-bold" },
  { value: "italic", label: "Курсив", glyph: "К", className: "italic" },
  { value: "underline", label: "Подчёркнутый", glyph: "Ч", className: "underline" },
] as const;

const ARRANGE_ITEMS: { op: ArrangeOp; label: string; shortcut: string; icon: IconType }[] = [
  { op: "front", label: "На передний план", shortcut: "⌥⌘]", icon: IconStackFront },
  { op: "forward", label: "Вперёд", shortcut: "⌘]", icon: IconStackForward },
  { op: "backward", label: "Назад", shortcut: "⌘[", icon: IconStackBackward },
  { op: "back", label: "На задний план", shortcut: "⌥⌘[", icon: IconStackBack },
];

const ALIGN_ITEMS: { op: AlignOp; label: string; icon: IconType }[] = [
  { op: "left", label: "По левому краю", icon: IconLayoutAlignLeft },
  { op: "hcenter", label: "По центру", icon: IconLayoutAlignCenter },
  { op: "right", label: "По правому краю", icon: IconLayoutAlignRight },
  { op: "top", label: "По верхнему краю", icon: IconLayoutAlignTop },
  { op: "vcenter", label: "По середине", icon: IconLayoutAlignMiddle },
  { op: "bottom", label: "По нижнему краю", icon: IconLayoutAlignBottom },
];

const DISTRIBUTE_ITEMS: { axis: "x" | "y"; label: string; icon: IconType }[] = [
  { axis: "x", label: "Равные промежутки по горизонтали", icon: IconLayoutDistributeVertical },
  { axis: "y", label: "Равные промежутки по вертикали", icon: IconLayoutDistributeHorizontal },
];

// Under the heading of several selected nodes: "Прямоугольник × 3", or the
// count of each kind when they differ.
export function selectionCaption(types: readonly StyleTarget[]): string {
  const counts = new Map<StyleTarget, number>();
  for (const type of types) counts.set(type, (counts.get(type) ?? 0) + 1);
  return [...counts]
    .map(([type, n]) => (n > 1 ? `${TITLES[type]} × ${n}` : TITLES[type]))
    .join(", ");
}

const TITLES: Record<StyleTarget, string> = {
  any: "Новые фигуры",
  rect: "Прямоугольник",
  ellipse: "Эллипс",
  triangle: "Треугольник",
  shape: "Фигура",
  frame: "Фрейм",
  line: "Линия",
  sticker: "Стикер",
  legend: "Легенда",
  stamp: "Штамп",
  steps: "Описание шагов",
  callout: "Выноска",
  zone: "Зона безопасности",
  lanes: "Дорожки",
  table: "Таблица",
  sequence: "Последовательность",
  mindmap: "Карта мыслей",
};

const TARGET_ICONS: Record<StyleTarget, IconType> = {
  any: IconSquarePlus,
  rect: IconSquare,
  ellipse: IconCircle,
  triangle: IconTriangle,
  frame: IconFrame,
  line: IconLine,
  shape: IconCategory,
  sticker: IconNote,
  legend: IconListDetails,
  stamp: IconTable,
  steps: IconListNumbers,
  callout: IconMessage2,
  zone: IconShield,
  lanes: IconLayoutRows,
  table: IconTableColumn,
  sequence: IconArrowsLeftRight,
  mindmap: IconBinaryTree2,
};

const CSS_DIRECTION: Record<GradientDirection, string> = {
  south: "to bottom",
  north: "to top",
  east: "to right",
  west: "to left",
};

const sliderValue = (value: number | readonly number[]) =>
  typeof value === "number" ? value : (value[0] ?? 0);

// A CSS approximation of a style, for preset swatches.
function previewCss(partial: Partial<NodeStyle>, dark: boolean): CSSProperties {
  const style = { ...DEFAULT_STYLE, ...partial };
  const fill = colorToCss(style.fillColor, dark);
  const backgrounds: Record<FillStyle, CSSProperties> = {
    none: {},
    solid: { background: fill },
    gradient: {
      background: `linear-gradient(${CSS_DIRECTION[style.gradientDirection]}, ${fill}, ${toCss(resolveGradientEnd(style, dark))})`,
    },
    hatch: { background: `repeating-linear-gradient(-45deg, ${fill} 0 1px, transparent 1px 4px)` },
    crosshatch: {
      background: `repeating-linear-gradient(-45deg, ${fill} 0 1px, transparent 1px 4px), repeating-linear-gradient(45deg, ${fill} 0 1px, transparent 1px 4px)`,
    },
    dots: { background: `radial-gradient(${fill} 1px, transparent 1px) 0 0 / 4px 4px` },
  };
  const borderStyle =
    style.strokeStyle === "none"
      ? "none"
      : style.strokeStyle === "dotted"
        ? "dotted"
        : style.strokeStyle === "solid"
          ? "solid"
          : "dashed";
  return {
    ...backgrounds[style.fillStyle],
    border: `1px ${borderStyle} ${colorToCss(style.strokeColor, dark)}`,
    color: colorToCss(style.textColor, dark),
  };
}

// A sticker's settings (sticker.ts): its colour, size and text size, the
// element it is attached to, and what is shown and printed.
export interface StickerPanel {
  note: StickerNote;
  attachedTo: { id: string; name: string } | null;
  onChange(patch: Partial<StickerNote>): void;
  onShowTarget(id: string): void;
}

// A legend's settings (legend.ts): every row its frame offers (to hide),
// gathering on/off, wide or narrow.
export interface LegendPanel {
  settings: LegendSettings;
  rows: readonly LegendRow[];
  onChange(patch: { narrow?: boolean; hidden?: string[]; auto?: boolean }): void;
}

// A block's port picked on the canvas (block-ports.ts).
export interface PortPanel {
  port: BlockPort & { lines: string[] };
  onChange(patch: Partial<Omit<BlockPort, "id">>): void;
  onDelete(): void;
}

// A block's replicas and badges (block-meta.ts), owners from the project.
export interface MetaPanel {
  replicas: Replicas | null;
  badges: BlockBadges | null;
  members: readonly { id: string; name: string }[];
  onChange(patch: { replicas?: Replicas | null; badges?: BlockBadges | null }): void;
  // A callout about this block.
  onAddCallout?(): void;
}

// A stamp's fields (stamp.ts) and what it shows (defaults, the sheet).
export interface StampPanel {
  fields: StampFields;
  values: StampValues;
  onChange(patch: Partial<Record<keyof StampFields, string | boolean | undefined>>): void;
}

// A line's or block's step number (steps.ts) and the next free one.
export interface StepPanel {
  value: string | null;
  next: string;
  onChange(step: string): void;
}

// A step list: the frame's steps and their words.
export interface StepsPanel {
  rows: readonly { step: string; text: string }[];
  onChange(step: string, text: string): void;
}

// A callout (callout.ts): its kind, footnote mode, print, block.
export interface CalloutPanel {
  settings: CalloutSettings;
  target: { id: string; name: string } | null;
  onChange(patch: { kind?: CalloutKind; footnote?: boolean; print?: boolean; target?: null }): void;
  onShowTarget(id: string): void;
}

// A block standing for another (refs.ts): that block, or null when gone.
export interface RefPanel {
  block: { id: string; name: string } | null;
  onShow(id: string): void;
  onUnlink(): void;
}

// A table of a data model (er.ts).
export interface TablePanel {
  id: string;
  settings: TableSettings;
  relations: readonly { column: string; target: { id: string; name: string; column: string } }[];
  selected: string | null;
  targets: readonly {
    id: string;
    name: string;
    columns: readonly { id: string; name: string }[];
  }[];
  onChange(patch: { name?: string; schema?: string; collapsed?: boolean; shown?: number }): void;
  onColumn(
    id: string,
    patch: {
      name?: string;
      type?: string;
      pk?: boolean;
      fk?: { table: string; column: string } | null;
    },
  ): void;
  onAddColumn(): void;
  onRemoveColumn(id: string): void;
  onMoveColumn(id: string, by: -1 | 1): void;
  onSelectRelation(column: string | null): void;
  onShowTable(id: string): void;
  onLayout?(): void;
}

// A flowchart's step (flow.ts): its kind and lane.
export interface FlowStepPanel {
  kind: FlowKind;
  lanes: readonly string[];
  lane: number | null;
  onKind(kind: FlowKind): void;
  onLane(index: number): void;
}

// Swimlanes (lanes.ts).
export interface LanesPanel {
  settings: LanesSettings;
  selected: number | null;
  counts: readonly number[];
  onVertical(vertical: boolean): void;
  onSelect(index: number | null): void;
  onChange(index: number, patch: { title?: string; subtitle?: string }): void;
  onMove(index: number, by: -1 | 1): void;
  onRemove(index: number): void;
  onAdd(): void;
}

// A security zone (zone.ts).
export interface ZonePanel {
  settings: ZoneSettings;
  name: string;
  inside: readonly { id: string; name: string }[];
  crossings: number;
  onChange(patch: { kind?: ZoneKind; locks?: boolean; name?: string }): void;
  onShow(ids: string[]): void;
}

// A line's or block's link to another sheet (sheet-links.ts).
export interface SheetLinkPanel {
  value: { page: string; frame: string; end?: "start" | "end" } | null;
  sheets: readonly { frameId: string; name: string; n: number }[];
  line: boolean;
  onChange(link: { frameId: string; end?: "start" | "end" } | null): void;
}

export interface StylePanelProps {
  target: StyleTarget;
  // A line or a block: its link to another sheet.
  sheetLink?: SheetLinkPanel;
  // A callout is selected: its sections instead of the style ones.
  callout?: CalloutPanel;
  // A security zone is selected: its section instead of the style ones.
  zone?: ZonePanel;
  // Swimlanes are selected: their section instead of the style ones.
  lanes?: LanesPanel;
  // A table is selected: its sections instead of the style ones.
  table?: TablePanel;
  // A sequence diagram is selected: its sections instead of the style ones.
  sequence?: SequencePanelProps;
  // A mind map is selected: its sections instead of the style ones.
  mindmap?: MindmapPanelProps;
  // A flowchart's step: its kind and lane, instead of the form.
  flowStep?: FlowStepPanel;
  // A block with several links (selected, or the one the selected lines
  // share — `viaLines`, `block` its name): whether they go as a bundle.
  bundle?: {
    settings: { mode: "tree" | "metro"; groupBy: "contour" | "direction" } | null;
    links: number;
    block: string;
    viaLines: boolean;
    onChange(patch: { mode?: "tree" | "metro"; groupBy?: "contour" | "direction" } | null): void;
  };
  // A reference to a block: which, and «Отвязать».
  refBlock?: RefPanel;
  // A line or a block: its step number.
  stepField?: StepPanel;
  // A step list is selected: its words instead of the style sections.
  stepsList?: StepsPanel;
  // A stamp is selected: its fields instead of the style sections.
  stamp?: StampPanel;
  // Blocks: their replicas and badges.
  meta?: MetaPanel;
  // A port is picked: its section instead of the block's.
  port?: PortPanel;
  // A legend is selected: its own sections instead of the style ones.
  legend?: LegendPanel;
  // A sticker is selected: its own sections instead of the style ones.
  sticker?: StickerPanel;
  // Above the panel's content (the «Свойства | Агент» switch).
  header?: ReactNode;
  // The panel's own classes (floating over the canvas on narrow windows).
  className?: string;
  // Overrides the heading (e.g. "Выбрано: 3").
  title?: string;
  // Under the heading: the selected element's label.
  caption?: string;
  // Z-order actions; shown only when something is selected.
  onArrange?(op: ArrangeOp): void;
  // Puts selected lines back under automatic routing; shown when lines are selected.
  onResetRouting?(): void;
  // The selected line has hand-made bends (a hint next to the routing).
  bent?: boolean;
  style: NodeStyle;
  disabled: boolean;
  onChange(patch: Partial<NodeStyle>): void;
  // Presets saved in the project (shared by its members).
  projectPresets: readonly StylePreset[];
  onSavePreset(): void;
  onDeletePreset(preset: StylePreset): void;
  // The selected shapes' icons (list, add, remove), above the icon settings.
  icons?: ReactNode;
  // Selected frames: whether they cut off their content.
  frame?: {
    // Its type (shown, not changed: it is chosen when the frame is drawn).
    type: FrameType;
    clip: boolean;
    onClip(clip: boolean): void;
    // A single top-level frame: whether it is the project card's cover.
    // `locked`: it is the cover by default (the first frame), so it cannot be
    // switched off — choosing another frame moves the cover.
    cover?: { on: boolean; locked: boolean; onChange(on: boolean): void };
    // A schema frame without a legend: put one on it.
    onAddLegend?(): void;
    // A data model's tables laid out by their relations.
    onLayoutTables?(): void;
    // Swimlanes across the frame.
    onAddLanes?(): void;
    // A security zone in the frame.
    onAddZone?(): void;
    // A frame without a stamp: put one in its corner.
    onAddStamp?(): void;
    // A frame with steps and no list of them: put one under its content.
    onAddSteps?(): void;
  };
  // Selected rectangles: turn them into frames.
  onConvertToFrame?(): void;
  // Several shapes selected: line them up, even the gaps (three or more).
  layout?: {
    onAlign(op: AlignOp): void;
    onDistribute?(axis: "x" | "y"): void;
  };
  // The paragraphs under the caret while the block's text is edited: the
  // spacing field edits them instead of the label's default.
  paragraph?: {
    value: number | null;
    index: number;
    count: number;
    apply(after: number): void;
  } | null;
  // Several units selected: group them (⌘G).
  onGroup?(): void;
  // A single block: its form (rectangle, ellipse, triangle or a library shape).
  form?: { value: ShapeId; onChange(id: ShapeId): void };
  // The selection is one group: its name (editable) and ungrouping. The
  // style sections are left out.
  group?: { name: string; count: number; onRename(name: string): void; onUngroup(): void };
}

// The properties panel: a heading with the element type and name (and the
// z-order buttons), then foldable sections that depend on the selection.
export function StylePanel({
  target,
  title,
  caption,
  onArrange,
  onResetRouting,
  bent,
  style,
  disabled,
  onChange,
  projectPresets,
  onSavePreset,
  onDeletePreset,
  icons,
  frame,
  onConvertToFrame,
  layout,
  onGroup,
  group,
  paragraph,
  form,
  header,
  className,
  sticker,
  legend,
  port,
  meta,
  stamp,
  stepField,
  stepsList,
  callout,
  zone,
  lanes,
  table,
  sequence,
  mindmap,
  flowStep,
  refBlock,
  bundle,
  sheetLink,
}: StylePanelProps) {
  // Swatches show the print colours the canvas draws in both themes.
  const dark = false;
  const isLine = target === "line";
  const isFrame = target === "frame";
  const isBlock =
    target === "rect" || target === "ellipse" || target === "triangle" || target === "shape";
  // Several units: only their actions, fill and border (and line settings).
  const many = !!(layout || onGroup);
  const hasRouting = isLine || target === "any";
  const strokeItems = isLine ? STROKE_ITEMS.filter((item) => item.value !== "none") : STROKE_ITEMS;
  const current = [...BUILT_IN_PRESETS, ...projectPresets].find((preset) =>
    matchesPreset(style, preset),
  );

  const strokeWidth = (
    <Stepper
      label={isLine ? "Толщина линии" : "Толщина границы"}
      className="w-21"
      value={style.strokeWidth}
      unit="px"
      min={MIN_STROKE_WIDTH}
      max={MAX_STROKE_WIDTH}
      disabled={disabled || style.strokeStyle === "none"}
      onChange={(next) => onChange({ strokeWidth: next })}
    />
  );
  const strokeStyle = (
    <Segmented
      label={isLine ? "Тип линии" : "Тип границы"}
      value={[style.strokeStyle]}
      disabled={disabled}
      onChange={([next]) => next && onChange({ strokeStyle: next as StrokeStyle })}
      items={strokeItems.map((item) => ({
        value: item.value,
        label: item.label,
        content: item.dash === null ? "Нет" : <StrokeSample dash={item.dash} />,
      }))}
      className="text-[11px]"
    />
  );
  const textControls = (
    <>
      <div className="flex gap-1.5">
        <Segmented
          label="Шрифт"
          className="min-w-0 flex-1"
          value={[style.fontFamily]}
          disabled={disabled}
          onChange={([next]) => next && onChange({ fontFamily: next as FontFamily })}
          items={FONT_ITEMS.map((item) => ({
            value: item.value,
            label: item.label,
            content: (
              <span className="text-sm" style={{ fontFamily: FONT_STACKS[item.value] }}>
                Аа
              </span>
            ),
          }))}
        />
        <Stepper
          label="Размер шрифта"
          className="w-17"
          value={style.fontSize}
          steps={FONT_SIZES}
          min={FONT_SIZES[0] ?? 8}
          max={FONT_SIZES.at(-1) ?? 96}
          disabled={disabled}
          onChange={(fontSize) => onChange({ fontSize })}
        />
      </div>
      <div className="flex gap-1.5">
        <Segmented
          label="Начертание"
          multiple
          value={EMPHASIS_ITEMS.filter((item) => style[item.value]).map((item) => item.value)}
          disabled={disabled}
          onChange={(value) =>
            onChange({
              bold: value.includes("bold"),
              italic: value.includes("italic"),
              underline: value.includes("underline"),
            })
          }
          items={EMPHASIS_ITEMS.map((item) => ({
            value: item.value,
            label: item.label,
            content: <span className={cn("text-[13px]", item.className)}>{item.glyph}</span>,
          }))}
          className="w-auto"
          itemClassName="w-7 flex-none"
        />
        <div className="min-w-0 flex-1">
          <ColorPicker
            label="Цвет текста"
            value={style.textColor}
            disabled={disabled}
            onChange={(textColor) => onChange({ textColor })}
          />
        </div>
      </div>
    </>
  );

  return (
    <aside
      aria-label="Свойства"
      className={cn(
        "flex h-full w-62 shrink-0 flex-col border-sidebar-border border-l bg-sidebar",
        className,
      )}
    >
      {header}
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-2.5 p-3">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-card text-primary">
              {form && target === "shape" && !group ? (
                <ShapeGlyph id={form.value} width={20} height={14} mono />
              ) : (
                <Icon
                  icon={group ? IconGroup : title ? IconSelectionMany : TARGET_ICONS[target]}
                  className="size-4"
                />
              )}
            </div>
            <div className="flex min-w-0 flex-col">
              <h2 className="font-semibold text-sm leading-tight">
                {group ? "Группа" : (title ?? TITLES[target])}
              </h2>
              <span className="truncate text-muted-foreground text-xs">
                {group
                  ? `${group.name} · ${countLabel(group.count)}`
                  : caption ||
                    (target === "any" && !title ? "Стиль для новых фигур" : "Без подписи")}
              </span>
            </div>
          </div>
          {onArrange && (
            <div className="flex items-center gap-2">
              <span className="w-18 shrink-0 text-muted-foreground text-xs">Порядок</span>
              <div className="flex h-8 min-w-0 flex-1 gap-0.5 rounded-lg bg-muted p-0.5">
                {ARRANGE_ITEMS.map((item) => (
                  <Tooltip key={item.op}>
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          aria-label={item.label}
                          disabled={disabled}
                          onClick={() => onArrange(item.op)}
                          className="flex flex-1 items-center justify-center rounded-md text-secondary-foreground outline-none transition-colors hover:bg-card hover:shadow-control focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
                        />
                      }
                    >
                      <Icon icon={item.icon} className="size-4" />
                    </TooltipTrigger>
                    <TooltipContent>
                      {item.label} <Kbd>{item.shortcut}</Kbd>
                    </TooltipContent>
                  </Tooltip>
                ))}
              </div>
            </div>
          )}
        </div>

        {sticker && <StickerSections sticker={sticker} disabled={disabled} />}
        {legend && <LegendSections legend={legend} disabled={disabled} />}
        {port && <PortSection port={port} disabled={disabled} />}
        {stamp && <StampSection stamp={stamp} disabled={disabled} />}
        {stepsList && <StepsSection list={stepsList} disabled={disabled} />}
        {callout && <CalloutSection callout={callout} disabled={disabled} />}
        {zone && <ZoneSection zone={zone} disabled={disabled} />}
        {lanes && <LanesSection lanes={lanes} disabled={disabled} />}
        {table && <TableSections key={table.id} table={table} disabled={disabled} />}
        {sequence && <SequenceSections panel={sequence} disabled={disabled} />}
        {mindmap && <MindmapSections panel={mindmap} disabled={disabled} />}
        {!sticker &&
          !legend &&
          !port &&
          !stamp &&
          !stepsList &&
          !callout &&
          !zone &&
          !lanes &&
          !table &&
          !sequence &&
          !mindmap && (
            <>
              {flowStep && <FlowStepSection step={flowStep} disabled={disabled} />}
              {form && !group && !flowStep && (
                <div className="px-3 pb-3">
                  <ShapeFormField value={form.value} disabled={disabled} onChange={form.onChange} />
                </div>
              )}
              {refBlock && <RefSection field={refBlock} disabled={disabled} />}
              {/* Group / several units: their actions right under the heading. */}
              {group && (
                <GroupFooter
                  key={group.name}
                  name={group.name}
                  disabled={disabled}
                  onRename={group.onRename}
                  onUngroup={group.onUngroup}
                />
              )}
              {!group && (layout || onGroup) && (
                <div className="flex flex-col gap-2 border-sidebar-border border-t p-3">
                  {onGroup && (
                    <Button className="w-full justify-start" disabled={disabled} onClick={onGroup}>
                      <Icon icon={IconGroup} data-icon="inline-start" />
                      <span className="flex-1 text-left">Сгруппировать</span>
                      <span className="font-mono text-[11px] opacity-75">⌘G</span>
                    </Button>
                  )}
                  {layout && (
                    <>
                      <span className="mt-1 text-[11px] text-muted-foreground">Выровнять</span>
                      <div className="flex h-8 gap-0.5 rounded-lg bg-muted p-0.5">
                        {ALIGN_ITEMS.map((item) => (
                          <Tooltip key={item.op}>
                            <TooltipTrigger
                              render={
                                <button
                                  type="button"
                                  aria-label={item.label}
                                  disabled={disabled}
                                  onClick={() => layout.onAlign(item.op)}
                                  className="flex flex-1 items-center justify-center rounded-md text-secondary-foreground outline-none transition-colors hover:bg-card hover:shadow-control focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
                                />
                              }
                            >
                              <Icon icon={item.icon} className="size-4" />
                            </TooltipTrigger>
                            <TooltipContent>{item.label}</TooltipContent>
                          </Tooltip>
                        ))}
                      </div>
                      <div className="flex gap-1.5">
                        {DISTRIBUTE_ITEMS.map((item) => (
                          <Tooltip key={item.axis}>
                            <TooltipTrigger
                              render={
                                <Button
                                  variant="outline"
                                  className="min-w-0 flex-1 px-2 text-[12.5px]"
                                  disabled={disabled || !layout.onDistribute}
                                  onClick={() => layout.onDistribute?.(item.axis)}
                                />
                              }
                            >
                              <Icon icon={item.icon} data-icon="inline-start" />
                              Распределить
                            </TooltipTrigger>
                            <TooltipContent>
                              {layout.onDistribute
                                ? item.label
                                : "Нужно выбрать хотя бы три фигуры"}
                            </TooltipContent>
                          </Tooltip>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {!group && (
                <>
                  {frame && !many && (
                    <Section title="Фрейм">
                      <div className="flex h-8 items-center gap-2">
                        <span className="w-14 shrink-0 text-muted-foreground text-xs">Тип</span>
                        <span
                          className="flex size-6 flex-none items-center justify-center rounded-md"
                          style={{
                            background: FRAME_TYPE_INFO[frame.type].tint.bg,
                            color: FRAME_TYPE_INFO[frame.type].tint.fg,
                          }}
                        >
                          <FrameTypeIcon type={frame.type} size={13} />
                        </span>
                        <span className="text-[13px]">{FRAME_TYPE_INFO[frame.type].name}</span>
                      </div>
                      <SwitchRow
                        label="Обрезать содержимое"
                        hint="Скрывать всё, что за краем"
                        checked={frame.clip}
                        disabled={disabled}
                        onChange={(clip) => frame.onClip(clip)}
                      />
                      {frame.cover && (
                        <div
                          className={cn(
                            "-mx-2 rounded-lg px-2 transition-colors",
                            frame.cover.on && "bg-ring/8",
                          )}
                        >
                          <SwitchRow
                            label="Обложка проекта"
                            hint={
                              frame.cover.locked
                                ? "Первый фрейм — обложка по умолчанию"
                                : "Первой на карточке на главной"
                            }
                            checked={frame.cover.on}
                            disabled={disabled || frame.cover.locked}
                            onChange={(on) => frame.cover?.onChange(on)}
                          />
                        </div>
                      )}
                      {frame.onAddSteps && (
                        <Button
                          variant="outline"
                          className="mt-1 w-full"
                          disabled={disabled}
                          onClick={frame.onAddSteps}
                        >
                          <Icon icon={IconListNumbers} data-icon="inline-start" />
                          Добавить описание шагов
                        </Button>
                      )}
                      {frame.onAddStamp && (
                        <Button
                          variant="outline"
                          className="mt-1 w-full"
                          disabled={disabled}
                          onClick={frame.onAddStamp}
                        >
                          <Icon icon={IconTable} data-icon="inline-start" />
                          Добавить штамп
                        </Button>
                      )}
                      {frame.onLayoutTables && (
                        <Button
                          variant="outline"
                          className="mt-1 w-full"
                          disabled={disabled}
                          onClick={frame.onLayoutTables}
                        >
                          <Icon icon={IconLayoutDistributeHorizontal} data-icon="inline-start" />
                          Разложить по связям
                        </Button>
                      )}
                      {frame.onAddLanes && (
                        <Button
                          variant="outline"
                          className="mt-1 w-full"
                          disabled={disabled}
                          onClick={frame.onAddLanes}
                        >
                          <Icon icon={IconLayoutRows} data-icon="inline-start" />
                          Добавить дорожки
                        </Button>
                      )}
                      {frame.onAddZone && (
                        <Button
                          variant="outline"
                          className="mt-1 w-full"
                          disabled={disabled}
                          onClick={frame.onAddZone}
                        >
                          <Icon icon={IconShield} data-icon="inline-start" />
                          Добавить зону безопасности
                        </Button>
                      )}
                      {frame.onAddLegend && (
                        <Button
                          variant="outline"
                          className="mt-1 w-full"
                          disabled={disabled}
                          onClick={frame.onAddLegend}
                        >
                          <Icon icon={IconListDetails} data-icon="inline-start" />
                          Добавить легенду
                        </Button>
                      )}
                    </Section>
                  )}

                  {!many && (
                    <Section title="Стиль" aside={current?.name}>
                      <PresetGrid
                        label="Встроенные стили"
                        presets={BUILT_IN_PRESETS}
                        current={current}
                        dark={dark}
                        disabled={disabled}
                        onApply={(preset) => onChange(preset.style)}
                      />
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span className="flex-1 text-[11px] text-muted-foreground">
                          Стили проекта
                        </span>
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <button
                                type="button"
                                aria-label="Сохранить текущий стиль"
                                disabled={disabled}
                                onClick={onSavePreset}
                                className="flex size-5 items-center justify-center rounded-[5px] border border-input border-dashed text-muted-foreground outline-none hover:border-ring/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
                              />
                            }
                          >
                            <Icon icon={IconPlus} className="size-3" />
                          </TooltipTrigger>
                          <TooltipContent>Сохранить текущий стиль в проекте</TooltipContent>
                        </Tooltip>
                      </div>
                      {projectPresets.length > 0 ? (
                        <PresetGrid
                          label="Стили проекта"
                          small
                          presets={projectPresets}
                          current={current}
                          dark={dark}
                          disabled={disabled}
                          onApply={(preset) => onChange(preset.style)}
                          onDelete={onDeletePreset}
                        />
                      ) : (
                        <span className="text-[11px] text-muted-foreground">
                          Сохраните стиль, чтобы использовать его во всём проекте.
                        </span>
                      )}
                    </Section>
                  )}

                  {isLine ? (
                    <Section title="Линия">
                      <ChoiceSelect
                        label="Тип связи"
                        showLabel
                        items={KIND_ITEMS}
                        value={lineKindOf(style) ?? "custom"}
                        disabled={disabled}
                        renderIcon={(kind) => <LineKindSample kind={kind} />}
                        onChange={(kind) =>
                          kind !== "custom" && onChange(LINE_KIND_INFO[kind].style)
                        }
                      />
                      {stepField && <StepField field={stepField} disabled={disabled} />}
                      {sheetLink && <SheetLinkField field={sheetLink} disabled={disabled} />}
                      <div className="flex gap-1.5">
                        <div className="min-w-0 flex-1">
                          <ColorPicker
                            label="Цвет линии"
                            value={style.strokeColor}
                            disabled={disabled}
                            onChange={(strokeColor) => onChange({ strokeColor })}
                          />
                        </div>
                        {strokeWidth}
                      </div>
                      {strokeStyle}
                    </Section>
                  ) : (
                    <Section title="Заливка и граница">
                      <FieldLabel>Заливка</FieldLabel>
                      <div className="flex gap-1.5">
                        <div className="min-w-0 flex-1">
                          <ColorPicker
                            label="Цвет заливки"
                            value={style.fillColor}
                            disabled={disabled}
                            // Picking a color for an unfilled shape means "fill it".
                            onChange={(fillColor) =>
                              onChange(
                                style.fillStyle === "none"
                                  ? { fillColor, fillStyle: "solid" }
                                  : { fillColor },
                              )
                            }
                          />
                        </div>
                        <ChoiceSelect
                          label="Тип заливки"
                          className="w-28"
                          items={FILL_ITEMS}
                          value={style.fillStyle}
                          disabled={disabled}
                          onChange={(fillStyle) => onChange({ fillStyle })}
                          renderIcon={(fill) => <FillSample fill={fill} />}
                        />
                      </div>
                      {style.fillStyle === "gradient" && (
                        <div className="flex gap-1.5">
                          <div className="min-w-0 flex-1">
                            <ColorPicker
                              label="Цвет градиента"
                              value={style.gradientColor}
                              autoCss={toCss(
                                resolveGradientEnd({ ...style, gradientColor: "auto" }, dark),
                              )}
                              disabled={disabled}
                              onChange={(gradientColor) => onChange({ gradientColor })}
                            />
                          </div>
                          <Segmented
                            label="Направление градиента"
                            className="w-25"
                            value={[style.gradientDirection]}
                            disabled={disabled}
                            onChange={([next]) =>
                              next && onChange({ gradientDirection: next as GradientDirection })
                            }
                            items={DIRECTION_ITEMS.map((item) => ({
                              value: item.value,
                              label: item.label,
                              content: <Icon icon={item.icon} className="size-3.5" />,
                            }))}
                          />
                        </div>
                      )}
                      <FieldLabel className="mt-1">Граница</FieldLabel>
                      <div className="flex gap-1.5">
                        <div className="min-w-0 flex-1">
                          <ColorPicker
                            label="Цвет границы"
                            value={style.strokeColor}
                            disabled={disabled}
                            onChange={(strokeColor) => onChange({ strokeColor })}
                          />
                        </div>
                        {strokeWidth}
                      </div>
                      {strokeStyle}
                    </Section>
                  )}

                  {hasRouting && (
                    <Section
                      title="Маршрут"
                      aside={
                        onResetRouting && (
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <button
                                  type="button"
                                  disabled={disabled}
                                  onClick={onResetRouting}
                                  className="flex items-center gap-1 rounded-sm font-medium text-[11px] text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
                                />
                              }
                            >
                              <Icon icon={IconWand} className="size-3" />
                              Сбросить в авто
                            </TooltipTrigger>
                            <TooltipContent className="max-w-56">
                              Заново прицепить концы к фигурам, вернуть автоматические стороны и
                              порядок, убрать ручные изломы
                            </TooltipContent>
                          </Tooltip>
                        )
                      }
                    >
                      <Segmented
                        label="Маршрут линии"
                        value={[style.routing]}
                        disabled={disabled}
                        onChange={([next]) => next && onChange({ routing: next as Routing })}
                        // Named by how the line runs: "под углом" read as "slanted" and
                        // was mistaken for the free line.
                        items={[
                          {
                            value: "straight",
                            label: "Напрямую",
                            content: (
                              <>
                                <Icon icon={IconLine} className="size-3.5" />
                                Напрямую
                              </>
                            ),
                          },
                          {
                            value: "orthogonal",
                            label: "С поворотами",
                            content: (
                              <>
                                <Icon icon={IconCornerDownRight} className="size-3.5" />С поворотами
                              </>
                            ),
                          },
                        ]}
                        itemClassName="gap-1 text-[12.5px]"
                      />
                      {bent && (
                        <span className="text-[11px] text-muted-foreground">
                          Изгибы изменены вручную
                        </span>
                      )}
                      <SliderRow
                        label="Скругление"
                        value={style.radius}
                        unit="px"
                        min={0}
                        max={MAX_RADIUS}
                        step={4}
                        disabled={disabled}
                        onChange={(radius) => onChange({ radius })}
                      />
                    </Section>
                  )}

                  {hasRouting && (
                    <Section title="Стрелки">
                      <div className="grid grid-cols-2 gap-1.5">
                        <ChoiceSelect
                          label="Начало"
                          showLabel
                          items={ARROW_ITEMS}
                          value={style.startArrow}
                          disabled={disabled}
                          onChange={(startArrow) => onChange({ startArrow })}
                          renderIcon={(head) => <ArrowSample head={head} at="start" />}
                        />
                        <ChoiceSelect
                          label="Конец"
                          showLabel
                          items={ARROW_ITEMS}
                          value={style.endArrow}
                          disabled={disabled}
                          onChange={(endArrow) => onChange({ endArrow })}
                          renderIcon={(head) => <ArrowSample head={head} at="end" />}
                        />
                      </div>
                    </Section>
                  )}

                  {isLine && !many && <Section title="Подпись">{textControls}</Section>}

                  {!isLine && !isFrame && !many && (
                    <Section title="Текст">
                      {textControls}
                      <div className="mt-0.5 flex items-center gap-3">
                        <PositionGrid
                          label="Положение текста"
                          column={ALIGN_COLUMNS.indexOf(style.textAlign)}
                          row={ALIGN_ROWS.indexOf(style.verticalAlign)}
                          disabled={disabled}
                          onPick={(column, row) =>
                            onChange({
                              textAlign: ALIGN_COLUMNS[column] ?? "center",
                              verticalAlign: ALIGN_ROWS[row] ?? "middle",
                            })
                          }
                          name={(column, row) => POSITION_NAMES[row]?.[column] ?? ""}
                        />
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <FieldLabel>Положение текста</FieldLabel>
                          <span className="text-[13px]">
                            {POSITION_NAMES[ALIGN_ROWS.indexOf(style.verticalAlign)]?.[
                              ALIGN_COLUMNS.indexOf(style.textAlign)
                            ] ?? ""}
                          </span>
                        </div>
                      </div>
                      {isBlock && (
                        <>
                          <div className="mt-1 flex gap-1.5">
                            <div className="flex min-w-0 flex-1 flex-col gap-1">
                              <FieldLabel>Высота строки</FieldLabel>
                              <Stepper
                                label="Высота строки"
                                icon={IconLineHeight}
                                value={style.lineHeight}
                                unit="×"
                                min={MIN_LINE_HEIGHT}
                                max={MAX_LINE_HEIGHT}
                                increment={0.1}
                                decimals={2}
                                disabled={disabled}
                                onChange={(lineHeight) => onChange({ lineHeight })}
                              />
                            </div>
                            <div className="flex min-w-0 flex-1 flex-col gap-1">
                              <FieldLabel>
                                {paragraph ? "Отступ после абзаца" : "Между абзацами"}
                              </FieldLabel>
                              <Stepper
                                label={paragraph ? "Отступ после абзаца" : "Отступ между абзацами"}
                                icon={IconParagraphSpacing}
                                value={paragraph?.value ?? style.paragraphSpacing}
                                mixed={paragraph?.value === null}
                                active={paragraph !== null && paragraph !== undefined}
                                unit="px"
                                min={0}
                                max={MAX_PARAGRAPH_SPACING}
                                disabled={disabled}
                                onChange={(value) =>
                                  paragraph
                                    ? paragraph.apply(value)
                                    : onChange({ paragraphSpacing: value })
                                }
                              />
                            </div>
                          </div>
                          <p className="text-[11px] text-muted-foreground leading-[1.4]">
                            {paragraph
                              ? paragraph.value === null
                                ? "Выделены абзацы с разными отступами — значение задаст всем."
                                : `Курсор в абзаце ${paragraph.index + 1} из ${paragraph.count}. Отступ задаётся каждому абзацу отдельно; зазор можно тянуть мышью на холсте (с Shift — по 4 px), двойной клик сбрасывает в 0.`
                              : "Отступ ставится после каждого абзаца: заголовок и подзаголовок — два абзаца."}
                          </p>
                        </>
                      )}
                    </Section>
                  )}

                  {isBlock && !many && (
                    <Section title="Иконки">
                      {icons}
                      <div className="mt-0.5 flex items-start gap-3">
                        <div className="flex flex-col gap-1">
                          <FieldLabel>Положение</FieldLabel>
                          <PositionGrid
                            label="Положение иконок"
                            column={iconCell(style.iconCorner)[0]}
                            row={iconCell(style.iconCorner)[1]}
                            marker="block"
                            disabled={disabled}
                            onPick={(column, row) => {
                              const iconCorner = ICON_POSITIONS[row]?.[column];
                              if (iconCorner) {
                                onChange({ iconCorner });
                              }
                            }}
                            name={(column, row) => POSITION_NAMES[row]?.[column] ?? ""}
                          />
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <FieldLabel>Размер</FieldLabel>
                          <Segmented
                            label="Размер иконок"
                            value={[String(style.iconSize)]}
                            disabled={disabled}
                            onChange={([next]) => {
                              const iconSize = Number(next) as IconSize;
                              if ((ICON_SIZES as readonly number[]).includes(iconSize)) {
                                onChange({ iconSize });
                              }
                            }}
                            items={ICON_SIZES.map((size) => ({
                              value: String(size),
                              label: `${size} px`,
                              content: size,
                            }))}
                            itemClassName="text-xs tabular-nums"
                          />
                          <FieldLabel className="mt-0.5">Ряд</FieldLabel>
                          <Segmented
                            label="Иконки в ряд или столбцом"
                            value={[style.iconFlow]}
                            disabled={disabled}
                            onChange={([next]) => next && onChange({ iconFlow: next as IconFlow })}
                            items={[
                              {
                                value: "row",
                                label: "В ряд",
                                content: <Icon icon={IconArrowsHorizontal} className="size-3.5" />,
                              },
                              {
                                value: "column",
                                label: "Столбцом",
                                content: <Icon icon={IconArrowsVertical} className="size-3.5" />,
                              },
                            ]}
                          />
                        </div>
                      </div>
                    </Section>
                  )}
                  {isBlock && !many && meta && (
                    <MetaSection
                      meta={meta}
                      step={stepField}
                      link={sheetLink}
                      disabled={disabled}
                    />
                  )}
                  {bundle && ((isBlock && !many) || bundle.viaLines) && (
                    <Section title="Пучок связей" aside={`${bundle.links} связ.`}>
                      {bundle.viaLines && (
                        <span className="text-[12px] text-muted-foreground leading-snug">
                          Все связи блока «{bundle.block}»
                        </span>
                      )}
                      <Segmented
                        label="Вид пучка"
                        value={[bundle.settings?.mode ?? "apart"]}
                        disabled={disabled}
                        onChange={([value]) =>
                          value &&
                          bundle.onChange(
                            value === "apart" ? null : { mode: value as "tree" | "metro" },
                          )
                        }
                        items={[
                          {
                            value: "apart",
                            label: "Каждая связь своим путём",
                            content: <span className="text-xs">Отдельно</span>,
                          },
                          {
                            value: "tree",
                            label: "Одна магистраль, толщина — число связей",
                            content: <span className="text-xs">Дерево</span>,
                          },
                          {
                            value: "metro",
                            label: "Параллельные линии, каждая видна",
                            content: <span className="text-xs">Метро</span>,
                          },
                        ]}
                      />
                      {bundle.settings && (
                        <div className="flex items-center gap-2">
                          <span className="w-18 shrink-0 text-muted-foreground text-xs">
                            Группы
                          </span>
                          <Segmented
                            label="Группировать по"
                            className="min-w-0 flex-1"
                            value={[bundle.settings.groupBy]}
                            disabled={disabled}
                            onChange={([value]) =>
                              value &&
                              bundle.onChange({ groupBy: value as "contour" | "direction" })
                            }
                            items={[
                              {
                                value: "contour",
                                label: "По фрейму, в котором лежат",
                                content: <span className="text-xs">Контур</span>,
                              },
                              {
                                value: "direction",
                                label: "По направлению от источника",
                                content: <span className="text-xs">Направление</span>,
                              },
                            ]}
                          />
                        </div>
                      )}
                      <span className="text-[11.5px] text-muted-foreground leading-snug">
                        Пучок — только маршрут: связи, подписи и стили не меняются. «Отдельно»
                        возвращает всё как было.
                      </span>
                    </Section>
                  )}

                  {!hasRouting && !many && (
                    <Section
                      title={
                        isFrame ? "Эффекты" : target === "ellipse" ? "Эффекты" : "Углы и эффекты"
                      }
                    >
                      {target !== "ellipse" && target !== "shape" && !isFrame && (
                        <SliderRow
                          label="Радиус"
                          value={style.radius}
                          unit="px"
                          min={0}
                          max={MAX_RADIUS}
                          step={4}
                          disabled={disabled}
                          onChange={(radius) => onChange({ radius })}
                        />
                      )}
                      <SwitchRow
                        label={isFrame ? "Тень листа" : "Тень"}
                        checked={style.shadow}
                        disabled={disabled}
                        onChange={(shadow) => onChange({ shadow })}
                      />
                    </Section>
                  )}
                  {hasRouting && !many && (
                    <Section title="Эффекты">
                      <SwitchRow
                        label="Тень"
                        checked={style.shadow}
                        disabled={disabled}
                        onChange={(shadow) => onChange({ shadow })}
                      />
                    </Section>
                  )}

                  {onConvertToFrame && !many && (
                    <div className="border-sidebar-border border-t p-3">
                      <Button
                        variant="outline"
                        className="w-full"
                        disabled={disabled}
                        onClick={onConvertToFrame}
                      >
                        <Icon icon={IconFrame} data-icon="inline-start" />
                        Превратить в фрейм
                      </Button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
      </ScrollArea>
    </aside>
  );
}

// The selected group: its name (saved on Enter or leaving the field),
// ungrouping and how to reach inside.
function GroupFooter({
  name,
  disabled,
  onRename,
  onUngroup,
}: {
  name: string;
  disabled: boolean;
  onRename(name: string): void;
  onUngroup(): void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(name);
  const commit = () => {
    const next = draft.trim();
    if (next && next !== name) onRename(next);
    else setDraft(name);
  };
  return (
    <div className="flex flex-col gap-2 border-sidebar-border border-t p-3">
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="text-[11px] text-muted-foreground">
          Название группы
        </label>
        <Input
          id={id}
          value={draft}
          maxLength={120}
          disabled={disabled}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
              event.currentTarget.blur();
            } else if (event.key === "Escape") {
              setDraft(name);
              event.currentTarget.blur();
            }
          }}
        />
      </div>
      <Button
        variant="outline"
        className="w-full justify-start"
        disabled={disabled}
        onClick={onUngroup}
      >
        <Icon icon={IconUngroup} data-icon="inline-start" />
        <span className="flex-1 text-left">Разгруппировать</span>
        <span className="font-mono text-[11px] opacity-75">⇧⌘G</span>
      </Button>
      <div className="flex gap-2 rounded-lg bg-muted px-2.5 py-2 text-muted-foreground text-xs leading-[1.45]">
        <Icon icon={IconInfoCircle} className="mt-px size-3.5 shrink-0" />
        <span>Двойной клик по группе выбирает элемент внутри. Esc — обратно к группе.</span>
      </div>
    </div>
  );
}

// A preset applies when every field it sets matches the style.
export function matchesPreset(style: NodeStyle, preset: StylePreset): boolean {
  const entries = Object.entries(preset.style) as [keyof NodeStyle, unknown][];
  return entries.length > 0 && entries.every(([key, value]) => style[key] === value);
}

export function PresetGrid({
  label,
  presets,
  current,
  small,
  dark,
  disabled,
  onApply,
  onDelete,
}: {
  label: string;
  presets: readonly StylePreset[];
  current: StylePreset | undefined;
  small?: boolean;
  dark: boolean;
  disabled: boolean;
  onApply(preset: StylePreset): void;
  onDelete?(preset: StylePreset): void;
}) {
  return (
    <fieldset
      aria-label={label}
      className={cn(
        "m-0 border-0 p-0",
        small
          ? "flex flex-wrap gap-1.5"
          : "grid grid-cols-[repeat(8,24px)] justify-between gap-y-1.5",
      )}
    >
      {presets.map((preset) => {
        const css = previewCss(preset.style, dark);
        const swatch = (
          <Tooltip key={preset.id}>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={preset.name}
                  aria-pressed={preset === current}
                  disabled={disabled}
                  onClick={() => onApply(preset)}
                  className={cn(
                    "flex items-center justify-center font-semibold text-[10px] outline-none transition-transform hover:scale-110 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-pressed:ring-2 aria-pressed:ring-ring aria-pressed:ring-offset-1 aria-pressed:ring-offset-sidebar",
                    small ? "size-5 rounded-[5px]" : "size-6 rounded-md",
                  )}
                  style={css}
                />
              }
            >
              {!small && "А"}
            </TooltipTrigger>
            <TooltipContent>
              {preset.name}
              {onDelete && <span className="opacity-70"> · ПКМ — удалить</span>}
            </TooltipContent>
          </Tooltip>
        );
        if (!onDelete) {
          return swatch;
        }
        return (
          <ContextMenu key={preset.id}>
            <ContextMenuTrigger render={<div className="flex" />}>{swatch}</ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuItem variant="destructive" onClick={() => onDelete(preset)}>
                <Icon icon={IconTrash} />
                Удалить «{preset.name}»
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        );
      })}
    </fieldset>
  );
}

// An arrowhead on a short line: at its right end ("end") or left ("start").
function ArrowSample({ head, at }: { head: ArrowHead; at: "start" | "end" }) {
  const tip = at === "end" ? 20 : 2;
  const dir = at === "end" ? -1 : 1; // from the tip back along the line
  const back = (d: number) => tip + dir * d;
  const shape = (() => {
    switch (head) {
      case "arrow":
        return (
          <path
            d={`M${back(5)} 1.5 L${tip} 5 L${back(5)} 8.5`}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      case "triangle":
        return <path d={`M${back(6)} 1.5 L${tip} 5 L${back(6)} 8.5 Z`} fill="currentColor" />;
      case "circle":
        return <circle cx={back(3)} cy="5" r="3" fill="currentColor" />;
      case "diamond":
        return (
          <path
            d={`M${tip} 5 L${back(3.5)} 1.5 L${back(7)} 5 L${back(3.5)} 8.5 Z`}
            fill="currentColor"
          />
        );
      default:
        return null;
    }
  })();
  const inset = head === "none" ? 0 : head === "arrow" ? 0.75 : head === "circle" ? 6 : 6.5;
  return (
    // Explicit size: menu items resize bare svgs to icon size.
    <svg
      aria-hidden="true"
      width="22"
      height="10"
      style={{ width: 22, height: 10 }}
      className="shrink-0 text-foreground"
    >
      <line
        x1={at === "start" ? 2 + inset : 2}
        x2={at === "end" ? 20 - inset : 20}
        y1="5"
        y2="5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      {shape}
    </svg>
  );
}

// A small square filled the way the option fills shapes.
function FillSample({ fill }: { fill: FillStyle }) {
  const id = useId();
  const color = "currentColor";
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      style={{ width: 14, height: 14 }}
      className="shrink-0 text-muted-foreground"
    >
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.1" />
          <stop offset="1" stopColor={color} stopOpacity="0.7" />
        </linearGradient>
        <clipPath id={`${id}c`}>
          <rect x="1" y="1" width="12" height="12" rx="2.5" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id}c)`}>
        {fill === "solid" && <rect width="14" height="14" fill={color} opacity="0.55" />}
        {fill === "gradient" && <rect width="14" height="14" fill={`url(#${id}g)`} />}
        {(fill === "hatch" || fill === "crosshatch") && (
          <path
            d="M-2 6 L6 -2 M-2 12 L12 -2 M2 16 L16 2 M8 16 L16 8"
            stroke={color}
            strokeWidth="1"
          />
        )}
        {fill === "crosshatch" && (
          <path
            d="M-2 8 L6 16 M-2 2 L12 16 M2 -2 L16 12 M8 -2 L16 6"
            stroke={color}
            strokeWidth="1"
          />
        )}
        {fill === "dots" &&
          [3.5, 7, 10.5].flatMap((x) =>
            [3.5, 7, 10.5].map((y) => (
              <circle key={`${x}-${y}`} cx={x} cy={y} r="0.9" fill={color} />
            )),
          )}
        {fill === "none" && <path d="M2 12 L12 2" stroke={color} strokeWidth="1" />}
      </g>
      <rect
        x="1"
        y="1"
        width="12"
        height="12"
        rx="2.5"
        fill="none"
        stroke={color}
        strokeWidth="1"
      />
    </svg>
  );
}

// «Тип связи»: the meanings (line-kinds.ts) and «Своя» for any other style.
const KIND_ITEMS: { value: LineKind | "custom"; label: string; short?: string }[] = [
  ...LINE_KINDS.map((kind) => ({ value: kind, label: LINE_KIND_INFO[kind].name })),
  { value: "custom", label: "Своя" },
];

// A kind's sample: its dash, width and heads, as on the sheet.
export function LineKindSample({
  kind,
  width = 26,
}: {
  kind: LineKind | "custom";
  width?: number;
}) {
  if (kind === "custom") return <span className="w-6.5 shrink-0" />;
  const { style } = LINE_KIND_INFO[kind];
  const dash =
    style.strokeStyle === "dashed" ? "4 3" : style.strokeStyle === "dotted" ? "0.1 3" : undefined;
  const y = 5;
  const head = (x: number, dir: 1 | -1, open: boolean) =>
    open ? (
      <path
        d={`M${x - dir * 4} ${y - 3}L${x} ${y}L${x - dir * 4} ${y + 3}`}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    ) : (
      <path
        d={`M${x} ${y}L${x - dir * 4.5} ${y - 3}L${x - dir * 4.5} ${y + 3}Z`}
        fill="currentColor"
      />
    );
  return (
    <svg
      aria-hidden="true"
      width={width}
      height="10"
      style={{ width, height: 10 }}
      className="shrink-0"
    >
      {style.strokeStyle === "double" ? (
        <path
          d={`M2 ${y - 1.5}H${width - 4}M2 ${y + 1.5}H${width - 4}`}
          stroke="currentColor"
          strokeWidth="0.9"
        />
      ) : (
        <path
          d={`M${style.startArrow !== "none" ? 5 : 2} ${y}H${width - 4}`}
          stroke="currentColor"
          strokeWidth={style.strokeWidth >= 2.5 ? 2.6 : 1.3}
          strokeDasharray={dash}
          strokeLinecap={style.strokeStyle === "dotted" ? "round" : "butt"}
        />
      )}
      {head(width - 1, 1, style.endArrow === "arrow")}
      {style.startArrow !== "none" && head(1, -1, false)}
    </svg>
  );
}

function StrokeSample({ dash }: { dash: string }) {
  if (dash === "double") {
    return (
      <svg
        aria-hidden="true"
        width="22"
        height="8"
        style={{ width: 22, height: 8 }}
        className="shrink-0"
      >
        <path d="M2 2.5H20M2 5.5H20" stroke="currentColor" strokeWidth="1.1" />
      </svg>
    );
  }
  return (
    // Explicit size: toggles resize bare svgs to a 16px square.
    <svg
      aria-hidden="true"
      width="22"
      height="8"
      style={{ width: 22, height: 8 }}
      className="shrink-0"
    >
      <line
        x1="2"
        y1="4"
        x2="20"
        y2="4"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeDasharray={dash || undefined}
      />
    </svg>
  );
}

// A foldable section: a small heading (with an optional note or action on the
// right) and its controls.
function CalloutSection({ callout, disabled }: { callout: CalloutPanel; disabled: boolean }) {
  const { settings, target, onChange } = callout;
  return (
    <>
      <Section title="Выноска" aside={CALLOUT_INFO[settings.kind].name}>
        <div className="grid grid-cols-2 gap-1">
          {CALLOUT_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={settings.kind === kind}
              disabled={disabled}
              onClick={() => onChange({ kind })}
              className="flex h-8 items-center gap-1.5 rounded-md border px-2 text-left text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 aria-pressed:border-ring aria-pressed:ring-2 aria-pressed:ring-ring/20"
              style={{ background: CALLOUT_INFO[kind].fill }}
            >
              <span
                className="h-4 w-0.75 shrink-0 rounded-full"
                style={{ background: CALLOUT_INFO[kind].accent }}
              />
              <span className="truncate" style={{ color: CALLOUT_INFO[kind].text }}>
                {CALLOUT_INFO[kind].name}
              </span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="w-18 shrink-0 text-muted-foreground text-xs">Вид</span>
          <Segmented
            label="Выноска или сноска"
            className="min-w-0 flex-1"
            value={[settings.footnote ? "footnote" : "callout"]}
            disabled={disabled}
            onChange={([next]) => next && onChange({ footnote: next === "footnote" })}
            items={[
              {
                value: "callout",
                label: "Выноска с линией к блоку",
                content: <span className="text-xs">Выноска</span>,
              },
              {
                value: "footnote",
                label: "Сноска: буква на блоке, текст — где лежит",
                content: <span className="text-xs">Сноска</span>,
              },
            ]}
          />
        </div>
        <SwitchRow
          label="Печать и экспорт в PNG"
          checked={calloutPrinted(settings)}
          disabled={disabled}
          onChange={(print) => onChange({ print })}
        />
        <span className="text-[11.5px] text-muted-foreground leading-snug">
          Открытый вопрос по умолчанию не печатается. Двойной щелчок — правка текста.
        </span>
      </Section>
      {target && (
        <Section title="Блок">
          <div className="flex h-8 items-center gap-2 rounded-lg border bg-card px-2">
            <button
              type="button"
              className="min-w-0 flex-1 truncate text-left text-[13px] hover:underline"
              onClick={() => callout.onShowTarget(target.id)}
            >
              {target.name}
            </button>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Отвязать"
                    disabled={disabled}
                    onClick={() => onChange({ target: null })}
                  />
                }
              >
                <Icon icon={IconX} />
              </TooltipTrigger>
              <TooltipContent>Отвязать от блока</TooltipContent>
            </Tooltip>
          </div>
          <span className="text-[11.5px] text-muted-foreground leading-snug">
            Выноска двигается вместе с блоком и пропадает, если блок удалить.
          </span>
        </Section>
      )}
    </>
  );
}

function FlowStepSection({ step, disabled }: { step: FlowStepPanel; disabled: boolean }) {
  return (
    <Section title="Шаг" aside={FLOW_INFO[step.kind].name}>
      <div className="grid grid-cols-4 gap-1">
        {FLOW_KINDS.map((kind) => (
          <Tooltip key={kind}>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={FLOW_INFO[kind].name}
                  aria-pressed={step.kind === kind}
                  disabled={disabled}
                  onClick={() => step.onKind(kind)}
                  className="flex h-9 items-center justify-center rounded-md border bg-card outline-none focus-visible:ring-2 focus-visible:ring-ring/50 aria-pressed:border-ring aria-pressed:ring-2 aria-pressed:ring-ring/20"
                />
              }
            >
              <ShapeGlyph id={kind} width={30} height={20} />
            </TooltipTrigger>
            <TooltipContent>{FLOW_INFO[kind].name}</TooltipContent>
          </Tooltip>
        ))}
      </div>
      {step.lanes.length > 0 && (
        <ChoiceSelect
          label="Дорожка"
          showLabel
          items={[
            ...(step.lane === null ? [{ value: "none", label: "Вне дорожек" }] : []),
            ...step.lanes.map((title, i) => ({ value: String(i), label: title })),
          ]}
          value={step.lane === null ? "none" : String(step.lane)}
          disabled={disabled}
          onChange={(value) => value !== "none" && step.onLane(Number(value))}
        />
      )}
      <span className="text-[11.5px] text-muted-foreground leading-snug">
        Ответственного ставят в «Экземпляры и метки» ниже. Выход из решения подписывается «да»,
        затем «нет».
      </span>
    </Section>
  );
}

function TableSections({ table, disabled }: { table: TablePanel; disabled: boolean }) {
  const { settings } = table;
  const [open, setOpen] = useState<string | null>(null);
  const column = settings.columns.find((candidate) => candidate.id === open);
  const shown = visibleColumns(settings).columns.length;
  const targets = table.targets.flatMap((target) =>
    target.columns.map((other) => ({
      value: `${target.id}|${other.id}`,
      label: `${target.name}.${other.name}`,
    })),
  );
  return (
    <>
      <Section title="Таблица">
        <TextField
          label="Имя"
          value={settings.name}
          mono
          disabled={disabled}
          onCommit={(name) => table.onChange({ name })}
        />
        <TextField
          label="Схема"
          value={settings.schema ?? ""}
          placeholder="Например, dm"
          mono
          disabled={disabled}
          onCommit={(schema) => table.onChange({ schema })}
        />
        <SwitchRow
          label="Свернуть до заголовка"
          checked={!!settings.collapsed}
          disabled={disabled}
          onChange={(collapsed) => table.onChange({ collapsed })}
        />
        {!settings.collapsed && settings.columns.length > 1 && (
          <div className="flex items-center gap-2">
            <span className="w-18 shrink-0 text-muted-foreground text-xs">Видно</span>
            <Stepper
              label="Сколько колонок видно"
              className="min-w-0 flex-1"
              value={settings.shown ?? DEFAULT_SHOWN}
              min={1}
              max={Math.max(1, settings.columns.length)}
              disabled={disabled}
              onChange={(value) => table.onChange({ shown: value })}
            />
          </div>
        )}
      </Section>
      <Section title="Колонки" aside={`${shown} из ${settings.columns.length}`}>
        <div className="flex flex-col gap-1">
          {settings.columns.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-expanded={item.id === open}
              onClick={() => setOpen(item.id === open ? null : item.id)}
              className="flex h-7 items-center gap-1.5 rounded-md border bg-card px-2 text-left font-mono text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 aria-expanded:border-ring aria-expanded:ring-2 aria-expanded:ring-ring/20"
            >
              <span className={cn("min-w-0 flex-1 truncate", item.pk && "font-bold")}>
                {item.name || "—"}
              </span>
              {item.pk && (
                <span className="rounded-[3px] bg-[#fcf3d2] px-1 font-semibold text-[#7a5a00] text-[9.5px]">
                  PK
                </span>
              )}
              {item.fk && (
                <span className="rounded-[3px] bg-[#e6eefb] px-1 font-semibold text-[#1e3a6e] text-[9.5px]">
                  FK
                </span>
              )}
              <span className="shrink-0 text-[11px] text-muted-foreground">{item.type}</span>
            </button>
          ))}
          <Button
            variant="outline"
            className="w-full border-dashed"
            disabled={disabled}
            onClick={table.onAddColumn}
          >
            <Icon icon={IconPlus} data-icon="inline-start" />
            Колонка
          </Button>
        </div>
      </Section>
      {column && (
        <Section title="Колонка" aside={column.name}>
          <TextField
            key={`${column.id}-name`}
            label="Имя"
            value={column.name}
            mono
            disabled={disabled}
            onCommit={(name) => table.onColumn(column.id, { name })}
          />
          <TextField
            key={`${column.id}-type`}
            label="Тип"
            value={column.type}
            placeholder="bigint"
            mono
            disabled={disabled}
            onCommit={(type) => table.onColumn(column.id, { type })}
          />
          <SwitchRow
            label="Первичный ключ (PK)"
            checked={!!column.pk}
            disabled={disabled}
            onChange={(pk) => table.onColumn(column.id, { pk })}
          />
          <ChoiceSelect
            label="Ссылается на (FK)"
            showLabel
            items={
              [{ value: "none", label: "Нет" }, ...targets] as { value: string; label: string }[]
            }
            value={column.fk ? `${column.fk.table}|${column.fk.column}` : ("none" as string)}
            disabled={disabled}
            onChange={(value) => {
              const [target, other] = value.split("|");
              table.onColumn(column.id, {
                fk: value === "none" || !target || !other ? null : { table: target, column: other },
              });
            }}
          />
          <div className="flex gap-1">
            <Button
              variant="outline"
              size="icon"
              aria-label="Выше"
              disabled={disabled || settings.columns[0]?.id === column.id}
              onClick={() => table.onMoveColumn(column.id, -1)}
            >
              <Icon icon={IconArrowUp} />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Ниже"
              disabled={disabled || settings.columns.at(-1)?.id === column.id}
              onClick={() => table.onMoveColumn(column.id, 1)}
            >
              <Icon icon={IconArrowDown} />
            </Button>
            <Button
              variant="outline"
              className="flex-1"
              disabled={disabled}
              onClick={() => {
                table.onRemoveColumn(column.id);
                setOpen(null);
              }}
            >
              <Icon icon={IconTrash} data-icon="inline-start" />
              Удалить
            </Button>
          </div>
        </Section>
      )}
      <Section title="Связи" aside={`${table.relations.length}`}>
        {table.relations.length === 0 ? (
          <span className="text-[11.5px] text-muted-foreground leading-snug">
            Связь появляется, когда колонка ссылается на колонку другой таблицы (FK).
          </span>
        ) : (
          <div className="flex flex-col gap-1">
            {table.relations.map((relation) => {
              const from = settings.columns.find((item) => item.id === relation.column);
              return (
                <div
                  key={relation.column}
                  data-selected={relation.column === table.selected || undefined}
                  className="flex h-7 items-center gap-1.5 rounded-md border bg-card px-2 font-mono text-[12px] data-selected:border-ring data-selected:ring-2 data-selected:ring-ring/20"
                >
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    onClick={() =>
                      table.onSelectRelation(
                        relation.column === table.selected ? null : relation.column,
                      )
                    }
                  >
                    <span className="truncate">{from?.name}</span>
                    <span className="text-muted-foreground">→</span>
                    <span className="truncate">{relation.target.name}</span>
                  </button>
                  <button
                    type="button"
                    className="shrink-0 text-[10.5px] text-muted-foreground hover:text-foreground"
                    onClick={() => table.onShowTable(relation.target.id)}
                  >
                    N:1
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {table.onLayout && (
          <Button variant="outline" className="w-full" disabled={disabled} onClick={table.onLayout}>
            <Icon icon={IconLayoutDistributeHorizontal} data-icon="inline-start" />
            Разложить по связям
          </Button>
        )}
      </Section>
    </>
  );
}

// A one-line field written when it loses focus or on Enter.
export function TextField({
  label,
  value,
  placeholder,
  mono = false,
  disabled,
  onCommit,
}: {
  label: string;
  value: string;
  placeholder?: string;
  mono?: boolean;
  disabled: boolean;
  onCommit(value: string): void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <div className="flex items-center gap-2">
      <span className="w-18 shrink-0 text-muted-foreground text-xs">{label}</span>
      <Input
        aria-label={label}
        className={cn("min-w-0 flex-1", mono && "font-mono text-[13px]")}
        value={draft}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => draft !== value && onCommit(draft)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </div>
  );
}

function RefSection({ field, disabled }: { field: RefPanel; disabled: boolean }) {
  const { block } = field;
  return (
    <Section title="Ссылка на блок">
      <div className="flex h-8 items-center gap-2 rounded-lg border bg-card px-2">
        <Icon icon={IconLink} className="size-3.5 shrink-0 text-muted-foreground" />
        {block ? (
          <button
            type="button"
            className="min-w-0 flex-1 truncate text-left text-[13px] hover:underline"
            onClick={() => field.onShow(block.id)}
          >
            {block.name}
          </button>
        ) : (
          <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">
            Блок удалён
          </span>
        )}
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Отвязать от блока"
                disabled={disabled}
                onClick={field.onUnlink}
              />
            }
          >
            <Icon icon={IconUnlink} />
          </TooltipTrigger>
          <TooltipContent>Отвязать: оставить имя и иконки своими</TooltipContent>
        </Tooltip>
      </div>
      <span className="text-[11.5px] text-muted-foreground leading-snug">
        Имя, форма и иконки берутся из блока и меняются вместе с ним. Двойной щелчок правит исходный
        блок.
      </span>
    </Section>
  );
}

function LanesSection({ lanes, disabled }: { lanes: LanesPanel; disabled: boolean }) {
  const { settings, selected } = lanes;
  const current = selected !== null ? settings.items[selected] : undefined;
  return (
    <>
      <Section title="Дорожки" aside={`${settings.items.length}`}>
        <div className="flex items-center gap-2">
          <span className="w-18 shrink-0 text-muted-foreground text-xs">Направление</span>
          <Segmented
            label="Направление дорожек"
            className="min-w-0 flex-1"
            value={[settings.vertical ? "columns" : "rows"]}
            disabled={disabled}
            onChange={([next]) => next && lanes.onVertical(next === "columns")}
            items={[
              {
                value: "rows",
                label: "Горизонтальные",
                content: <span className="text-xs">Строки</span>,
              },
              {
                value: "columns",
                label: "Вертикальные",
                content: <span className="text-xs">Столбцы</span>,
              },
            ]}
          />
        </div>
        <div className="flex flex-col gap-1">
          {settings.items.map((lane, index) => (
            <div
              key={lane.id}
              data-selected={index === selected || undefined}
              className="group flex h-8 items-center gap-1 rounded-md border bg-card pr-0.5 pl-2 data-selected:border-ring data-selected:ring-2 data-selected:ring-ring/20"
            >
              <button
                type="button"
                className="min-w-0 flex-1 truncate text-left text-[13px]"
                onClick={() => lanes.onSelect(index === selected ? null : index)}
              >
                {lane.title || `Дорожка ${index + 1}`}
              </button>
              <span className="font-mono text-[11px] text-muted-foreground">
                {lanes.counts[index] ?? 0}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Выше"
                disabled={disabled || index === 0}
                onClick={() => lanes.onMove(index, -1)}
              >
                <Icon icon={IconArrowUp} />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Ниже"
                disabled={disabled || index === settings.items.length - 1}
                onClick={() => lanes.onMove(index, 1)}
              >
                <Icon icon={IconArrowDown} />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Удалить дорожку"
                disabled={disabled || settings.items.length <= 1}
                onClick={() => lanes.onRemove(index)}
              >
                <Icon icon={IconX} />
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            className="w-full border-dashed"
            disabled={disabled}
            onClick={lanes.onAdd}
          >
            <Icon icon={IconPlus} data-icon="inline-start" />
            Добавить дорожку
          </Button>
        </div>
        <span className="text-[11.5px] text-muted-foreground leading-snug">
          Блок принадлежит дорожке, в которой лежит его центр, и двигается вместе с ней. Высоту
          дорожки тянут за нижний край.
        </span>
      </Section>
      {current && selected !== null && (
        <Section title="Дорожка" aside={`${selected + 1} из ${settings.items.length}`}>
          <LaneFields
            key={current.id}
            title={current.title}
            subtitle={current.subtitle ?? ""}
            disabled={disabled}
            onChange={(patch) => lanes.onChange(selected, patch)}
          />
        </Section>
      )}
    </>
  );
}

function LaneFields({
  title,
  subtitle,
  disabled,
  onChange,
}: {
  title: string;
  subtitle: string;
  disabled: boolean;
  onChange(patch: { title?: string; subtitle?: string }): void;
}) {
  const [draft, setDraft] = useState({ title, subtitle });
  useEffect(() => setDraft({ title, subtitle }), [title, subtitle]);
  const field = (key: "title" | "subtitle", label: string, placeholder: string) => (
    <div className="flex items-center gap-2">
      <span className="w-18 shrink-0 text-muted-foreground text-xs">{label}</span>
      <Input
        aria-label={label}
        className="min-w-0 flex-1"
        value={draft[key]}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
        onBlur={() =>
          draft[key] !== (key === "title" ? title : subtitle) && onChange({ [key]: draft[key] })
        }
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </div>
  );
  return (
    <>
      {field("title", "Название", "Например, ETL")}
      {field("subtitle", "Владелец", "Необязательно")}
    </>
  );
}

function ZoneSection({ zone, disabled }: { zone: ZonePanel; disabled: boolean }) {
  const { settings, onChange } = zone;
  const [name, setName] = useState(zone.name);
  useEffect(() => setName(zone.name), [zone.name]);
  return (
    <Section title="Зона безопасности" aside={ZONE_INFO[settings.kind].short}>
      <div className="grid grid-cols-3 gap-1">
        {ZONE_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            aria-pressed={settings.kind === kind}
            disabled={disabled}
            onClick={() => onChange({ kind })}
            className="flex h-8 items-center justify-center rounded-md border border-dashed px-1 text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 aria-pressed:border-solid aria-pressed:ring-2 aria-pressed:ring-ring/30"
            style={{
              background: ZONE_INFO[kind].fill,
              borderColor: ZONE_INFO[kind].border,
              color: ZONE_INFO[kind].text,
            }}
          >
            <span className="truncate">{ZONE_INFO[kind].short}</span>
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <span className="w-18 shrink-0 text-muted-foreground text-xs">Название</span>
        <Input
          aria-label="Название зоны"
          className="min-w-0 flex-1"
          value={name}
          disabled={disabled}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => name !== zone.name && onChange({ name })}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      </div>
      <SwitchRow
        label="Замки на пересечениях"
        checked={settings.locks !== false}
        disabled={disabled}
        onChange={(locks) => onChange({ locks })}
      />
      <span className="text-[11.5px] text-muted-foreground leading-snug">
        Где связь пересекает границу, на ней замок с протоколом из подписи или порта (TLS, mTLS).
        Пересекают границу: {zone.crossings}.
      </span>
      <div className="flex flex-col gap-1">
        <span className="text-muted-foreground text-xs">
          Что внутри{zone.inside.length > 0 && ` · ${zone.inside.length}`}
        </span>
        {zone.inside.length === 0 ? (
          <span className="text-[11.5px] text-muted-foreground">
            Пусто: блок внутри, если внутри его центр.
          </span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {zone.inside.slice(0, 12).map((block) => (
              <button
                key={block.id}
                type="button"
                className="max-w-full truncate rounded-md border bg-card px-1.5 py-0.5 text-[12px] hover:bg-muted"
                onClick={() => zone.onShow([block.id])}
              >
                {block.name}
              </button>
            ))}
            {zone.inside.length > 12 && (
              <span className="px-1 text-[12px] text-muted-foreground">
                ещё {zone.inside.length - 12}
              </span>
            )}
          </div>
        )}
      </div>
    </Section>
  );
}

function SheetLinkField({ field, disabled }: { field: SheetLinkPanel; disabled: boolean }) {
  const current = field.value?.frame ?? "none";
  const known = field.sheets.some((sheet) => sheet.frameId === current);
  return (
    <>
      <div className="flex items-center gap-2">
        <span className="w-18 shrink-0 text-muted-foreground text-xs">
          {field.line ? "Переход" : "Ссылка"}
        </span>
        <ChoiceSelect
          label={field.line ? "Переход на лист" : "Ссылка на лист"}
          className="min-w-0 flex-1"
          items={[
            { value: "none", label: "Нет" },
            ...(current !== "none" && !known ? [{ value: current, label: "Лист удалён" }] : []),
            ...field.sheets.map((sheet) => ({
              value: sheet.frameId,
              label: `Лист ${sheet.n} · ${sheet.name}`,
            })),
          ]}
          value={current}
          disabled={disabled}
          onChange={(frameId) => field.onChange(frameId === "none" ? null : { frameId })}
        />
      </div>
      {field.line && field.value && (
        <div className="flex items-center gap-2">
          <span className="w-18 shrink-0 text-muted-foreground text-xs">Конец</span>
          <Segmented
            label="Конец линии с переходом"
            className="min-w-0 flex-1"
            value={[field.value.end ?? "end"]}
            disabled={disabled}
            onChange={([end]) =>
              end &&
              field.value &&
              field.onChange({ frameId: field.value.frame, end: end as "start" | "end" })
            }
            items={[
              {
                value: "start",
                label: "«Из листа» на входе",
                content: <span className="text-xs">Вход</span>,
              },
              {
                value: "end",
                label: "«На лист» на выходе",
                content: <span className="text-xs">Выход</span>,
              },
            ]}
          />
        </div>
      )}
    </>
  );
}

function StepField({ field, disabled }: { field: StepPanel; disabled: boolean }) {
  return (
    <div className="flex items-center gap-1.5">
      <div className="min-w-0 flex-1">
        <CommitInput
          label="Номер шага"
          value={field.value ?? ""}
          placeholder="—"
          disabled={disabled}
          onCommit={(step) => field.onChange(step)}
        />
      </div>
      {!field.value && (
        <Button variant="outline" disabled={disabled} onClick={() => field.onChange(field.next)}>
          {field.next}
        </Button>
      )}
    </div>
  );
}

function StepsSection({ list, disabled }: { list: StepsPanel; disabled: boolean }) {
  return (
    <Section title="Описание шагов" aside={`${list.rows.length}`}>
      {list.rows.map((row) => (
        <StepText key={row.step} row={row} disabled={disabled} onChange={list.onChange} />
      ))}
      {list.rows.length === 0 && (
        <span className="text-[12px] text-muted-foreground">
          Поставьте номера шагов на линиях и блоках фрейма — они соберутся здесь.
        </span>
      )}
    </Section>
  );
}

function StepText({
  row,
  disabled,
  onChange,
}: {
  row: { step: string; text: string };
  disabled: boolean;
  onChange(step: string, text: string): void;
}) {
  const [draft, setDraft] = useState(row.text);
  useEffect(() => setDraft(row.text), [row.text]);
  return (
    <div className="flex items-start gap-2">
      <span className="mt-1.5 flex h-5.5 min-w-5.5 shrink-0 items-center justify-center rounded-full bg-foreground px-1.5 font-bold text-[11px] text-background">
        {row.step}
      </span>
      <Textarea
        aria-label={`Шаг ${row.step}`}
        value={draft}
        rows={2}
        disabled={disabled}
        placeholder="Что происходит на этом шаге"
        className="min-h-14 text-[12.5px]"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => draft.trim() !== row.text && onChange(row.step, draft)}
      />
    </div>
  );
}

function StampSection({ stamp, disabled }: { stamp: StampPanel; disabled: boolean }) {
  const { fields, values, onChange } = stamp;
  const id = useId();
  return (
    <Section
      title="Штамп"
      aside={values.sheet ? `лист ${values.sheet.n} из ${values.sheet.of}` : undefined}
    >
      <div className="flex items-center gap-2">
        <span className="w-18 shrink-0 text-muted-foreground text-xs">Вид</span>
        <Segmented
          label="Вид штампа"
          className="min-w-0 flex-1"
          value={[fields.line ? "line" : "full"]}
          disabled={disabled}
          onChange={([next]) => next && onChange({ line: next === "line" })}
          items={[
            {
              value: "full",
              label: "Полный — в правом нижнем углу",
              content: <span className="text-xs">Полный</span>,
            },
            {
              value: "line",
              label: "Строка — для узких фреймов и слайдов",
              content: <span className="text-xs">Строка</span>,
            },
          ]}
        />
      </div>
      <CommitInput
        label="Схема"
        value={fields.title ?? ""}
        placeholder={values.title || "Название фрейма"}
        disabled={disabled}
        onCommit={(title) => onChange({ title })}
      />
      <CommitInput
        label="Проект"
        value={fields.project ?? ""}
        placeholder={values.project || "Проект"}
        disabled={disabled}
        onCommit={(project) => onChange({ project })}
      />
      <CommitInput
        label="Версия"
        value={fields.version ?? ""}
        placeholder="1.0"
        disabled={disabled}
        onCommit={(version) => onChange({ version })}
      />
      <div className="flex items-center gap-2">
        <span className="w-18 shrink-0 text-muted-foreground text-xs">Статус</span>
        <ChoiceSelect
          label="Статус"
          className="min-w-0 flex-1"
          items={[
            { value: "none", label: "Нет" },
            ...STAMP_STATUSES.map((status) => ({
              value: status,
              label: STAMP_STATUS_INFO[status].name,
            })),
          ]}
          value={fields.status ?? "none"}
          disabled={disabled}
          onChange={(status) => onChange({ status: status === "none" ? undefined : status })}
        />
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="w-18 shrink-0 text-muted-foreground text-xs">
          Дата
        </label>
        <Input
          id={id}
          type="date"
          value={fields.date ?? ""}
          disabled={disabled}
          className="min-w-0 flex-1 text-[12.5px]"
          onChange={(event) => onChange({ date: event.target.value || undefined })}
        />
      </div>
      <CommitInput
        label="Автор"
        value={fields.author ?? ""}
        placeholder="М. Комлев"
        disabled={disabled}
        onCommit={(author) => onChange({ author })}
      />
      <CommitInput
        label="Согласовал"
        value={fields.approver ?? ""}
        placeholder="И. Козлова"
        disabled={disabled}
        onCommit={(approver) => onChange({ approver })}
      />
      <span className="text-[11.5px] text-muted-foreground leading-snug">
        Пустые «Схема» и «Проект» берутся из имени фрейма и проекта; номер листа считается по
        фреймам всех страниц.
      </span>
    </Section>
  );
}

function MetaSection({
  meta,
  step,
  link,
  disabled,
}: {
  meta: MetaPanel;
  step?: StepPanel;
  link?: SheetLinkPanel;
  disabled: boolean;
}) {
  const addCallout = meta.onAddCallout;
  const { replicas, badges, members, onChange } = meta;
  const count = replicas?.count ?? 1;
  const used = badgeCount(badges);
  const full = used >= MAX_BADGES;
  const setBadges = (patch: BlockBadges) => {
    const next = { ...badges, ...patch };
    for (const key of Object.keys(next) as (keyof BlockBadges)[]) {
      if (!next[key]) delete next[key];
    }
    onChange({ badges: badgeCount(next) > 0 ? next : null });
  };
  return (
    <Section title="Экземпляры и метки" aside={`${used} из ${MAX_BADGES} меток`}>
      {step && <StepField field={step} disabled={disabled} />}
      {link && <SheetLinkField field={link} disabled={disabled} />}
      <div className="flex items-center gap-2">
        <span className="w-18 shrink-0 text-muted-foreground text-xs">Реплики</span>
        <Stepper
          label="Сколько реплик"
          className="w-24"
          value={count}
          min={1}
          max={MAX_REPLICAS}
          disabled={disabled}
          onChange={(next) =>
            onChange({
              replicas:
                next < 2
                  ? null
                  : {
                      count: next,
                      ...(replicas?.max && replicas.max > next && { max: replicas.max }),
                    },
            })
          }
        />
        {replicas?.max && (
          <>
            <span className="text-muted-foreground text-xs">до</span>
            <Stepper
              label="Сколько реплик самое большее"
              className="w-20"
              value={replicas.max}
              min={count + 1}
              max={MAX_REPLICAS}
              disabled={disabled}
              onChange={(max) => onChange({ replicas: { count, max } })}
            />
          </>
        )}
      </div>
      {replicas && (
        <SwitchRow
          label="Автомасштаб"
          checked={!!replicas.max}
          disabled={disabled}
          onChange={(on) =>
            onChange({ replicas: on ? { count, max: Math.max(count + 1, count * 5) } : { count } })
          }
        />
      )}
      <CommitInput
        label="Версия"
        value={badges?.version ?? ""}
        placeholder="v15"
        disabled={disabled || (full && !badges?.version)}
        onCommit={(version) => setBadges({ version })}
      />
      <CommitInput
        label="Окружение"
        value={badges?.env ?? ""}
        placeholder="PROD"
        disabled={disabled || (full && !badges?.env)}
        onCommit={(env) => setBadges({ env })}
      />
      <SwitchRow
        label="Критичный"
        checked={!!badges?.critical}
        disabled={disabled || (full && !badges?.critical)}
        onChange={(on) => setBadges({ critical: on ? true : undefined })}
      />
      <div className="flex items-center gap-2">
        <span className="w-18 shrink-0 text-muted-foreground text-xs">Владелец</span>
        <ChoiceSelect
          label="Владелец"
          className="min-w-0 flex-1"
          items={[
            { value: "none", label: "Нет" },
            ...members.map((member) => ({ value: member.id, label: member.name })),
          ]}
          value={badges?.owner?.id ?? "none"}
          disabled={disabled || (full && !badges?.owner)}
          onChange={(id) => {
            const member = members.find((candidate) => candidate.id === id);
            setBadges({ owner: member ? { id: member.id, name: member.name } : undefined });
          }}
        />
      </div>
      <span className="text-[11.5px] text-muted-foreground leading-snug">
        Реплики — стопка и счётчик на блоке; метки — на верхнем крае, не больше трёх.
      </span>
      {addCallout && (
        <Button variant="outline" className="mt-1 w-full" disabled={disabled} onClick={addCallout}>
          <Icon icon={IconMessage2} data-icon="inline-start" />
          Добавить выноску
        </Button>
      )}
    </Section>
  );
}

const SIDE_ITEMS: { value: Side; label: string; content: string }[] = [
  { value: "top", label: "Сверху", content: "↑" },
  { value: "right", label: "Справа", content: "→" },
  { value: "bottom", label: "Снизу", content: "↓" },
  { value: "left", label: "Слева", content: "←" },
];

// A text field that writes when left or on Enter (Esc puts it back).
function CommitInput({
  label,
  value,
  prefix,
  placeholder,
  disabled,
  onCommit,
}: {
  label: string;
  value: string;
  prefix?: string;
  placeholder?: string;
  disabled: boolean;
  onCommit(value: string): void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => draft.trim() !== value && onCommit(draft.trim());
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="w-18 shrink-0 text-muted-foreground text-xs">
        {label}
      </label>
      <div className="relative min-w-0 flex-1">
        {prefix && (
          <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 font-mono text-[12.5px] text-muted-foreground">
            {prefix}
          </span>
        )}
        <Input
          id={id}
          value={draft}
          maxLength={24}
          placeholder={placeholder}
          disabled={disabled}
          className={cn("font-mono text-[12.5px]", prefix && "pl-5")}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
              event.currentTarget.blur();
            } else if (event.key === "Escape") {
              setDraft(value);
              event.currentTarget.blur();
            }
          }}
        />
      </div>
    </div>
  );
}

function PortSection({ port: panel, disabled }: { port: PortPanel; disabled: boolean }) {
  const { port, onChange } = panel;
  return (
    <Section title="Порт" aside={port.number ? `:${port.number}` : undefined}>
      <CommitInput
        label="Номер"
        value={port.number ?? ""}
        prefix=":"
        placeholder="5432"
        disabled={disabled}
        onCommit={(number) => onChange({ number: number.replace(/^:/, "") || undefined })}
      />
      <CommitInput
        label="Протокол"
        value={port.protocol ?? ""}
        placeholder="PostgreSQL"
        disabled={disabled}
        onCommit={(protocol) => onChange({ protocol: protocol || undefined })}
      />
      <div className="flex items-center gap-2">
        <span className="w-18 shrink-0 text-muted-foreground text-xs">Сторона</span>
        <Segmented
          label="Сторона порта"
          className="min-w-0 flex-1"
          value={[port.side]}
          disabled={disabled}
          onChange={([next]) => next && onChange({ side: next as Side })}
          items={SIDE_ITEMS}
        />
      </div>
      <div className="mt-1 flex flex-col gap-1">
        <span className="text-[11px] text-muted-foreground">Связи · {port.lines.length}</span>
        {port.lines.map((line) => (
          <span key={line} className="truncate text-[12.5px]">
            {line}
          </span>
        ))}
      </div>
      <Button
        variant="outline"
        className="mt-1 w-full"
        disabled={disabled}
        onClick={panel.onDelete}
      >
        Удалить порт
      </Button>
      <span className="text-[11.5px] text-muted-foreground leading-snug">
        Свободный порт — белый кружок. Связь липнет к порту, протокол становится её подписью.
      </span>
    </Section>
  );
}

function LegendSections({ legend, disabled }: { legend: LegendPanel; disabled: boolean }) {
  const { settings, onChange } = legend;
  const auto = !settings.rows;
  const rows = settings.rows ?? legend.rows;
  const hidden = new Set(settings.hidden ?? []);
  const shown = rows.filter((row) => !hidden.has(row.key)).length;
  const base = useId();
  return (
    <Section title="Легенда" aside={`${shown} ${plural(shown, ["строка", "строки", "строк"])}`}>
      <SwitchRow
        label="Собирать автоматически"
        hint="из линий и элементов на фрейме"
        checked={auto}
        disabled={disabled}
        onChange={(on) => onChange({ auto: on })}
      />
      <div className="-mx-1 flex flex-col">
        {rows.map((row, index) => (
          <label
            key={row.key}
            htmlFor={`${base}-${index}`}
            className="flex h-7 cursor-pointer items-center gap-2 rounded-md px-1 text-[13px] hover:bg-accent/60"
          >
            <Checkbox
              id={`${base}-${index}`}
              checked={!hidden.has(row.key)}
              disabled={disabled}
              onCheckedChange={(on) =>
                onChange({
                  hidden: on ? [...hidden].filter((key) => key !== row.key) : [...hidden, row.key],
                })
              }
            />
            {row.swatch.kind === "port" ? (
              <span className="flex w-4.5 shrink-0 justify-center">
                <span className="size-2.5 rounded-full bg-[#57504b]" />
              </span>
            ) : row.swatch.kind === "line" ? (
              <span className="text-[#57504b]">
                <LineKindSample kind={row.swatch.line} width={24} />
              </span>
            ) : (
              <span
                className="h-3 w-4.5 shrink-0 rounded-[2px] border"
                style={{ background: row.swatch.fill, borderColor: row.swatch.stroke }}
              />
            )}
            <span className="min-w-0 flex-1 truncate">{row.label}</span>
            <span className="text-muted-foreground text-xs tabular-nums">{row.count}</span>
          </label>
        ))}
        {rows.length === 0 && (
          <span className="px-1 py-1 text-[12px] text-muted-foreground">
            На фрейме пока нечего показать
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="w-14 shrink-0 text-muted-foreground text-xs">Вид</span>
        <Segmented
          label="Вид легенды"
          className="min-w-0 flex-1"
          value={[settings.narrow ? "narrow" : "wide"]}
          disabled={disabled}
          onChange={([next]) => next && onChange({ narrow: next === "narrow" })}
          items={[
            {
              value: "wide",
              label: "Полная — внизу листа",
              content: <span className="text-xs">Полная</span>,
            },
            {
              value: "narrow",
              label: "Компактная — сбоку листа",
              content: <span className="text-xs">Компактная</span>,
            },
          ]}
        />
      </div>
      <span className="text-[11.5px] text-muted-foreground leading-snug">
        Добавили на фрейм новый стиль линии — строка появится в легенде сама.
      </span>
    </Section>
  );
}

const STICKER_SIZE_ITEMS: { value: StickerSize; label: string; short: string }[] = [
  { value: "s", label: "Маленький · 160 × 120", short: "S" },
  { value: "m", label: "Средний · 206 × 172", short: "M" },
  { value: "l", label: "Крупный · 280 × 220", short: "L" },
  { value: "auto", label: "По тексту: высота растёт с текстом", short: "Авто" },
];

function StickerSections({ sticker, disabled }: { sticker: StickerPanel; disabled: boolean }) {
  const { note, attachedTo, onChange } = sticker;
  const row = (label: string, control: ReactNode) => (
    <div className="flex items-center gap-2">
      <span className="w-14 shrink-0 text-muted-foreground text-xs">{label}</span>
      <div className="min-w-0 flex-1">{control}</div>
    </div>
  );
  return (
    <>
      <Section title="Стикер" aside={STICKER_TONES[note.color].name}>
        <div className="flex flex-wrap gap-1 pb-1">
          {STICKER_COLORS.map((color) => (
            <Tooltip key={color}>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label={STICKER_TONES[color].name}
                    aria-pressed={note.color === color}
                    disabled={disabled}
                    onClick={() => onChange({ color })}
                    className="size-6 rounded-md border border-[rgb(40_33_29/.15)] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 aria-pressed:shadow-[0_0_0_1.5px_var(--sidebar),0_0_0_3px_var(--ring)]"
                    style={{ background: STICKER_TONES[color].fill }}
                  />
                }
              />
              <TooltipContent>{STICKER_TONES[color].name}</TooltipContent>
            </Tooltip>
          ))}
        </div>
        {row(
          "Размер",
          <Segmented
            label="Размер стикера"
            value={[note.size]}
            disabled={disabled}
            onChange={([next]) => next && onChange({ size: next as StickerSize })}
            items={STICKER_SIZE_ITEMS.map((item) => ({
              value: item.value,
              label: item.label,
              content: <span className="text-xs">{item.short}</span>,
            }))}
          />,
        )}
        {row(
          "Текст",
          <Segmented
            label="Размер текста"
            value={[note.large ? "large" : "normal"]}
            disabled={disabled}
            onChange={([next]) => next && onChange({ large: next === "large" || undefined })}
            items={[
              {
                value: "normal",
                label: "Обычный · 13,5 px",
                content: <span className="text-xs">Обычный</span>,
              },
              {
                value: "large",
                label: "Крупный · 17 px",
                content: <span className="text-xs">Крупный</span>,
              },
            ]}
          />,
        )}
      </Section>
      {attachedTo && (
        <Section title="Привязка">
          <div className="flex h-8 items-center gap-2 rounded-lg border bg-card px-2">
            <span
              aria-hidden
              className="size-2 shrink-0 rounded-full"
              style={{ background: STICKER_TONES[note.color].tie }}
            />
            <button
              type="button"
              className="min-w-0 flex-1 truncate text-left text-[13px] hover:underline"
              onClick={() => sticker.onShowTarget(attachedTo.id)}
            >
              {attachedTo.name}
            </button>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Отвязать"
                    disabled={disabled}
                    onClick={() => onChange({ attached: undefined })}
                  />
                }
              >
                <Icon icon={IconX} />
              </TooltipTrigger>
              <TooltipContent>Отвязать</TooltipContent>
            </Tooltip>
          </div>
          <span className="text-[11.5px] text-muted-foreground leading-snug">
            Стикер двигается вместе с элементом и пропадает, если элемент удалить.
          </span>
        </Section>
      )}
      <Section title="Показ">
        <SwitchRow
          label="Автор и дата"
          checked={!note.hideMeta}
          disabled={disabled}
          onChange={(on) => onChange({ hideMeta: on ? undefined : true })}
        />
        <SwitchRow
          label="Печать и экспорт в PNG"
          checked={!!note.print}
          disabled={disabled}
          onChange={(on) => onChange({ print: on ? true : undefined })}
        />
        <span className="text-[11.5px] text-muted-foreground leading-snug">
          Стикеры — рабочие заметки: по умолчанию не попадают на печать и в PNG.
        </span>
      </Section>
    </>
  );
}

export function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Collapsible defaultOpen className="border-sidebar-border border-t p-3">
      <div className="flex h-5 items-center gap-2">
        <CollapsibleTrigger className="group/section flex min-w-0 flex-1 items-center gap-1 rounded-sm text-left font-semibold text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
          <h3 className="truncate">{title}</h3>
          <Icon
            icon={IconChevronDown}
            className="size-3 text-muted-foreground opacity-0 transition-[opacity,transform] group-hover/section:opacity-100 group-focus-visible/section:opacity-100 group-aria-[expanded=false]/section:-rotate-90 group-aria-[expanded=false]/section:opacity-100"
          />
        </CollapsibleTrigger>
        {typeof aside === "string" ? (
          <span className="truncate text-[11px] text-muted-foreground">{aside}</span>
        ) : (
          aside
        )}
      </div>
      <CollapsibleContent className="flex flex-col gap-1.5 pt-2">{children}</CollapsibleContent>
    </Collapsible>
  );
}

export function FieldLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("text-[11px] text-muted-foreground", className)}>{children}</span>;
}

interface SegmentedItem {
  value: string;
  label: string;
  content: ReactNode;
}

// Options on a muted track; the chosen one is raised. Single choice unless
// `multiple`.
export function Segmented({
  label,
  items,
  value,
  multiple,
  disabled,
  onChange,
  className,
  itemClassName,
}: {
  label: string;
  items: readonly SegmentedItem[];
  value: readonly string[];
  multiple?: boolean;
  disabled: boolean;
  onChange(value: string[]): void;
  className?: string;
  itemClassName?: string;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      spacing={0.5}
      multiple={multiple}
      value={[...value]}
      disabled={disabled}
      onValueChange={(next: string[]) => (multiple || next.length > 0) && onChange(next)}
      className={cn("flex h-8 w-full shrink-0 rounded-lg bg-muted p-0.5", className)}
    >
      {items.map((item) => (
        <Tooltip key={item.value}>
          <TooltipTrigger
            render={
              <ToggleGroupItem
                value={item.value}
                aria-label={item.label}
                className={cn(
                  "h-full min-w-0 flex-1 rounded-md px-0 font-normal text-muted-foreground hover:bg-transparent hover:text-foreground aria-pressed:bg-card aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-control",
                  itemClassName,
                )}
              />
            }
          >
            {item.content}
          </TooltipTrigger>
          <TooltipContent>{item.label}</TooltipContent>
        </Tooltip>
      ))}
    </ToggleGroup>
  );
}

// A number field with up/down buttons. With `steps`, the buttons move through
// those values (a typed value in between is kept).
export function Stepper({
  label,
  value,
  unit,
  min,
  max,
  steps,
  increment = 1,
  decimals = 0,
  icon,
  mixed = false,
  active = false,
  disabled,
  onChange,
  className,
}: {
  label: string;
  value: number;
  unit?: string;
  min: number;
  max: number;
  steps?: readonly number[];
  // Arrow step and shown decimals (1,3 ×).
  increment?: number;
  decimals?: number;
  // A sign before the value.
  icon?: IconType;
  // The selection has different values: «—» until one is set.
  mixed?: boolean;
  // Tied to what is being edited on the canvas: ringed.
  active?: boolean;
  disabled: boolean;
  onChange(value: number): void;
  className?: string;
}) {
  const show = (n: number) => String(Number(n.toFixed(decimals))).replace(".", ",");
  const format = (n: number) => (mixed && n === value ? "—" : show(n));
  const [draft, setDraft] = useState(format(value));
  // biome-ignore lint/correctness/useExhaustiveDependencies: `format` follows `mixed`
  useEffect(() => setDraft(format(value)), [value, mixed]);
  const limits = { min, max, decimals };
  const commit = (next: number) => {
    const clamped = fitNumber(next, limits);
    setDraft(show(clamped));
    if (clamped !== value || mixed) {
      onChange(clamped);
    }
  };
  const step = (direction: 1 | -1) => {
    if (!steps) {
      commit(value + direction * increment);
      return;
    }
    const next =
      direction === 1 ? steps.find((size) => size > value) : steps.findLast((size) => size < value);
    commit(next ?? value);
  };
  const arrow =
    "flex flex-1 items-center justify-center hover:bg-muted hover:text-foreground disabled:pointer-events-none";

  return (
    <div
      className={cn(
        "flex h-8 shrink-0 items-stretch overflow-hidden rounded-lg border border-input bg-background text-[13px] inset-shadow-field focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50",
        active && "border-ring ring-3 ring-ring/18",
        disabled && "opacity-50",
        className,
      )}
    >
      {icon && (
        <span className="flex w-6.5 shrink-0 items-center justify-center text-muted-foreground">
          <Icon icon={icon} className="size-3.5" />
        </span>
      )}
      <input
        aria-label={label}
        inputMode={decimals > 0 ? "decimal" : "numeric"}
        value={draft}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value.replace(/[^\d.,]/g, ""))}
        onBlur={() => (draft === "—" ? undefined : commit(typedNumber(draft, value, limits)))}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commit(typedNumber(draft, value, limits));
          } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            step(event.key === "ArrowUp" ? 1 : -1);
          }
        }}
        className={cn(
          "w-0 min-w-0 flex-1 bg-transparent tabular-nums outline-none",
          icon ? "pl-0" : "pl-2",
        )}
      />
      {unit && (
        <span className="flex items-center pr-1.5 text-muted-foreground text-xs">{unit}</span>
      )}
      <div className="flex w-5 flex-col border-input border-l text-muted-foreground">
        <button
          type="button"
          tabIndex={-1}
          aria-label="Больше"
          disabled={disabled || value >= max}
          onClick={() => step(1)}
          className={cn(arrow, "border-input border-b")}
        >
          <Icon icon={IconChevronUp} className="size-2.5" stroke={2.5} />
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Меньше"
          disabled={disabled || value <= min}
          onClick={() => step(-1)}
          className={arrow}
        >
          <Icon icon={IconChevronDown} className="size-2.5" stroke={2.5} />
        </button>
      </div>
    </div>
  );
}

// A 3×3 grid of positions in a box; the chosen cell is raised. `enabled`
// limits the cells that can be picked.
function PositionGrid({
  label,
  column,
  row,
  marker = "lines",
  disabled,
  enabled,
  onPick,
  name,
}: {
  label: string;
  column: number;
  row: number;
  marker?: "lines" | "block";
  disabled: boolean;
  enabled?(column: number, row: number): boolean;
  onPick(column: number, row: number): void;
  name(column: number, row: number): string;
}) {
  return (
    <fieldset
      aria-label={label}
      className="m-0 grid min-w-0 shrink-0 border-0 grid-cols-[repeat(3,26px)] grid-rows-[repeat(3,22px)] gap-0.5 rounded-lg bg-muted p-0.5"
    >
      {[0, 1, 2].flatMap((cellRow) =>
        [0, 1, 2].map((cellColumn) => {
          const checked = cellColumn === column && cellRow === row;
          const allowed = enabled?.(cellColumn, cellRow) ?? true;
          return (
            <button
              key={`${cellRow}-${cellColumn}`}
              type="button"
              aria-pressed={checked}
              aria-label={name(cellColumn, cellRow)}
              title={allowed ? name(cellColumn, cellRow) : undefined}
              disabled={disabled || !allowed}
              onClick={() => onPick(cellColumn, cellRow)}
              className={cn(
                "group/cell flex items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-default",
                checked ? "bg-card shadow-control" : "enabled:hover:bg-card/60",
              )}
            >
              {checked ? (
                marker === "block" ? (
                  <span className="size-2.5 rounded-[3px] bg-foreground" />
                ) : (
                  <AlignMarker column={cellColumn} />
                )
              ) : (
                <span className="size-0.75 rounded-full bg-muted-foreground opacity-55" />
              )}
            </button>
          );
        }),
      )}
    </fieldset>
  );
}

// Three short text lines aligned like the label (left, centre, right).
function AlignMarker({ column }: { column: number }) {
  const widths = [10, 6, 8];
  return (
    <svg aria-hidden="true" width="12" height="10" className="text-foreground">
      {widths.map((width, index) => {
        const x = column === 0 ? 1 : column === 1 ? (12 - width) / 2 : 11 - width;
        return (
          <line
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed decoration
            key={index}
            x1={x}
            x2={x + width}
            y1={1.5 + index * 3.5}
            y2={1.5 + index * 3.5}
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        );
      })}
    </svg>
  );
}

export function SwitchRow({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled: boolean;
  onChange(checked: boolean): void;
}) {
  const id = useId();
  // With a hint: 32px for one line of each (18 + 14), taller when the hint
  // wraps — a fixed height let it run over the next row.
  return (
    <div className={cn("flex items-center justify-between gap-2", hint ? "min-h-8" : "h-6")}>
      <label htmlFor={id} className="flex min-w-0 flex-col">
        <span className={hint ? "text-[13px] leading-4.5" : "text-muted-foreground text-xs"}>
          {label}
        </span>
        {hint && <span className="text-[11px] text-muted-foreground leading-3.5">{hint}</span>}
      </label>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}

// A slider in one row: label, track, value.
function SliderRow({
  label,
  value,
  unit,
  min,
  max,
  step,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  step: number;
  disabled: boolean;
  onChange(value: number): void;
}) {
  const id = useId();
  return (
    <div className="flex h-6 items-center gap-2.5">
      <span id={id} className="w-18 shrink-0 text-muted-foreground text-xs">
        {label}
      </span>
      <Slider
        aria-labelledby={id}
        className="flex-1"
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onValueChange={(next) => onChange(sliderValue(next))}
      />
      <span className="w-9 shrink-0 text-right text-xs tabular-nums">
        {value} {unit}
      </span>
    </div>
  );
}

export function ChoiceSelect<
  T extends string,
  I extends { value: T; label: string; short?: string },
>({
  label,
  showLabel = false,
  items,
  value,
  disabled,
  onChange,
  renderIcon,
  className,
}: {
  label: string;
  showLabel?: boolean;
  items: I[];
  value: T;
  disabled: boolean;
  onChange(value: T): void;
  // A sample before each option (and on the button).
  renderIcon?(value: T): ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      {showLabel && (
        <span id={id} className="text-[11px] text-muted-foreground">
          {label}
        </span>
      )}
      <Select
        items={items}
        value={value}
        disabled={disabled}
        onValueChange={(next) => next && onChange(next as T)}
      >
        <SelectTrigger
          aria-label={showLabel ? undefined : label}
          aria-labelledby={showLabel ? id : undefined}
          className="w-full gap-1 pr-1 pl-2 text-[12.5px] [&_.tabler-icon]:size-3.5"
        >
          {/* Russian labels can be long for the narrow panel: a short form
              when there is one, truncated otherwise. */}
          <SelectValue className="flex min-w-0 items-center gap-1.5">
            {(current: T) => {
              const item = items.find((candidate) => candidate.value === current);
              return (
                <>
                  {renderIcon?.(current)}
                  <span className="truncate">{item?.short ?? item?.label ?? current}</span>
                </>
              );
            }}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {renderIcon?.(item.value)}
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}
