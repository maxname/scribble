import {
  IconAlignCenter,
  IconAlignLeft,
  IconAlignRight,
  IconArrowBarToDown,
  IconArrowBarToUp,
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowsHorizontal,
  IconArrowsVertical,
  IconArrowUp,
  IconCategory,
  IconChevronDown,
  IconChevronUp,
  IconCircle,
  IconContainer,
  IconFrame,
  IconLayoutDistributeHorizontal,
  IconLayoutDistributeVertical,
  IconLine,
  IconLineHeight,
  IconLink,
  IconListNumbers,
  IconMessage2,
  IconNote,
  IconPlus,
  IconRotate,
  IconRubberStamp,
  IconSelector,
  IconSquare,
  IconSquarePlus,
  IconTrash,
  IconTriangle,
  IconUnlink,
  IconX,
} from "@tabler/icons-react";
import { cn } from "cn";
import { type CSSProperties, type ReactNode, useEffect, useId, useState } from "react";
import {
  IconBlockPort,
  IconBundleBus,
  IconBundleLink,
  IconBundleLinks,
  IconBundleMetro,
  IconGroup,
  IconLegendSheet,
  IconOutlineMessage,
  IconOutlineMindmap,
  IconOutlineMindNode,
  IconOutlineParticipant,
  IconOutlineSequence,
  IconOutlineTable,
  IconOutlineText,
  IconParagraphSpacing,
  IconSelectionMany,
  IconUngroup,
  IconWrapContainer,
} from "@/components/custom-icons";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { type AlignOp, countLabel } from "./align";
import type { ArrangeOp } from "./arrange";
import { type BundlePanelProps, BundleSections } from "./BundlePanel";
import {
  type BlockBadges,
  badgeCount,
  MAX_BADGES,
  MAX_REPLICAS,
  type Replicas,
} from "./block-meta";
import type { BlockPort } from "./block-ports";
import { ColorPicker } from "./ColorPicker";
import { type ComponentPanel, ComponentSection } from "./ComponentSection";
import {
  type ContainerPanelProps,
  ContainerSections,
  containerIcon,
  type NewContainerPanelProps,
  NewContainerSections,
} from "./ContainerPanel";
import {
  CALLOUT_INFO,
  CALLOUT_KINDS,
  type CalloutKind,
  type CalloutSettings,
  calloutPrinted,
} from "./callout";
import { type ErPanelProps, ErSections } from "./ErPanel";
import {
  LegendSections,
  SheetDecorSection,
  type SheetPanel,
  SheetSizeSection,
  StampSections,
} from "./FramePanel";
import type { SheetPart } from "./frames";
import type { CanvasNode, Side } from "./geometry";
import { LINE_KIND_INFO, LINE_KINDS, type LineKind, lineKindOf } from "./line-kinds";
import { type MindmapPanelProps, MindmapSections } from "./MindmapPanel";
import {
  BORDER_WIDTHS,
  listedBorderWidth,
  MIXED,
  NO_PROTOCOL,
  OWN_PROTOCOL,
  protocolItems,
  protocolValue,
  textPositionName,
  widthLabel,
} from "./panel-values";
import { type SequencePanelProps, SequenceSections } from "./SequencePanel";
import { ShapeFormField } from "./ShapeFormField";
import { ShapeGlyph } from "./ShapeGlyph";
import type { ShapeId } from "./shapes";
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
  presetFamily,
  type Routing,
  resolveGradientEnd,
  type StrokeStyle,
  type StylePreset,
  type TextAlign,
  toCss,
  type VerticalAlign,
} from "./style";
import { iconCell } from "./text";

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

const FILL_ITEMS: { value: FillStyle; label: string }[] = [
  { value: "none", label: "Нет" },
  { value: "solid", label: "Сплошная" },
  { value: "gradient", label: "Градиент" },
  { value: "hatch", label: "Штриховка" },
  { value: "crosshatch", label: "Сетка" },
  { value: "dots", label: "Точки" },
];

// How a line runs (the panel's «Маршрут»).
const ROUTING_ITEMS: { value: Routing; label: string }[] = [
  { value: "straight", label: "Прямая" },
  { value: "orthogonal", label: "Ломаная" },
  { value: "curved", label: "Кривая" },
];

const DIRECTION_ITEMS: { value: GradientDirection; label: string; icon: typeof IconArrowDown }[] = [
  { value: "south", label: "Вниз", icon: IconArrowDown },
  { value: "north", label: "Вверх", icon: IconArrowUp },
  { value: "east", label: "Вправо", icon: IconArrowRight },
  { value: "west", label: "Влево", icon: IconArrowLeft },
];

const ARROW_ITEMS: { value: ArrowHead; label: string }[] = [
  { value: "none", label: "Нет" },
  { value: "arrow", label: "Стрелка" },
  { value: "triangle", label: "Треугольник" },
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

// A text element's alignment (its own row: no vertical place).
const TEXT_ALIGN_ITEMS: { value: TextAlign; label: string; icon: IconType }[] = [
  { value: "left", label: "По левому краю", icon: IconAlignLeft },
  { value: "center", label: "По центру", icon: IconAlignCenter },
  { value: "right", label: "По правому краю", icon: IconAlignRight },
];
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
  { op: "front", label: "На передний план", shortcut: "⌥⌘]", icon: IconArrowBarToUp },
  { op: "forward", label: "Вперёд", shortcut: "⌘]", icon: IconArrowUp },
  { op: "backward", label: "Назад", shortcut: "⌘[", icon: IconArrowDown },
  { op: "back", label: "На задний план", shortcut: "⌥⌘[", icon: IconArrowBarToDown },
];

// The design's 1.6 glyphs: an edge (or the middle) with bars of three
// lengths against it.
const ALIGN_ITEMS: { op: AlignOp; label: string; glyph: string }[] = [
  { op: "left", label: "По левому краю", glyph: "M4 3v18M8 7h10M8 12h6M8 17h12" },
  { op: "hcenter", label: "По центру", glyph: "M12 3v18M6 7h12M8 12h8M5 17h14" },
  { op: "right", label: "По правому краю", glyph: "M20 3v18M6 7h10M10 12h6M4 17h12" },
  { op: "top", label: "По верхнему краю", glyph: "M3 4h18M7 8v10M12 8v6M17 8v12" },
  { op: "vcenter", label: "По середине", glyph: "M3 12h18M7 6v12M12 8v8M17 5v14" },
  { op: "bottom", label: "По нижнему краю", glyph: "M3 20h18M7 6v10M12 10v6M17 4v12" },
];

// «По ширине» / «По высоте»: equal gaps across or down.
const DISTRIBUTE_ITEMS: { axis: "x" | "y"; name: string; label: string; icon: IconType }[] = [
  {
    axis: "x",
    name: "По ширине",
    label: "Равные промежутки по горизонтали",
    icon: IconLayoutDistributeVertical,
  },
  {
    axis: "y",
    name: "По высоте",
    label: "Равные промежутки по вертикали",
    icon: IconLayoutDistributeHorizontal,
  },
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
  text: "Текст",
  frame: "Фрейм",
  line: "Линия",
  sticker: "Стикер",
  steps: "Описание шагов",
  callout: "Выноска",
  container: "Контейнер",
  sequence: "Последовательность",
  mindmap: "Карта мыслей",
  datamodel: "Модель данных",
};

const TARGET_ICONS: Record<StyleTarget, IconType> = {
  any: IconSquarePlus,
  rect: IconSquare,
  ellipse: IconCircle,
  triangle: IconTriangle,
  frame: IconFrame,
  line: IconLine,
  shape: IconCategory,
  text: IconOutlineText,
  sticker: IconNote,
  steps: IconListNumbers,
  callout: IconMessage2,
  container: IconContainer,
  // The diagrams wear their outline glyphs (the design's 1.7).
  sequence: IconOutlineSequence,
  mindmap: IconOutlineMindmap,
  datamodel: IconOutlineTable,
};

// A diagram's heading icon (the design's 2.1–2.9): the picked part's —
// a participant, a message, a map's node — else the diagram's own.
function diagramPanelIcon(
  sequence: SequencePanelProps | undefined,
  mindmap: MindmapPanelProps | undefined,
): IconType {
  if (sequence) {
    if (sequence.participant) return IconOutlineParticipant;
    if (sequence.item?.type === "message") return IconOutlineMessage;
    return IconOutlineSequence;
  }
  if (mindmap) return mindmap.picked ? IconOutlineMindNode : IconOutlineMindmap;
  return IconOutlineTable;
}

// A sheet's stamp or legend picked on its own.
const SHEET_PART_ICONS: Record<SheetPart, IconType> = {
  stamp: IconRubberStamp,
  legend: IconLegendSheet,
};

// The heading's glyph for links (the design's 6.2–6.5): lines from a block,
// a bus or a metro selected whole, one link of a bundle.
function bundleIcon(bundle: BundlePanelProps & { kind: "lines" | "link" | "bundle" }): IconType {
  if (bundle.kind === "lines") return IconBundleLinks;
  if (bundle.kind === "link") return IconBundleLink;
  return bundle.settings.mode === "bus" ? IconBundleBus : IconBundleMetro;
}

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
  // A container is selected: its sections instead of the style ones.
  container?: ContainerPanelProps;
  // The container tool is on: what the next one drawn gets.
  newContainer?: NewContainerPanelProps;
  // A sequence diagram is selected: its sections instead of the style ones.
  sequence?: SequencePanelProps;
  // A mind map is selected: its sections instead of the style ones.
  mindmap?: MindmapPanelProps;
  er?: ErPanelProps;
  // A bundle selected whole, one of its links, or lines to gather into one
  // (BundlePanel.tsx).
  bundle?: BundlePanelProps;
  // A reference to a block: which, and «Отвязать».
  refBlock?: RefPanel;
  // An instance of a project component (ComponentSection.tsx).
  component?: ComponentPanel;
  // A line or a block: its step number.
  stepField?: StepPanel;
  // A step list is selected: its words instead of the style sections.
  stepsList?: StepsPanel;
  // Blocks: their replicas and badges.
  meta?: MetaPanel;
  // A port is picked: its section instead of the block's.
  port?: PortPanel;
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
  // Several nodes selected: the style fields they differ on (each shows
  // «Смешано» until set).
  mixed?: readonly (keyof NodeStyle)[];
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
    clip: boolean;
    onClip(clip: boolean): void;
    // A single top-level frame: whether it is the project card's cover.
    // `locked`: it is the cover by default (the first frame), so it cannot be
    // switched off — choosing another frame moves the cover.
    cover?: { on: boolean; locked: boolean; onChange(on: boolean): void };
    // A single frame as a sheet: «Размер» and «Оформление листа».
    sheet?: SheetPanel;
    // A frame with steps and no list of them: put one under its content.
    onAddSteps?(): void;
  };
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
  // Several units or a group: «В контейнер» (⌥⌘G), the main action.
  onWrap?(): void;
  // The pointer over «В контейнер»: the canvas previews the container.
  onWrapPreview?(on: boolean): void;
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
  mixed = [],
  disabled,
  onChange,
  projectPresets,
  onSavePreset,
  onDeletePreset,
  icons,
  frame,
  layout,
  onGroup,
  onWrap,
  onWrapPreview,
  group,
  paragraph,
  form,
  header,
  className,
  sticker,
  port,
  meta,
  stepField,
  stepsList,
  callout,
  container,
  newContainer,
  sequence,
  mindmap,
  er,
  refBlock,
  component,
  bundle,
  sheetLink,
}: StylePanelProps) {
  // Swatches show the print colours the canvas draws in both themes.
  const dark = false;
  const headingId = useId();
  const isLine = target === "line";
  const isFrame = target === "frame";
  const isBlock =
    target === "rect" || target === "ellipse" || target === "triangle" || target === "shape";
  // A text element: words alone — its text sections only (text-element.ts).
  const isText = target === "text";
  // Several units: only their actions, fill and border (and line settings).
  const many = !!(layout || onGroup);
  const bundleOnly =
    bundle?.kind === "bundle" ||
    bundle?.kind === "link" ||
    (bundle?.kind === "lines" && !bundle.reason);
  const hasRouting = isLine || target === "any";
  const strokeItems = isLine ? STROKE_ITEMS.filter((item) => item.value !== "none") : STROKE_ITEMS;
  const current = [...BUILT_IN_PRESETS, ...projectPresets].find((preset) =>
    matchesPreset(style, preset),
  );
  // No preset whole: the built-in one of its border's hue, named and ringed.
  const family = current ? undefined : (presetFamily(style) ?? undefined);

  const isMixed = (key: keyof NodeStyle) => mixed.includes(key);
  // The text controls' two rows (the design's «Текст» / «Подпись»): the
  // font beside the size, the emphasis beside the colour.
  const textControls = (
    <>
      <div className="flex gap-1.5">
        <Segmented
          label="Шрифт"
          className="min-w-0 flex-1"
          value={isMixed("fontFamily") ? [] : [style.fontFamily]}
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
          mixed={isMixed("fontSize")}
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
          className="w-auto flex-none"
          itemClassName="w-7 flex-none"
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
        />
        <div className="min-w-0 flex-1">
          <ColorPicker
            label="Цвет текста"
            value={style.textColor}
            mixed={isMixed("textColor")}
            hex
            disabled={disabled}
            onChange={(textColor) => onChange({ textColor })}
          />
        </div>
      </div>
    </>
  );
  // A sheet's stamp or legend picked on the canvas: the panel is that part's.
  const sheetPart = frame?.sheet?.part ?? null;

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
        <div className="flex flex-col gap-3 p-3">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-card text-primary">
              {form && target === "shape" && !group && !port ? (
                <ShapeGlyph id={form.value} width={20} height={14} mono />
              ) : (
                <Icon
                  icon={
                    port
                      ? IconBlockPort
                      : group
                        ? IconGroup
                        : sheetPart
                          ? SHEET_PART_ICONS[sheetPart]
                          : bundle && bundle.kind !== "block"
                            ? bundleIcon(bundle)
                            : newContainer
                              ? IconWrapContainer
                              : sequence || mindmap || er
                                ? diagramPanelIcon(sequence, mindmap)
                                : title
                                  ? IconSelectionMany
                                  : container
                                    ? containerIcon(container.settings)
                                    : TARGET_ICONS[target]
                  }
                  className="size-4"
                />
              )}
            </div>
            <div className="flex min-w-0 flex-col">
              <h2 className="font-semibold text-sm leading-tight">
                {port ? "Порт" : group ? "Группа" : (title ?? TITLES[target])}
              </h2>
              <span className="truncate text-muted-foreground text-xs">
                {port
                  ? [caption, port.port.number && `:${port.port.number}`]
                      .filter(Boolean)
                      .join(" · ")
                  : group
                    ? `${group.name} · ${countLabel(group.count)}`
                    : caption ||
                      (target === "any" && !title ? "Стиль для новых фигур" : "Без подписи")}
              </span>
            </div>
          </div>
          {onArrange && (
            // Label in the 72px column, the four moves beside it (the design).
            <div className="flex items-center gap-2">
              <span
                id={`${headingId}-order`}
                className="w-18 flex-none text-muted-foreground text-xs"
              >
                Порядок
              </span>
              <fieldset
                aria-labelledby={`${headingId}-order`}
                className="m-0 flex h-8 min-w-0 flex-1 gap-0.5 rounded-lg border-0 bg-muted p-0.5"
              >
                {ARRANGE_ITEMS.map((item) => (
                  <Tooltip key={item.op}>
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          aria-label={item.label}
                          disabled={disabled}
                          onClick={() => onArrange(item.op)}
                          className="flex min-w-0 flex-1 items-center justify-center rounded-md text-secondary-foreground outline-none transition-colors hover:bg-card hover:shadow-control focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-45"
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
              </fieldset>
            </div>
          )}
        </div>
        {sticker && <StickerSections sticker={sticker} disabled={disabled} />}
        {sheetPart === "stamp" && frame?.sheet && (
          <StampSections sheet={frame.sheet} disabled={disabled} />
        )}
        {sheetPart === "legend" && frame?.sheet && (
          <LegendSections sheet={frame.sheet} disabled={disabled} />
        )}
        {port && <PortSection port={port} disabled={disabled} />}
        {stepsList && <StepsSection list={stepsList} disabled={disabled} />}
        {callout && <CalloutSection callout={callout} disabled={disabled} />}
        {container && <ContainerSections panel={container} disabled={disabled} />}
        {newContainer && <NewContainerSections panel={newContainer} disabled={disabled} />}
        {sequence && <SequenceSections panel={sequence} disabled={disabled} />}
        {mindmap && <MindmapSections panel={mindmap} disabled={disabled} />}
        {er && <ErSections panel={er} disabled={disabled} />}
        {/* A bundle, one of its links, lines to gather: their sections only
            (the design's 5.9, 6.2–6.5 — no grouping, no line's own). */}
        {bundleOnly && bundle && <BundleSections panel={bundle} disabled={disabled} />}
        {/* A link of a bundle keeps its words, drawn on its own last run:
            their font as a line's «Подпись» (double-click or Enter types them). */}
        {bundle?.kind === "link" && isLine && <Section title="Подпись">{textControls}</Section>}
        {!bundleOnly &&
          !sticker &&
          !sheetPart &&
          !port &&
          !stepsList &&
          !callout &&
          !container &&
          !newContainer &&
          !sequence &&
          !mindmap &&
          !er && (
            <>
              {form && !group && (
                <div className="px-3 pb-3">
                  <ShapeFormField value={form.value} disabled={disabled} onChange={form.onChange} />
                </div>
              )}
              {refBlock && <RefSection field={refBlock} disabled={disabled} />}
              {component && <ComponentSection panel={component} disabled={disabled} />}
              {/* A bundle, one of its links, lines to gather: right under the heading. */}
              {bundle && <BundleSections panel={bundle} disabled={disabled} />}
              {/* Group / several units: their actions right under the heading. */}
              {group && (
                <GroupFooter
                  key={group.name}
                  name={group.name}
                  disabled={disabled}
                  onRename={group.onRename}
                  onUngroup={group.onUngroup}
                  onWrap={onWrap}
                  onWrapPreview={onWrapPreview}
                />
              )}
              {!group && (layout || onGroup || onWrap) && (
                <div className="flex flex-col gap-2 border-sidebar-border border-t p-3">
                  {onWrap && (
                    <WrapButton disabled={disabled} onWrap={onWrap} onPreview={onWrapPreview} />
                  )}
                  {onGroup && (
                    <Button
                      variant={onWrap ? "outline" : "default"}
                      className="w-full justify-start"
                      disabled={disabled}
                      onClick={onGroup}
                    >
                      <Icon icon={IconGroup} data-icon="inline-start" />
                      <span className="flex-1 text-left">Сгруппировать</span>
                      <span className="font-medium font-mono text-[11px] text-muted-foreground">
                        ⌘G
                      </span>
                    </Button>
                  )}
                  {layout && (
                    <>
                      <FieldLabel id={`${headingId}-align`} className="mt-1">
                        Выровнять
                      </FieldLabel>
                      <fieldset
                        aria-labelledby={`${headingId}-align`}
                        className="m-0 flex h-8 min-w-0 gap-0.5 rounded-lg border-0 bg-muted p-0.5"
                      >
                        {ALIGN_ITEMS.map((item) => (
                          <Tooltip key={item.op}>
                            <TooltipTrigger
                              render={
                                <button
                                  type="button"
                                  aria-label={item.label}
                                  disabled={disabled}
                                  onClick={() => layout.onAlign(item.op)}
                                  className="flex h-full min-w-0 flex-1 items-center justify-center rounded-md text-secondary-foreground outline-none transition-colors hover:bg-card hover:shadow-control focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-45"
                                />
                              }
                            >
                              <svg
                                aria-hidden
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth={1.75}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                className="size-3.75 flex-none"
                              >
                                <path d={item.glyph} />
                              </svg>
                            </TooltipTrigger>
                            <TooltipContent>{item.label}</TooltipContent>
                          </Tooltip>
                        ))}
                      </fieldset>
                      {/* Distribute: «По ширине» / «По высоте» (three units or more). */}
                      <div className="flex gap-1.5">
                        {DISTRIBUTE_ITEMS.map((item) => (
                          <Tooltip key={item.axis}>
                            <TooltipTrigger
                              render={
                                <Button
                                  variant="outline"
                                  className="min-w-0 flex-1 px-2 font-normal text-[12.5px]"
                                  disabled={disabled || !layout.onDistribute}
                                  onClick={() => layout.onDistribute?.(item.axis)}
                                />
                              }
                            >
                              <Icon icon={item.icon} data-icon="inline-start" />
                              {item.name}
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
                  {frame?.sheet && !many && (
                    <SheetSizeSection sheet={frame.sheet} disabled={disabled} />
                  )}
                  {frame && !many && (
                    <Section title="Фрейм">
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
                                ? "Первый фрейм по умолчанию"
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
                    </Section>
                  )}
                  {frame?.sheet?.decor && !many && (
                    <SheetDecorSection sheet={frame.sheet} disabled={disabled} />
                  )}

                  {/* Presets colour blocks: a line or a text has none (the design). */}
                  {!many && !isFrame && !isLine && !isText && (
                    <Section title="Стиль" aside={(current ?? family)?.name}>
                      <PresetGrid
                        label="Встроенные стили"
                        presets={BUILT_IN_PRESETS}
                        current={current ?? family}
                        dark={dark}
                        disabled={disabled}
                        onApply={(preset) => onChange(preset.style)}
                      />
                      {/* «Стили проекта»: the label, then its swatches and «+» on
                          the same line (more wrap under them, to the right). */}
                      <div className="mt-0.5 flex items-start gap-1.5">
                        <span className="flex h-5 flex-1 items-center whitespace-nowrap text-[11px] text-muted-foreground">
                          Стили проекта
                        </span>
                        <div className="flex min-w-0 flex-wrap justify-end gap-1.5">
                          {projectPresets.length > 0 && (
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
                          )}
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <button
                                  type="button"
                                  aria-label="Сохранить текущий стиль"
                                  disabled={disabled}
                                  onClick={onSavePreset}
                                  className="flex size-5 flex-none items-center justify-center rounded-[5px] border border-input border-dashed text-muted-foreground outline-none hover:border-ring/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
                                />
                              }
                            >
                              <Icon icon={IconPlus} className="size-3" />
                            </TooltipTrigger>
                            <TooltipContent>Сохранить текущий стиль в проекте</TooltipContent>
                          </Tooltip>
                        </div>
                      </div>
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
                        triggerIcon={false}
                        onChange={(kind) =>
                          kind !== "custom" && onChange(LINE_KIND_INFO[kind].style)
                        }
                      />
                      {stepField && <StepField field={stepField} disabled={disabled} />}
                      {sheetLink && <SheetLinkField field={sheetLink} disabled={disabled} />}
                      {/* The colour beside the width, the dash under them. */}
                      <div className="flex gap-1.5">
                        <div className="min-w-0 flex-1">
                          <ColorPicker
                            label="Цвет линии"
                            value={style.strokeColor}
                            mixed={isMixed("strokeColor")}
                            disabled={disabled}
                            onChange={(strokeColor) => onChange({ strokeColor })}
                          />
                        </div>
                        <Stepper
                          label="Толщина линии"
                          className="w-21"
                          value={style.strokeWidth}
                          mixed={isMixed("strokeWidth")}
                          unit="px"
                          min={MIN_STROKE_WIDTH}
                          max={MAX_STROKE_WIDTH}
                          increment={0.5}
                          decimals={1}
                          disabled={disabled}
                          onChange={(next) => onChange({ strokeWidth: next })}
                        />
                      </div>
                      <StrokeStyles
                        label="Тип линии"
                        items={strokeItems}
                        value={isMixed("strokeStyle") ? null : style.strokeStyle}
                        disabled={disabled}
                        onChange={(strokeStyle) => onChange({ strokeStyle })}
                      />
                    </Section>
                  ) : isText ? null : (
                    <Section title="Заливка и граница">
                      <FieldLabel>Заливка</FieldLabel>
                      <div className="flex gap-1.5">
                        <div className="min-w-0 flex-1">
                          <ColorPicker
                            label="Цвет заливки"
                            value={style.fillColor}
                            mixed={isMixed("fillColor")}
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
                          className="w-25 flex-none"
                          items={FILL_ITEMS}
                          value={style.fillStyle}
                          mixed={isMixed("fillStyle")}
                          disabled={disabled}
                          onChange={(fillStyle) => onChange({ fillStyle })}
                          renderIcon={(fill) => <FillSample fill={fill} />}
                          triggerIcon={false}
                        />
                      </div>
                      {style.fillStyle === "gradient" && (
                        <>
                          <FieldRow label="Второй цвет">
                            <div className="min-w-0 flex-1">
                              <ColorPicker
                                label="Цвет градиента"
                                value={style.gradientColor}
                                mixed={isMixed("gradientColor")}
                                autoCss={toCss(
                                  resolveGradientEnd({ ...style, gradientColor: "auto" }, dark),
                                )}
                                disabled={disabled}
                                onChange={(gradientColor) => onChange({ gradientColor })}
                              />
                            </div>
                          </FieldRow>
                          <Segmented
                            label="Направление градиента"
                            showLabel
                            value={isMixed("gradientDirection") ? [] : [style.gradientDirection]}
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
                        </>
                      )}
                      <FieldLabel className="mt-1">Граница</FieldLabel>
                      <div className="flex gap-1.5">
                        <div className="min-w-0 flex-1">
                          <ColorPicker
                            label="Цвет границы"
                            value={style.strokeColor}
                            mixed={isMixed("strokeColor")}
                            disabled={disabled}
                            onChange={(strokeColor) => onChange({ strokeColor })}
                          />
                        </div>
                        <StrokeField
                          style={style}
                          items={strokeItems}
                          mixedWidth={isMixed("strokeWidth")}
                          mixedStyle={isMixed("strokeStyle")}
                          disabled={disabled}
                          onChange={onChange}
                        />
                      </div>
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
                              <Icon icon={IconRotate} className="size-3" />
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
                      {/* Under the section's title, its label: Прямая — manual
                          bends, Ломаная — right angles round the blocks,
                          Кривая — a smooth curve (curve.ts). */}
                      <Segmented
                        label="Маршрут"
                        value={isMixed("routing") ? [] : [style.routing]}
                        disabled={disabled}
                        onChange={([next]) => next && onChange({ routing: next as Routing })}
                        items={ROUTING_ITEMS.map((item) => ({
                          value: item.value,
                          label: item.label,
                          content: <span className="truncate">{item.label}</span>,
                        }))}
                        itemClassName="text-[12.5px]"
                      />
                      {bent && (
                        <span className="truncate text-[11px] text-muted-foreground">
                          Изгибы изменены вручную
                        </span>
                      )}
                      {style.routing !== "curved" && (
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
                      )}
                    </Section>
                  )}

                  {hasRouting && (
                    <Section title="Стрелки">
                      {/* «Начало» and «Конец» side by side, labels above. */}
                      <div className="flex gap-1.5">
                        <ArrowField
                          label="Начало"
                          value={style.startArrow}
                          mixed={isMixed("startArrow")}
                          at="start"
                          disabled={disabled}
                          onChange={(startArrow) => onChange({ startArrow })}
                        />
                        <ArrowField
                          label="Конец"
                          value={style.endArrow}
                          mixed={isMixed("endArrow")}
                          at="end"
                          disabled={disabled}
                          onChange={(endArrow) => onChange({ endArrow })}
                        />
                      </div>
                    </Section>
                  )}

                  {isLine && !many && <Section title="Подпись">{textControls}</Section>}

                  {!isLine && !isFrame && !many && (
                    <Section title="Текст">
                      {textControls}
                      {/* A text's words go left, centre or right (its height is
                          theirs: nothing to place them in vertically). */}
                      {isText && (
                        <Segmented
                          label="Выравнивание"
                          showLabel
                          value={isMixed("textAlign") ? [] : [style.textAlign]}
                          disabled={disabled}
                          onChange={([next]) => next && onChange({ textAlign: next as TextAlign })}
                          items={TEXT_ALIGN_ITEMS.map((item) => ({
                            value: item.value,
                            label: item.label,
                            content: <Icon icon={item.icon} className="size-3.5" />,
                          }))}
                        />
                      )}
                      {/* The 3×3 grid, the position's name beside it. */}
                      {!isText && (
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
                              {textPositionName(style.textAlign, style.verticalAlign)}
                            </span>
                          </div>
                        </div>
                      )}
                      {(isBlock || isText) && (
                        <>
                          {/* «Высота строки» and «Между абзацами» side by side. */}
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
                                {paragraph ? "После абзаца" : "Между абзацами"}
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
                          <span className="truncate text-[11px] text-muted-foreground">
                            {!paragraph
                              ? "Отступ ставится после каждого абзаца"
                              : paragraph.value === null
                                ? "У абзацев разные отступы"
                                : `Абзац ${paragraph.index + 1} из ${paragraph.count}`}
                          </span>
                        </>
                      )}
                    </Section>
                  )}

                  {isBlock && !many && (
                    <Section title="Иконки">
                      {icons}
                      {/* The position grid on the left; size and row on the right. */}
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

                  {!hasRouting && !many && !isText && (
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
                </>
              )}
            </>
          )}
      </ScrollArea>
    </aside>
  );
}

// The selected group: its name (saved on Enter or leaving the field) and
// ungrouping.
// «В контейнер ⌥⌘G»: the selection's main action (R14).
// Hovered or focused, the canvas previews the container (`onPreview`, 4.2).
function WrapButton({
  disabled,
  onWrap,
  onPreview,
}: {
  disabled: boolean;
  onWrap(): void;
  onPreview?(on: boolean): void;
}) {
  return (
    <Button
      className="w-full justify-start"
      disabled={disabled}
      onClick={onWrap}
      onPointerEnter={() => onPreview?.(true)}
      onPointerLeave={() => onPreview?.(false)}
      onFocus={() => onPreview?.(true)}
      onBlur={() => onPreview?.(false)}
    >
      <Icon icon={IconWrapContainer} data-icon="inline-start" />
      <span className="flex-1 text-left">В контейнер</span>
      <span className="font-medium font-mono text-[11px] opacity-75">⌥⌘G</span>
    </Button>
  );
}

function GroupFooter({
  name,
  disabled,
  onRename,
  onUngroup,
  onWrap,
  onWrapPreview,
}: {
  name: string;
  disabled: boolean;
  onRename(name: string): void;
  onUngroup(): void;
  onWrap?(): void;
  onWrapPreview?(on: boolean): void;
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
      {/* «Название группы» above its field (the design). */}
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="text-[11px] text-muted-foreground">
          Название группы
        </label>
        <Input
          id={id}
          className="w-full"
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
      {onWrap && <WrapButton disabled={disabled} onWrap={onWrap} onPreview={onWrapPreview} />}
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
                    small ? "size-5 rounded-[5px]" : "size-6 rounded-[6px]",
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

type StrokeItem = (typeof STROKE_ITEMS)[number];

// The dashes as one segmented row (no label shown: the samples say it);
// null: the selection mixes them, none is pressed.
function StrokeStyles({
  label,
  items,
  value,
  disabled,
  onChange,
}: {
  label: string;
  items: readonly StrokeItem[];
  value: StrokeStyle | null;
  disabled: boolean;
  onChange(value: StrokeStyle): void;
}) {
  return (
    <Segmented
      label={label}
      value={value ? [value] : []}
      disabled={disabled}
      onChange={([next]) => next && onChange(next as StrokeStyle)}
      items={items.map((item) => ({
        value: item.value,
        label: item.label,
        content: item.dash === null ? "Нет" : <StrokeSample dash={item.dash} />,
      }))}
      className="text-[11px]"
    />
  );
}

// A block's border beside its colour (the design's «— 1,5 px ⇕»): a select
// like the fill's — one click opens the list, one click picks and closes it.
// «Толщина» (`BORDER_WIDTHS`, each drawn at its width in the current dash) and
// «Тип» (each dash, «Нет» switches the border off), the current ones ticked; a
// width outside the list shows on the field as it is and is ticked nowhere.
// Picking a width while the border is off turns it back on, solid.
function StrokeField({
  style,
  items,
  mixedWidth,
  mixedStyle,
  disabled,
  onChange,
}: {
  style: NodeStyle;
  items: readonly StrokeItem[];
  mixedWidth: boolean;
  mixedStyle: boolean;
  disabled: boolean;
  onChange(patch: Partial<NodeStyle>): void;
}) {
  const none = style.strokeStyle === "none" && !mixedStyle;
  const dash = items.find((item) => item.value === style.strokeStyle)?.dash;
  // The dash the width rows are drawn in: solid when off or mixed.
  const rowDash = mixedStyle || !dash ? "" : dash;
  const mixed = mixedWidth || mixedStyle;
  const shown = mixed ? MIXED : none ? "Нет" : widthLabel(style.strokeWidth);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <button
            type="button"
            aria-label={`Граница: ${shown}`}
            title={shown}
            className="flex h-8 w-25 flex-none items-center gap-1.5 rounded-lg border border-input bg-background pr-1 pl-2 text-[12.5px] inset-shadow-field outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
          />
        }
      >
        {!none && !mixed && dash !== null && dash !== undefined && (
          <BorderSample dash={dash} width={Math.min(style.strokeWidth, 3)} length={16} />
        )}
        {/* Sized to fit the 100px slot whole: «Смешано» has no sample. */}
        <span
          className={cn(
            "min-w-0 flex-1 whitespace-nowrap text-left tabular-nums",
            mixed && "text-muted-foreground",
          )}
        >
          {shown}
        </span>
        <Icon icon={IconSelector} className="size-3.5 flex-none text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="whitespace-nowrap">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Толщина</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={listedBorderWidth(style.strokeWidth, mixedWidth)}
            onValueChange={(next: number) =>
              onChange(none ? { strokeWidth: next, strokeStyle: "solid" } : { strokeWidth: next })
            }
          >
            {BORDER_WIDTHS.map((width) => (
              <DropdownMenuRadioItem key={width} value={width} closeOnClick>
                <BorderSample dash={rowDash} width={width} length={28} />
                <span className="tabular-nums">{widthLabel(width)}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Тип</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={mixedStyle ? null : style.strokeStyle}
            onValueChange={(next: StrokeStyle) => onChange({ strokeStyle: next })}
          >
            {items.map((item) => (
              <DropdownMenuRadioItem key={item.value} value={item.value} closeOnClick>
                {item.dash === null ? (
                  <span aria-hidden="true" className="w-7 flex-none" />
                ) : (
                  <BorderSample dash={item.dash} width={1.5} length={28} />
                )}
                {item.dash === null ? "Нет" : item.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// A border's sample in the border list: `width` px thick (dashes stretched
// with it, as the canvas draws them), `length` px long; «Двойная» as two rails.
function BorderSample({ dash, width, length }: { dash: string; width: number; length: number }) {
  const height = 10;
  const mid = height / 2;
  if (dash === "double") {
    const rail = Math.max(0.5, width / 3);
    const gap = Math.max(1.5, width / 2);
    return (
      <svg
        aria-hidden="true"
        width={length}
        height={height}
        style={{ width: length, height }}
        className="shrink-0"
      >
        <path
          d={`M1 ${mid - gap}H${length - 1}M1 ${mid + gap}H${length - 1}`}
          stroke="currentColor"
          strokeWidth={rail}
        />
      </svg>
    );
  }
  const stretch = Math.max(1, width / 1.5);
  const scaled = dash
    ? dash
        .split(" ")
        .map((part) => Number(part) * stretch)
        .join(" ")
    : undefined;
  return (
    <svg
      aria-hidden="true"
      width={length}
      height={height}
      style={{ width: length, height }}
      className="shrink-0"
    >
      <line
        x1={1 + width / 2}
        y1={mid}
        x2={length - 1 - width / 2}
        y2={mid}
        stroke="currentColor"
        strokeWidth={width}
        strokeLinecap={dash ? "round" : "butt"}
        strokeDasharray={scaled}
      />
    </svg>
  );
}

// An arrowhead list with its label above (the «Стрелки» pair).
function ArrowField({
  label,
  value,
  mixed,
  at,
  disabled,
  onChange,
}: {
  label: string;
  value: ArrowHead;
  mixed: boolean;
  at: "start" | "end";
  disabled: boolean;
  onChange(value: ArrowHead): void;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <FieldLabel>{label}</FieldLabel>
      <ChoiceSelect
        label={label}
        items={ARROW_ITEMS}
        value={value}
        mixed={mixed}
        disabled={disabled}
        onChange={onChange}
        renderIcon={(head) => <ArrowSample head={head} at={at} />}
      />
    </div>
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
const KIND_ITEMS: { value: LineKind | "custom"; label: string }[] = [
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

// A dash sample for the line panel's «Тип линии» row.
function StrokeSample({ dash }: { dash: string }) {
  const w = 22;
  if (dash === "double") {
    return (
      <svg
        aria-hidden="true"
        width={w}
        height="8"
        style={{ width: w, height: 8 }}
        className="shrink-0"
      >
        <path d={`M2 2.5H${w - 2}M2 5.5H${w - 2}`} stroke="currentColor" strokeWidth="1.1" />
      </svg>
    );
  }
  return (
    // Explicit size: toggles resize bare svgs to a 16px square.
    <svg
      aria-hidden="true"
      width={w}
      height="8"
      style={{ width: w, height: 8 }}
      className="shrink-0"
    >
      <line
        x1="2"
        y1="4"
        x2={w - 2}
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
      <Section title="Выноска">
        {/* One a row: «Открытый вопрос» does not fit half the panel. */}
        <div className="flex flex-col gap-1">
          {CALLOUT_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={settings.kind === kind}
              disabled={disabled}
              onClick={() => onChange({ kind })}
              className="flex h-7 items-center gap-1.5 rounded-md border px-2 text-left text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-45 aria-pressed:border-ring aria-pressed:ring-2 aria-pressed:ring-ring/20"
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
        <FieldRow label="Вид">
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
        </FieldRow>
        <SwitchRow
          label="Печать и экспорт в PNG"
          checked={calloutPrinted(settings)}
          disabled={disabled}
          onChange={(print) => onChange({ print })}
        />
      </Section>
      {target && (
        <Section title="Блок">
          <div className="flex h-8 items-center gap-2 rounded-lg border bg-card px-2">
            <button
              type="button"
              title={target.name}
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
        </Section>
      )}
    </>
  );
}

// A one-line field written when it loses focus or on Enter.
export function TextField({
  label,
  name = label,
  value,
  placeholder,
  mono = false,
  disabled,
  onCommit,
}: {
  label: string;
  // The field's accessible name when the label alone is ambiguous in the
  // panel (a table's «Имя» beside its column's).
  name?: string;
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
        aria-label={name}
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
            title={block.name}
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
    </Section>
  );
}

function SheetLinkField({ field, disabled }: { field: SheetLinkPanel; disabled: boolean }) {
  const current = field.value?.frame ?? "none";
  const known = field.sheets.some((sheet) => sheet.frameId === current);
  return (
    <>
      <FieldRow label={field.line ? "Переход" : "Ссылка"}>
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
      </FieldRow>
      {field.line && field.value && (
        <FieldRow label="Конец">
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
        </FieldRow>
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
        <span className="text-[12px] text-muted-foreground">Шагов пока нет</span>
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
      <FieldRow label="Реплики">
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
      </FieldRow>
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
      {replicas?.max && (
        <FieldRow label="До">
          <Stepper
            label="Сколько реплик самое большее"
            className="w-24"
            value={replicas.max}
            min={count + 1}
            max={MAX_REPLICAS}
            disabled={disabled}
            onChange={(max) => onChange({ replicas: { count, max } })}
          />
        </FieldRow>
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
      <ChoiceSelect
        label="Владелец"
        showLabel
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
export function CommitInput({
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
      <label htmlFor={id} className="w-18 flex-none text-muted-foreground text-xs leading-tight">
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
          className={cn("font-mono text-[12.5px]", prefix && "pl-3.5")}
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

// A picked port (the design's 5.5): «Порт» — its number, protocol (a list,
// «Свой…» for another) and side —, then «Связи» — its lines. Delete removes
// it on the canvas.
function PortSection({ port: panel, disabled }: { port: PortPanel; disabled: boolean }) {
  const { port, onChange } = panel;
  const [own, setOwn] = useState(false);
  const value = protocolValue(port.protocol);
  return (
    <>
      <Section quiet title="Порт">
        <CommitInput
          label="Номер"
          value={port.number ?? ""}
          prefix=":"
          placeholder="5432"
          disabled={disabled}
          onCommit={(number) => onChange({ number: number.replace(/^:/, "") || undefined })}
        />
        <ChoiceSelect
          label="Протокол"
          showLabel
          items={protocolItems(port.protocol)}
          value={own ? OWN_PROTOCOL : value}
          disabled={disabled}
          onChange={(next) => {
            setOwn(next === OWN_PROTOCOL);
            if (next !== OWN_PROTOCOL) {
              onChange({ protocol: next === NO_PROTOCOL ? undefined : next });
            }
          }}
        />
        {own && (
          <CommitInput
            label="Свой протокол"
            value={value === NO_PROTOCOL ? "" : value}
            placeholder="Thrift"
            disabled={disabled}
            onCommit={(protocol) => {
              setOwn(false);
              onChange({ protocol: protocol || undefined });
            }}
          />
        )}
        <Segmented
          label="Сторона"
          showLabel
          value={[port.side]}
          disabled={disabled}
          onChange={([next]) => next && onChange({ side: next as Side })}
          items={SIDE_ITEMS}
        />
      </Section>
      <Section title="Связи" aside={String(port.lines.length)}>
        {port.lines.length === 0 && (
          <span className="text-[12.5px] text-muted-foreground">Связей нет</span>
        )}
        {port.lines.map((line) => (
          <div key={line} className="flex items-start gap-2 text-[13px] leading-5">
            <span
              aria-hidden
              className="mt-1.75 size-1.5 flex-none rounded-full bg-foreground/70"
            />
            <span className="min-w-0">{line}</span>
          </div>
        ))}
      </Section>
    </>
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
        <Segmented
          label="Размер стикера"
          showLabel
          value={[note.size]}
          disabled={disabled}
          onChange={([next]) => next && onChange({ size: next as StickerSize })}
          items={STICKER_SIZE_ITEMS.map((item) => ({
            value: item.value,
            label: item.label,
            content: <span className="text-xs">{item.short}</span>,
          }))}
        />
        <FieldRow label="Текст">
          <Segmented
            label="Размер текста"
            className="min-w-0 flex-1"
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
          />
        </FieldRow>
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
              title={attachedTo.name}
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
      </Section>
    </>
  );
}

export function Section({
  title,
  aside,
  children,
  defaultOpen = true,
  quiet = false,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  // Folded at first (rarer settings, e.g. a mind map node's «Ещё»).
  defaultOpen?: boolean;
  // An object's own section (a container's, a bundle's, a port's…): the
  // design draws no chevron there, so it shows by the title on hover only.
  quiet?: boolean;
}) {
  // The title is never cut: what is on its right gives way (an object's
  // name there is cut with the whole of it in a tooltip). Without anything
  // there, the fold chevron sits at the right end (the design's style
  // sections); beside a note, or in a quiet section, it shows by the title
  // on hover.
  const side = !quiet && (aside === undefined || aside === null || aside === false);
  return (
    <Collapsible defaultOpen={defaultOpen} className="border-sidebar-border border-t p-3">
      <div className="flex h-5 items-center gap-2">
        <CollapsibleTrigger
          className={cn(
            "group/section flex flex-[1_0_auto] items-center gap-1 rounded-sm text-left font-semibold text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
            side && "justify-between",
          )}
        >
          <h3 className="whitespace-nowrap">{title}</h3>
          <Icon
            icon={IconChevronDown}
            className={cn(
              "flex-none text-muted-foreground transition-[opacity,transform] group-aria-[expanded=false]/section:-rotate-90",
              side
                ? "size-3.5"
                : "size-3 opacity-0 group-hover/section:opacity-100 group-focus-visible/section:opacity-100 group-aria-[expanded=false]/section:opacity-100",
            )}
          />
        </CollapsibleTrigger>
        {typeof aside === "string" ? (
          <span title={aside} className="min-w-0 truncate text-[11px] text-muted-foreground">
            {aside}
          </span>
        ) : (
          aside
        )}
      </div>
      <CollapsibleContent className="flex flex-col gap-1.5 pt-2">{children}</CollapsibleContent>
    </Collapsible>
  );
}

export function FieldLabel({
  children,
  className,
  id,
}: {
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <span id={id} className={cn("text-[11px] text-muted-foreground", className)}>
      {children}
    </span>
  );
}

// A field in the panel's label column (72px): its label on the left (two
// lines at most), the control taking the rest of the row.
export function FieldRow({
  label,
  htmlFor,
  children,
  className,
}: {
  label: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  const labelClass = "w-18 flex-none text-muted-foreground text-xs leading-tight";
  return (
    <div className={cn("flex min-h-8 items-center gap-2", className)}>
      {htmlFor ? (
        <label htmlFor={htmlFor} className={labelClass}>
          {label}
        </label>
      ) : (
        <span className={labelClass}>{label}</span>
      )}
      <div className="flex min-w-0 flex-1 items-center gap-1.5">{children}</div>
    </div>
  );
}

interface SegmentedItem {
  value: string;
  label: string;
  content: ReactNode;
}

// Options on a muted track (3px in), equal segments; the chosen one is
// raised. Single choice unless `multiple`. `showLabel`: its label above it
// — how a control with three or more options sits, the panel's full width.
export function Segmented({
  label,
  showLabel = false,
  items,
  value,
  multiple,
  disabled,
  onChange,
  className,
  itemClassName,
}: {
  label: string;
  showLabel?: boolean;
  items: readonly SegmentedItem[];
  value: readonly string[];
  multiple?: boolean;
  disabled: boolean;
  onChange(value: string[]): void;
  className?: string;
  itemClassName?: string;
}) {
  const id = useId();
  const track = (
    <ToggleGroup
      aria-label={showLabel ? undefined : label}
      aria-labelledby={showLabel ? id : undefined}
      spacing={0.5}
      multiple={multiple}
      value={[...value]}
      disabled={disabled}
      onValueChange={(next: string[]) => (multiple || next.length > 0) && onChange(next)}
      className={cn("flex h-8 w-full shrink-0 rounded-lg bg-muted p-0.75", !showLabel && className)}
    >
      {items.map((item) => (
        <Tooltip key={item.value}>
          <TooltipTrigger
            render={
              <ToggleGroupItem
                value={item.value}
                aria-label={item.label}
                className={cn(
                  "h-full min-w-0 flex-1 rounded-md px-0.75 font-normal text-muted-foreground hover:bg-transparent hover:text-foreground aria-pressed:bg-card aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-control",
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
  if (!showLabel) return track;
  return (
    <div className={cn("flex w-full min-w-0 flex-col gap-1", className)}>
      {/* The design sets it as the rows' labels: 12px. */}
      <FieldLabel id={id} className="text-xs">
        {label}
      </FieldLabel>
      {track}
    </div>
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
  // Labels remain readable; only object names elsewhere may be truncated.
  return (
    <div className={cn("flex min-h-8 items-center justify-between gap-2", hint && "py-0.5")}>
      <label htmlFor={id} className="flex min-w-0 flex-col">
        {/* 13px in the foreground, with or without a hint (the design's rows). */}
        <span className="text-[13px] leading-4.5">{label}</span>
        {hint && (
          <Tooltip>
            <TooltipTrigger
              render={<span className="text-[11px] text-muted-foreground leading-3.5">{hint}</span>}
            />
            <TooltipContent className="max-w-60">{hint}</TooltipContent>
          </Tooltip>
        )}
      </label>
      <Switch
        id={id}
        className="flex-none"
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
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

// A choice from a list. `showLabel`: in the label column (72px) beside it.
export function ChoiceSelect<T extends string, I extends { value: T; label: string }>({
  label,
  showLabel = false,
  items,
  value,
  disabled,
  onChange,
  renderIcon,
  triggerIcon = true,
  mixed = false,
  className,
}: {
  label: string;
  showLabel?: boolean;
  items: I[];
  value: T;
  // The selection mixes values: «Смешано» until one is picked.
  mixed?: boolean;
  disabled: boolean;
  onChange(value: T): void;
  // A sample before each option (and on the button, unless `triggerIcon` is
  // false: a long value then has the room).
  renderIcon?(value: T): ReactNode;
  triggerIcon?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn("flex min-w-0 items-center gap-2", className)}>
      {showLabel && (
        <span id={id} className="w-18 flex-none text-muted-foreground text-xs leading-tight">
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
          className="w-full min-w-0 flex-1 gap-1 pr-1 pl-2 text-[12.5px] [&_.tabler-icon]:size-3.5"
        >
          {/* An object's name too long for the field is cut (whole in the
              list); the chevron never gives way. */}
          <SelectValue className="flex min-w-0 items-center gap-1.5">
            {(current: T) => {
              const item = items.find((candidate) => candidate.value === current);
              if (mixed) return <span className="truncate text-muted-foreground">{MIXED}</span>;
              return (
                <>
                  {triggerIcon && renderIcon?.(current)}
                  <span className="truncate" title={item?.label}>
                    {item?.label ?? current}
                  </span>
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
