import { IconLineDashed, IconLineDotted, IconMinus } from "@tabler/icons-react";
import { type ReactNode, useId } from "react";
import { Icon } from "@/components/icon";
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
import { ColorPicker } from "./ColorPicker";
import type { CanvasNode } from "./geometry";
import {
  type ArrowHead,
  type FillStyle,
  MAX_RADIUS,
  MAX_STROKE_WIDTH,
  MIN_STROKE_WIDTH,
  type NodeStyle,
  type StrokeStyle,
} from "./style";

// What the panel edits: the selected node's type, or "any" for the defaults
// of new nodes when nothing is selected.
export type StyleTarget = CanvasNode["type"] | "any";

const STROKE_STYLE_ITEMS: { value: StrokeStyle; label: string; icon: typeof IconMinus }[] = [
  { value: "solid", label: "Solid", icon: IconMinus },
  { value: "dashed", label: "Dashed", icon: IconLineDashed },
  { value: "dotted", label: "Dotted", icon: IconLineDotted },
];

const FILL_ITEMS: { value: FillStyle; label: string }[] = [
  { value: "none", label: "None" },
  { value: "solid", label: "Solid" },
  { value: "hatch", label: "Hatch" },
  { value: "crosshatch", label: "Cross-hatch" },
  { value: "dots", label: "Dots" },
];

const ARROW_ITEMS: { value: ArrowHead; label: string }[] = [
  { value: "none", label: "None" },
  { value: "arrow", label: "Arrow" },
  { value: "triangle", label: "Triangle" },
  { value: "circle", label: "Circle" },
  { value: "diamond", label: "Diamond" },
];

const TITLES: Record<StyleTarget, string> = {
  any: "New shapes",
  rect: "Rectangle",
  ellipse: "Ellipse",
  triangle: "Triangle",
  line: "Line",
};

const sliderValue = (value: number | readonly number[]) =>
  typeof value === "number" ? value : (value[0] ?? 0);

export function StylePanel({
  target,
  style,
  disabled,
  onChange,
}: {
  target: StyleTarget;
  style: NodeStyle;
  disabled: boolean;
  onChange(patch: Partial<NodeStyle>): void;
}) {
  const hasFill = target !== "line";
  const hasCorners = target === "rect" || target === "triangle" || target === "any";
  const hasArrows = target === "line" || target === "any";

  return (
    <aside
      aria-label="Properties"
      className="flex h-full w-60 shrink-0 flex-col border-l bg-background"
    >
      <div className="flex h-10 shrink-0 items-center border-b px-3 text-sm font-semibold">
        {TITLES[target]}
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <Section title="Stroke">
          <ColorPicker
            label="Stroke color"
            value={style.strokeColor}
            disabled={disabled}
            onChange={(strokeColor) => onChange({ strokeColor })}
          />
          <SliderRow
            label="Width"
            value={style.strokeWidth}
            unit="px"
            min={MIN_STROKE_WIDTH}
            max={MAX_STROKE_WIDTH}
            step={1}
            disabled={disabled}
            onChange={(strokeWidth) => onChange({ strokeWidth })}
          />
          <ToggleGroup
            aria-label="Stroke style"
            variant="outline"
            className="w-full"
            value={[style.strokeStyle]}
            disabled={disabled}
            onValueChange={(value: string[]) => {
              const strokeStyle = value[0] as StrokeStyle | undefined;
              if (strokeStyle) {
                onChange({ strokeStyle });
              }
            }}
          >
            {STROKE_STYLE_ITEMS.map((item) => (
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
        </Section>

        {hasFill && (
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

function ChoiceSelect<T extends string>({
  label,
  showLabel = false,
  items,
  value,
  disabled,
  onChange,
}: {
  label: string;
  showLabel?: boolean;
  items: { value: T; label: string }[];
  value: T;
  disabled: boolean;
  onChange(value: T): void;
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
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}
