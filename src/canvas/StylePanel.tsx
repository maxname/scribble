import {
  IconAlignCenter,
  IconAlignLeft,
  IconAlignRight,
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconBold,
  IconBoxAlignBottomLeft,
  IconBoxAlignBottomRight,
  IconBoxAlignTopLeft,
  IconBoxAlignTopRight,
  IconCornerDownRight,
  IconFrame,
  IconItalic,
  IconLayoutAlignBottom,
  IconLayoutAlignMiddle,
  IconLayoutAlignTop,
  IconLine,
  IconPlus,
  IconStackBack,
  IconStackBackward,
  IconStackForward,
  IconStackFront,
  IconTrash,
  IconUnderline,
  IconWand,
} from "@tabler/icons-react";
import { useTheme } from "next-themes";
import { type CSSProperties, type ReactNode, useId } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ArrangeOp } from "./arrange";
import { ColorPicker } from "./ColorPicker";
import type { CanvasNode } from "./geometry";
import {
  type ArrowHead,
  BUILT_IN_PRESETS,
  colorToCss,
  DEFAULT_STYLE,
  type FillStyle,
  FONT_STACKS,
  type FontFamily,
  type GradientDirection,
  ICON_SIZES,
  type IconCorner,
  type IconSize,
  MAX_RADIUS,
  MAX_STROKE_WIDTH,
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

const FONT_SIZES = [10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 96];

type IconType = typeof IconBold;

const TEXT_ALIGN_ITEMS: { value: TextAlign; label: string; icon: IconType }[] = [
  { value: "left", label: "По левому краю", icon: IconAlignLeft },
  { value: "center", label: "По центру", icon: IconAlignCenter },
  { value: "right", label: "По правому краю", icon: IconAlignRight },
];

const VERTICAL_ALIGN_ITEMS: { value: VerticalAlign; label: string; icon: IconType }[] = [
  { value: "top", label: "По верхнему краю", icon: IconLayoutAlignTop },
  { value: "middle", label: "По середине", icon: IconLayoutAlignMiddle },
  { value: "bottom", label: "По нижнему краю", icon: IconLayoutAlignBottom },
];

const ICON_CORNER_ITEMS: { value: IconCorner; label: string; icon: IconType }[] = [
  { value: "top-left", label: "Сверху слева", icon: IconBoxAlignTopLeft },
  { value: "top-right", label: "Сверху справа", icon: IconBoxAlignTopRight },
  { value: "bottom-left", label: "Снизу слева", icon: IconBoxAlignBottomLeft },
  { value: "bottom-right", label: "Снизу справа", icon: IconBoxAlignBottomRight },
];

const EMPHASIS_ITEMS: { value: "bold" | "italic" | "underline"; label: string; icon: IconType }[] =
  [
    { value: "bold", label: "Жирный", icon: IconBold },
    { value: "italic", label: "Курсив", icon: IconItalic },
    { value: "underline", label: "Подчёркнутый", icon: IconUnderline },
  ];

const ARRANGE_ITEMS: { op: ArrangeOp; label: string; shortcut: string; icon: IconType }[] = [
  { op: "front", label: "На передний план", shortcut: "⌥⌘]", icon: IconStackFront },
  { op: "forward", label: "Вперёд", shortcut: "⌘]", icon: IconStackForward },
  { op: "backward", label: "Назад", shortcut: "⌘[", icon: IconStackBackward },
  { op: "back", label: "На задний план", shortcut: "⌥⌘[", icon: IconStackBack },
];

const TITLES: Record<StyleTarget, string> = {
  any: "Новые фигуры",
  rect: "Прямоугольник",
  ellipse: "Эллипс",
  triangle: "Треугольник",
  frame: "Фрейм",
  line: "Линия",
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
    border: `1.5px ${borderStyle} ${colorToCss(style.strokeColor, dark)}`,
  };
}

export interface StylePanelProps {
  target: StyleTarget;
  // Overrides the heading (e.g. "Выбрано: 3").
  title?: string;
  // Z-order actions; shown only when something is selected.
  onArrange?(op: ArrangeOp): void;
  // Puts selected lines back under automatic routing; shown when lines are selected.
  onResetRouting?(): void;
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
  frame?: { clip: boolean; onClip(clip: boolean): void };
  // Selected rectangles: turn them into frames.
  onConvertToFrame?(): void;
}

export function StylePanel({
  target,
  title,
  onArrange,
  onResetRouting,
  style,
  disabled,
  onChange,
  projectPresets,
  onSavePreset,
  onDeletePreset,
  icons,
  frame,
  onConvertToFrame,
}: StylePanelProps) {
  const dark = useTheme().resolvedTheme === "dark";
  const isLine = target === "line";
  const isFrame = target === "frame";
  // Lines use the radius for their bends.
  const hasCorners = target !== "ellipse";
  const hasArrows = isLine || target === "any";
  const strokeItems = isLine ? STROKE_ITEMS.filter((item) => item.value !== "none") : STROKE_ITEMS;

  return (
    <aside
      aria-label="Свойства"
      className="flex h-full w-60 shrink-0 flex-col border-l bg-background"
    >
      <div className="flex h-10 shrink-0 items-center border-b px-3 text-sm font-semibold">
        {title ?? TITLES[target]}
      </div>
      <ScrollArea className="min-h-0 flex-1">
        {onArrange && (
          <Section title="Порядок">
            <div className="grid grid-cols-4 gap-1">
              {ARRANGE_ITEMS.map((item) => (
                <Tooltip key={item.op}>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="outline"
                        size="icon"
                        className="w-full"
                        aria-label={item.label}
                        disabled={disabled}
                        onClick={() => onArrange(item.op)}
                      />
                    }
                  >
                    <Icon icon={item.icon} />
                  </TooltipTrigger>
                  <TooltipContent>
                    {item.label} <Kbd>{item.shortcut}</Kbd>
                  </TooltipContent>
                </Tooltip>
              ))}
            </div>
          </Section>
        )}
        <Section title="Стили">
          <PresetGrid
            label="Встроенные стили"
            presets={BUILT_IN_PRESETS}
            dark={dark}
            disabled={disabled}
            onApply={(preset) => onChange(preset.style)}
          />
          <div className="flex items-center justify-between">
            <h3 className="text-xs text-muted-foreground">Стили проекта</h3>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Сохранить текущий стиль"
                    disabled={disabled}
                    onClick={onSavePreset}
                  />
                }
              >
                <Icon icon={IconPlus} />
              </TooltipTrigger>
              <TooltipContent>Сохранить текущий стиль</TooltipContent>
            </Tooltip>
          </div>
          {projectPresets.length > 0 ? (
            <PresetGrid
              label="Стили проекта"
              presets={projectPresets}
              dark={dark}
              disabled={disabled}
              onApply={(preset) => onChange(preset.style)}
              onDelete={onDeletePreset}
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              Сохраните стиль, чтобы использовать его во всём проекте.
            </p>
          )}
        </Section>

        <Section title="Граница">
          <ColorPicker
            label="Цвет границы"
            value={style.strokeColor}
            disabled={disabled}
            onChange={(strokeColor) => onChange({ strokeColor })}
          />
          <ChoiceSelect
            label="Тип границы"
            items={strokeItems}
            value={style.strokeStyle}
            disabled={disabled}
            onChange={(strokeStyle) => onChange({ strokeStyle })}
            renderItem={(item) => (
              <>
                <StrokeSample dash={item.dash} />
                {item.label}
              </>
            )}
          />
          <SliderRow
            label="Толщина"
            value={style.strokeWidth}
            unit="px"
            min={MIN_STROKE_WIDTH}
            max={MAX_STROKE_WIDTH}
            step={1}
            disabled={disabled || style.strokeStyle === "none"}
            onChange={(strokeWidth) => onChange({ strokeWidth })}
          />
        </Section>

        {!isLine && (
          <Section title="Заливка">
            <ColorPicker
              label="Цвет заливки"
              value={style.fillColor}
              disabled={disabled}
              // Picking a color for an unfilled shape means "fill it".
              onChange={(fillColor) =>
                onChange(
                  style.fillStyle === "none" ? { fillColor, fillStyle: "solid" } : { fillColor },
                )
              }
            />
            <ChoiceSelect
              label="Тип заливки"
              items={FILL_ITEMS}
              value={style.fillStyle}
              disabled={disabled}
              onChange={(fillStyle) => onChange({ fillStyle })}
            />
            {style.fillStyle === "gradient" && (
              <>
                <ColorPicker
                  label="Цвет градиента"
                  value={style.gradientColor}
                  autoCss={toCss(resolveGradientEnd({ ...style, gradientColor: "auto" }, dark))}
                  disabled={disabled}
                  onChange={(gradientColor) => onChange({ gradientColor })}
                />
                <ToggleGroup
                  aria-label="Направление градиента"
                  variant="outline"
                  className="w-full"
                  value={[style.gradientDirection]}
                  disabled={disabled}
                  onValueChange={(value: string[]) => {
                    const gradientDirection = value[0] as GradientDirection | undefined;
                    if (gradientDirection) {
                      onChange({ gradientDirection });
                    }
                  }}
                >
                  {DIRECTION_ITEMS.map((item) => (
                    <Tooltip key={item.value}>
                      <TooltipTrigger
                        render={
                          <ToggleGroupItem
                            value={item.value}
                            aria-label={item.label}
                            className="flex-1"
                          />
                        }
                      >
                        <Icon icon={item.icon} />
                      </TooltipTrigger>
                      <TooltipContent>{item.label}</TooltipContent>
                    </Tooltip>
                  ))}
                </ToggleGroup>
              </>
            )}
          </Section>
        )}

        {(frame || onConvertToFrame) && (
          <Section title="Фрейм">
            {frame && (
              <Label className="justify-between font-normal">
                Обрезать содержимое
                <Switch
                  checked={frame.clip}
                  disabled={disabled}
                  onCheckedChange={(clip) => frame.onClip(clip)}
                />
              </Label>
            )}
            {onConvertToFrame && (
              <Button variant="outline" disabled={disabled} onClick={onConvertToFrame}>
                <Icon icon={IconFrame} data-icon="inline-start" />
                Превратить в фрейм
              </Button>
            )}
          </Section>
        )}

        {!isFrame && (
          <Section title="Текст">
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <ChoiceSelect
                  label="Шрифт"
                  items={FONT_ITEMS}
                  value={style.fontFamily}
                  disabled={disabled}
                  onChange={(fontFamily) => onChange({ fontFamily })}
                  renderItem={(item) => (
                    <span style={{ fontFamily: FONT_STACKS[item.value] }}>{item.label}</span>
                  )}
                />
              </div>
              <div className="w-20">
                <ChoiceSelect
                  label="Размер шрифта"
                  items={sizeItems(style.fontSize)}
                  value={String(style.fontSize)}
                  disabled={disabled}
                  onChange={(size) => onChange({ fontSize: Number(size) })}
                />
              </div>
            </div>
            <div className="flex gap-2">
              <ToggleGroup
                aria-label="Начертание"
                variant="outline"
                className="min-w-0 flex-1"
                multiple
                value={EMPHASIS_ITEMS.filter((item) => style[item.value]).map((item) => item.value)}
                disabled={disabled}
                onValueChange={(value: string[]) =>
                  onChange({
                    bold: value.includes("bold"),
                    italic: value.includes("italic"),
                    underline: value.includes("underline"),
                  })
                }
              >
                {EMPHASIS_ITEMS.map((item) => (
                  <IconToggle key={item.value} {...item} />
                ))}
              </ToggleGroup>
              <div className="min-w-0 flex-1">
                <ColorPicker
                  label="Цвет текста"
                  value={style.textColor}
                  disabled={disabled}
                  onChange={(textColor) => onChange({ textColor })}
                />
              </div>
            </div>
            {/* A line's label sits centred on the line: no alignment. */}
            {!isLine && (
              <div className="flex justify-between gap-2">
                <ToggleGroup
                  aria-label="Выравнивание по горизонтали"
                  variant="outline"
                  className="min-w-0 flex-1"
                  value={[style.textAlign]}
                  disabled={disabled}
                  onValueChange={(value: string[]) => {
                    const textAlign = value[0] as TextAlign | undefined;
                    if (textAlign) {
                      onChange({ textAlign });
                    }
                  }}
                >
                  {TEXT_ALIGN_ITEMS.map((item) => (
                    <IconToggle key={item.value} {...item} />
                  ))}
                </ToggleGroup>
                <ToggleGroup
                  aria-label="Выравнивание по вертикали"
                  variant="outline"
                  className="min-w-0 flex-1"
                  value={[style.verticalAlign]}
                  disabled={disabled}
                  onValueChange={(value: string[]) => {
                    const verticalAlign = value[0] as VerticalAlign | undefined;
                    if (verticalAlign) {
                      onChange({ verticalAlign });
                    }
                  }}
                >
                  {VERTICAL_ALIGN_ITEMS.map((item) => (
                    <IconToggle key={item.value} {...item} />
                  ))}
                </ToggleGroup>
              </div>
            )}
          </Section>
        )}

        {!isLine && !isFrame && (
          <Section title="Иконки">
            {icons}
            <div className="flex gap-2">
              <ToggleGroup
                aria-label="Размер иконок"
                variant="outline"
                className="min-w-0 flex-1"
                value={[String(style.iconSize)]}
                disabled={disabled}
                onValueChange={(value: string[]) => {
                  const iconSize = Number(value[0]) as IconSize;
                  if (ICON_SIZES.includes(iconSize)) {
                    onChange({ iconSize });
                  }
                }}
              >
                {ICON_SIZES.map((size) => (
                  <Tooltip key={size}>
                    <TooltipTrigger
                      render={
                        <ToggleGroupItem
                          value={String(size)}
                          aria-label={`Размер ${size} px`}
                          className="min-w-0 flex-1 px-0 tabular-nums"
                        />
                      }
                    >
                      {size}
                    </TooltipTrigger>
                    <TooltipContent>Размер {size} px</TooltipContent>
                  </Tooltip>
                ))}
              </ToggleGroup>
            </div>
            <ToggleGroup
              aria-label="Угол иконок"
              variant="outline"
              className="w-full"
              value={[style.iconCorner]}
              disabled={disabled}
              onValueChange={(value: string[]) => {
                const iconCorner = value[0] as IconCorner | undefined;
                if (iconCorner) {
                  onChange({ iconCorner });
                }
              }}
            >
              {ICON_CORNER_ITEMS.map((item) => (
                <IconToggle key={item.value} {...item} />
              ))}
            </ToggleGroup>
          </Section>
        )}

        {hasCorners && (
          <Section title="Углы">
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
          </Section>
        )}

        {hasArrows && (
          <Section title="Маршрут">
            <ToggleGroup
              aria-label="Маршрут линии"
              variant="outline"
              orientation="vertical"
              className="w-full"
              value={[style.routing]}
              disabled={disabled}
              onValueChange={(value: string[]) => {
                const routing = value[0] as Routing | undefined;
                if (routing) {
                  onChange({ routing });
                }
              }}
            >
              {/* Named by how the line runs: "под углом" read as "slanted" and
                  was mistaken for the free line. */}
              <ToggleGroupItem value="straight" className="w-full justify-start">
                <Icon icon={IconLine} />
                Напрямую
              </ToggleGroupItem>
              <ToggleGroupItem value="orthogonal" className="w-full justify-start">
                <Icon icon={IconCornerDownRight} />
                Прямыми углами
              </ToggleGroupItem>
            </ToggleGroup>
            {onResetRouting && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      className="w-full justify-start"
                      disabled={disabled}
                      onClick={onResetRouting}
                    />
                  }
                >
                  <Icon icon={IconWand} data-icon="inline-start" />
                  Сбросить в авто
                </TooltipTrigger>
                <TooltipContent className="max-w-56">
                  Заново прицепить концы к фигурам, вернуть автоматические стороны и порядок, убрать
                  ручные изломы
                </TooltipContent>
              </Tooltip>
            )}
          </Section>
        )}

        {hasArrows && (
          <Section title="Стрелки">
            <div className="grid grid-cols-2 gap-2">
              <ChoiceSelect
                label="Начало"
                showLabel
                items={ARROW_ITEMS}
                value={style.startArrow}
                disabled={disabled}
                onChange={(startArrow) => onChange({ startArrow })}
              />
              <ChoiceSelect
                label="Конец"
                showLabel
                items={ARROW_ITEMS}
                value={style.endArrow}
                disabled={disabled}
                onChange={(endArrow) => onChange({ endArrow })}
              />
            </div>
          </Section>
        )}

        <Section title="Эффекты">
          <Label className="justify-between font-normal">
            Тень
            <Switch
              checked={style.shadow}
              disabled={disabled}
              onCheckedChange={(shadow) => onChange({ shadow })}
            />
          </Label>
        </Section>
      </ScrollArea>
    </aside>
  );
}

function PresetGrid({
  label,
  presets,
  dark,
  disabled,
  onApply,
  onDelete,
}: {
  label: string;
  presets: readonly StylePreset[];
  dark: boolean;
  disabled: boolean;
  onApply(preset: StylePreset): void;
  onDelete?(preset: StylePreset): void;
}) {
  return (
    <fieldset aria-label={label} className="m-0 grid grid-cols-8 gap-1.5 border-0 p-0">
      {presets.map((preset) => {
        const swatch = (
          <Tooltip key={preset.id}>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={preset.name}
                  disabled={disabled}
                  onClick={() => onApply(preset)}
                  className="aspect-square w-full rounded-sm outline-none transition-transform hover:scale-110 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
                  style={previewCss(preset.style, dark)}
                />
              }
            />
            <TooltipContent>
              {preset.name}
              {onDelete && <span className="text-muted-foreground"> · ПКМ — удалить</span>}
            </TooltipContent>
          </Tooltip>
        );
        if (!onDelete) {
          return swatch;
        }
        return (
          <ContextMenu key={preset.id}>
            <ContextMenuTrigger render={<div />}>{swatch}</ContextMenuTrigger>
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

// Sizes offered in the font size list; a size set elsewhere (a preset, another
// client) is listed too so the select can show it.
function sizeItems(current: number): { value: string; label: string }[] {
  const sizes = FONT_SIZES.includes(current)
    ? FONT_SIZES
    : [...FONT_SIZES, current].sort((a, b) => a - b);
  return sizes.map((size) => ({ value: String(size), label: String(size) }));
}

function IconToggle({ value, label, icon }: { value: string; label: string; icon: IconType }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <ToggleGroupItem value={value} aria-label={label} className="min-w-0 flex-1 px-0" />
        }
      >
        <Icon icon={icon} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function StrokeSample({ dash }: { dash: string | null }) {
  return (
    <svg aria-hidden="true" width="28" height="8" className="shrink-0 text-foreground">
      {dash !== null && (
        <line
          x1="2"
          y1="4"
          x2="26"
          y2="4"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={dash || undefined}
        />
      )}
    </svg>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-b p-3">
      <h2 className="text-xs font-medium text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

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
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-sm">
        <Label id={id} className="font-normal">
          {label}
        </Label>
        <span className="text-muted-foreground tabular-nums">
          {value} {unit}
        </span>
      </div>
      <Slider
        aria-labelledby={id}
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onValueChange={(next) => onChange(sliderValue(next))}
      />
    </div>
  );
}

function ChoiceSelect<T extends string, I extends { value: T; label: string }>({
  label,
  showLabel = false,
  items,
  value,
  disabled,
  onChange,
  renderItem,
}: {
  label: string;
  showLabel?: boolean;
  items: I[];
  value: T;
  disabled: boolean;
  onChange(value: T): void;
  renderItem?(item: I): ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {showLabel && (
        <Label id={id} className="text-xs font-normal text-muted-foreground">
          {label}
        </Label>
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
          className="w-full"
        >
          {/* Russian labels can be long for the 240px panel: truncate the value. */}
          <SelectValue className="min-w-0">
            {(current: T) => (
              <span className="truncate">
                {items.find((item) => item.value === current)?.label ?? current}
              </span>
            )}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {renderItem ? renderItem(item) : item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}
