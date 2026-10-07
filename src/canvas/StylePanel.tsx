import {
  IconAlignCenter,
  IconAlignLeft,
  IconAlignRight,
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconBold,
  IconItalic,
  IconLayoutAlignBottom,
  IconLayoutAlignMiddle,
  IconLayoutAlignTop,
  IconPlus,
  IconStackBack,
  IconStackBackward,
  IconStackForward,
  IconStackFront,
  IconTrash,
  IconUnderline,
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
  MAX_RADIUS,
  MAX_STROKE_WIDTH,
  MIN_STROKE_WIDTH,
  type NodeStyle,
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
  { value: "solid", label: "Solid", dash: "" },
  { value: "dashed", label: "Dashed", dash: "6 4" },
  { value: "longdash", label: "Long dash", dash: "12 5" },
  { value: "dotted", label: "Dotted", dash: "0.1 4" },
  { value: "dashdot", label: "Dash-dot", dash: "8 3 0.1 3" },
  { value: "none", label: "No border", dash: null },
];

const FILL_ITEMS: { value: FillStyle; label: string }[] = [
  { value: "none", label: "None" },
  { value: "solid", label: "Solid" },
  { value: "gradient", label: "Gradient" },
  { value: "hatch", label: "Hatch" },
  { value: "crosshatch", label: "Cross-hatch" },
  { value: "dots", label: "Dots" },
];

const DIRECTION_ITEMS: { value: GradientDirection; label: string; icon: typeof IconArrowDown }[] = [
  { value: "south", label: "Towards bottom", icon: IconArrowDown },
  { value: "north", label: "Towards top", icon: IconArrowUp },
  { value: "east", label: "Towards right", icon: IconArrowRight },
  { value: "west", label: "Towards left", icon: IconArrowLeft },
];

const ARROW_ITEMS: { value: ArrowHead; label: string }[] = [
  { value: "none", label: "None" },
  { value: "arrow", label: "Arrow" },
  { value: "triangle", label: "Triangle" },
  { value: "circle", label: "Circle" },
  { value: "diamond", label: "Diamond" },
];

const FONT_ITEMS: { value: FontFamily; label: string }[] = [
  { value: "sans", label: "Sans" },
  { value: "mono", label: "Mono" },
  { value: "serif", label: "Serif" },
];

const FONT_SIZES = [10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 96];

type IconType = typeof IconBold;

const TEXT_ALIGN_ITEMS: { value: TextAlign; label: string; icon: IconType }[] = [
  { value: "left", label: "Align left", icon: IconAlignLeft },
  { value: "center", label: "Align center", icon: IconAlignCenter },
  { value: "right", label: "Align right", icon: IconAlignRight },
];

const VERTICAL_ALIGN_ITEMS: { value: VerticalAlign; label: string; icon: IconType }[] = [
  { value: "top", label: "Align top", icon: IconLayoutAlignTop },
  { value: "middle", label: "Align middle", icon: IconLayoutAlignMiddle },
  { value: "bottom", label: "Align bottom", icon: IconLayoutAlignBottom },
];

const EMPHASIS_ITEMS: { value: "bold" | "italic" | "underline"; label: string; icon: IconType }[] =
  [
    { value: "bold", label: "Bold", icon: IconBold },
    { value: "italic", label: "Italic", icon: IconItalic },
    { value: "underline", label: "Underline", icon: IconUnderline },
  ];

const ARRANGE_ITEMS: { op: ArrangeOp; label: string; shortcut: string; icon: IconType }[] = [
  { op: "front", label: "Bring to front", shortcut: "⌥⌘]", icon: IconStackFront },
  { op: "forward", label: "Bring forward", shortcut: "⌘]", icon: IconStackForward },
  { op: "backward", label: "Send backward", shortcut: "⌘[", icon: IconStackBackward },
  { op: "back", label: "Send to back", shortcut: "⌥⌘[", icon: IconStackBack },
];

const TITLES: Record<StyleTarget, string> = {
  any: "New shapes",
  rect: "Rectangle",
  ellipse: "Ellipse",
  triangle: "Triangle",
  line: "Line",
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
  // Overrides the heading (e.g. "3 selected").
  title?: string;
  // Z-order actions; shown only when something is selected.
  onArrange?(op: ArrangeOp): void;
  style: NodeStyle;
  disabled: boolean;
  onChange(patch: Partial<NodeStyle>): void;
  // Presets saved in the project (shared by its members).
  projectPresets: readonly StylePreset[];
  onSavePreset(): void;
  onDeletePreset(preset: StylePreset): void;
}

export function StylePanel({
  target,
  title,
  onArrange,
  style,
  disabled,
  onChange,
  projectPresets,
  onSavePreset,
  onDeletePreset,
}: StylePanelProps) {
  const dark = useTheme().resolvedTheme === "dark";
  const isLine = target === "line";
  // Lines use the radius for their bends.
  const hasCorners = target !== "ellipse";
  const hasArrows = isLine || target === "any";
  const strokeItems = isLine ? STROKE_ITEMS.filter((item) => item.value !== "none") : STROKE_ITEMS;

  return (
    <aside
      aria-label="Properties"
      className="flex h-full w-60 shrink-0 flex-col border-l bg-background"
    >
      <div className="flex h-10 shrink-0 items-center border-b px-3 text-sm font-semibold">
        {title ?? TITLES[target]}
      </div>
      <ScrollArea className="min-h-0 flex-1">
        {onArrange && (
          <Section title="Arrange">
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
        <Section title="Styles">
          <PresetGrid
            label="Built-in styles"
            presets={BUILT_IN_PRESETS}
            dark={dark}
            disabled={disabled}
            onApply={(preset) => onChange(preset.style)}
          />
          <div className="flex items-center justify-between">
            <h3 className="text-xs text-muted-foreground">Project styles</h3>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Save current style"
                    disabled={disabled}
                    onClick={onSavePreset}
                  />
                }
              >
                <Icon icon={IconPlus} />
              </TooltipTrigger>
              <TooltipContent>Save current style</TooltipContent>
            </Tooltip>
          </div>
          {projectPresets.length > 0 ? (
            <PresetGrid
              label="Project styles"
              presets={projectPresets}
              dark={dark}
              disabled={disabled}
              onApply={(preset) => onChange(preset.style)}
              onDelete={onDeletePreset}
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              Save a style to reuse it across the project.
            </p>
          )}
        </Section>

        <Section title="Border">
          <ColorPicker
            label="Border color"
            value={style.strokeColor}
            disabled={disabled}
            onChange={(strokeColor) => onChange({ strokeColor })}
          />
          <ChoiceSelect
            label="Border style"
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
            label="Width"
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
          <Section title="Fill">
            <ColorPicker
              label="Fill color"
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
              label="Fill style"
              items={FILL_ITEMS}
              value={style.fillStyle}
              disabled={disabled}
              onChange={(fillStyle) => onChange({ fillStyle })}
            />
            {style.fillStyle === "gradient" && (
              <>
                <ColorPicker
                  label="Gradient color"
                  value={style.gradientColor}
                  autoCss={toCss(resolveGradientEnd({ ...style, gradientColor: "auto" }, dark))}
                  disabled={disabled}
                  onChange={(gradientColor) => onChange({ gradientColor })}
                />
                <ToggleGroup
                  aria-label="Gradient direction"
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

        {!isLine && (
          <Section title="Text">
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <ChoiceSelect
                  label="Font"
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
                  label="Font size"
                  items={sizeItems(style.fontSize)}
                  value={String(style.fontSize)}
                  disabled={disabled}
                  onChange={(size) => onChange({ fontSize: Number(size) })}
                />
              </div>
            </div>
            <div className="flex gap-2">
              <ToggleGroup
                aria-label="Emphasis"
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
                  label="Text color"
                  value={style.textColor}
                  disabled={disabled}
                  onChange={(textColor) => onChange({ textColor })}
                />
              </div>
            </div>
            <div className="flex justify-between gap-2">
              <ToggleGroup
                aria-label="Horizontal alignment"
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
                aria-label="Vertical alignment"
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
          </Section>
        )}

        {hasCorners && (
          <Section title="Corners">
            <SliderRow
              label="Radius"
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
          <Section title="Arrows">
            <div className="grid grid-cols-2 gap-2">
              <ChoiceSelect
                label="Start"
                showLabel
                items={ARROW_ITEMS}
                value={style.startArrow}
                disabled={disabled}
                onChange={(startArrow) => onChange({ startArrow })}
              />
              <ChoiceSelect
                label="End"
                showLabel
                items={ARROW_ITEMS}
                value={style.endArrow}
                disabled={disabled}
                onChange={(endArrow) => onChange({ endArrow })}
              />
            </div>
          </Section>
        )}

        <Section title="Effects">
          <Label className="justify-between font-normal">
            Shadow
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
              {onDelete && <span className="text-muted-foreground"> · right-click to delete</span>}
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
                Delete “{preset.name}”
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
          <SelectValue />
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
