import { IconPlus, IconTrash, IconX } from "@tabler/icons-react";
import { cn } from "cn";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { useCreateProjectColor, useDeleteProjectColor, useProjectColors } from "@/api/queries";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import {
  ColorPickerAlphaSlider,
  ColorPickerArea,
  ColorPickerEyeDropper,
  ColorPickerHueSlider,
  ColorPicker as ColorPickerRoot,
} from "@/components/ui/color-picker";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { toastError } from "@/lib/notify";
import { panelAnchor } from "./panel-anchor";
import {
  colorAlpha,
  colorToCss,
  normalizeHex,
  PALETTE,
  PALETTE_GRID,
  resolveColor,
  toCss,
  withAlpha,
} from "./style";

// Names of the previous palette's colours, still used by existing diagrams.
const LEGACY_NAMES: Record<string, string> = {
  "#a1a1aa": "Серый",
  "#8fb0d9": "Синий",
  "#94c4a0": "Зелёный",
  "#e8b27d": "Оранжевый",
  "#dcc274": "Жёлтый",
  "#e39d9d": "Красный",
  "#b9a3d6": "Фиолетовый",
  "#f4f4f5": "Светло-серый",
  "#eaf2fd": "Голубой",
  "#edf7ef": "Светло-зелёный",
  "#fdf3e7": "Персиковый",
  "#fefae8": "Кремовый",
  "#fdeeee": "Розовый",
  "#f4eefb": "Лавандовый",
};

const RECENT_MAX = 8;

export function colorName(value: string): string {
  if (value === "auto") {
    return "Авто";
  }
  const base = value.slice(0, 7).toLowerCase();
  const name =
    PALETTE.find((swatch) => swatch.value === value)?.name ??
    (value.length === 7 ? LEGACY_NAMES[base] : undefined);
  if (name) {
    return name;
  }
  const alpha = colorAlpha(value);
  return alpha < 1 ? `${base.toUpperCase()} · ${Math.round(alpha * 100)}%` : value.toUpperCase();
}

const isCustom = (value: string) => value.startsWith("#") && colorName(value).startsWith("#");

// The project the picker saves «Цвета проекта» to; without it that row is
// hidden. `canEdit`: may save and delete them.
export const ColorProjectContext = createContext<{ projectId: string; canEdit: boolean } | null>(
  null,
);

// Colours picked lately (any picker in this browser), newest first.
const useRecentColors = create<{ colors: string[]; add(color: string): void }>()(
  persist(
    (set) => ({
      colors: [],
      add: (color) =>
        set((state) => ({
          colors: [color, ...state.colors.filter((other) => other !== color)].slice(0, RECENT_MAX),
        })),
    }),
    {
      name: "scribble-recent-colors",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ colors }) => ({ colors }),
    },
  ),
);

// "rgb(...)" / "rgba(...)" from the picker → "#rrggbb" / "#rrggbbaa".
function fromCssColor(css: string): string | null {
  const match = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)$/.exec(css);
  if (!match) {
    return normalizeHex(css);
  }
  const [r, g, b] = [match[1], match[2], match[3]].map((part) => Number(part));
  const hex = toCss(((r as number) << 16) | ((g as number) << 8) | (b as number));
  return withAlpha(hex, match[4] === undefined ? 1 : Number(match[4]));
}

function toCssColor(value: string): string {
  const rgb = resolveColor(value, false);
  const alpha = colorAlpha(value);
  return `rgba(${(rgb >> 16) & 0xff}, ${(rgb >> 8) & 0xff}, ${rgb & 0xff}, ${Math.round(alpha * 1000) / 1000})`;
}

// Two colours within a unit per channel (and 1% opacity) of each other.
function nearlySame(a: string, b: string): boolean {
  const x = resolveColor(a, false);
  const y = resolveColor(b, false);
  const channel = (c: number, shift: number) => (c >> shift) & 0xff;
  return (
    [16, 8, 0].every((shift) => Math.abs(channel(x, shift) - channel(y, shift)) <= 1) &&
    Math.abs(colorAlpha(a) - colorAlpha(b)) <= 0.01
  );
}

// A colour sample; translucent colours show over a checkerboard.
function Sample({ value, className }: { value: string; className?: string }) {
  return (
    <span
      className={cn(
        "relative shrink-0 overflow-hidden border border-foreground/15 bg-[repeating-conic-gradient(#d6d1ce_0_25%,#fff_0_50%)] bg-size-[8px_8px]",
        className,
      )}
    >
      <span className="absolute inset-0" style={{ background: colorToCss(value, false) }} />
    </span>
  );
}

// The colour field of the properties panel and its popover: the palette,
// recent colours, the project's colours and a custom colour (area, hue,
// transparency, eyedropper, HEX). Values are print colours ("ink", "paper",
// #rrggbb or #rrggbbaa). With `autoCss`, an «Авто» choice (value "auto") is
// offered, previewed as `autoCss`. `mixed`: the selection has several
// colours (the field reads «Смешано» until one is picked); `hex`: the field
// writes the colour as HEX (the text colour, as in the design).
export function ColorPicker({
  label,
  value,
  autoCss,
  mixed = false,
  hex = false,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  autoCss?: string;
  mixed?: boolean;
  hex?: boolean;
  disabled?: boolean;
  onChange(value: string): void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const anchor = useMemo(() => panelAnchor(() => trigger.current), []);
  const addRecent = useRecentColors((state) => state.add);
  const atOpen = useRef(value);
  const shown = mixed
    ? "Смешано"
    : hex && value !== "auto"
      ? colorToCss(value, false).toUpperCase()
      : colorName(value);

  // Closing after a change remembers the colour among the recent ones.
  const onOpenChange = (next: boolean) => {
    if (next) {
      atOpen.current = value;
    } else if (value !== atOpen.current && value !== "auto") {
      addRecent(value);
    }
    setOpen(next);
  };
  // A swatch is remembered right away; a custom colour (dragged through many
  // values) when the popover closes.
  const pick = (next: string) => {
    if (next !== "auto") {
      addRecent(next);
      atOpen.current = next;
    }
    if (next !== value || mixed) {
      onChange(next);
    }
  };
  const pickCustom = (next: string) => {
    if (next !== value || mixed) {
      onChange(next);
    }
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <Button
            ref={trigger}
            variant="outline"
            className="w-full justify-start gap-1.75 border-input bg-background px-2 font-normal text-[13px] inset-shadow-field hover:bg-background aria-expanded:border-ring aria-expanded:bg-background dark:border-input dark:bg-background dark:hover:bg-background"
            aria-label={`${label}: ${shown}`}
            title={shown}
            disabled={disabled}
          />
        }
      >
        {mixed ? (
          <span className="size-4 shrink-0 rounded-[4px] border border-foreground/25 border-dashed" />
        ) : value === "auto" && autoCss ? (
          <span
            className="size-4 shrink-0 rounded-[4px] border border-foreground/15"
            style={{ background: autoCss }}
          />
        ) : (
          <Sample value={value} className="size-4 rounded-[4px]" />
        )}
        <span
          className={cn(
            "truncate",
            mixed
              ? "text-muted-foreground"
              : (hex || isCustom(value)) && value !== "auto" && "font-mono text-xs",
          )}
        >
          {shown}
        </span>
      </PopoverTrigger>
      {/* Beside the panel, as the design draws it (panel-anchor.ts). */}
      <PopoverContent
        side="left"
        align="center"
        sideOffset={10}
        anchor={anchor}
        className="w-62.5 gap-3 rounded-xl p-3"
      >
        <div className="-mb-0.5 flex items-center justify-between gap-2">
          <span className="font-semibold text-[13px]">{label}</span>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={() => onOpenChange(false)}
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Icon icon={IconX} className="size-4" />
          </button>
        </div>
        {autoCss && (
          <Button
            variant={value === "auto" ? "secondary" : "outline"}
            aria-pressed={value === "auto"}
            className="justify-start"
            onClick={() => pick("auto")}
          >
            <span className="size-4 shrink-0 rounded-sm border" style={{ background: autoCss }} />
            Авто
          </Button>
        )}
        <Section title="Палитра схем">
          <Swatches label={label} colors={PALETTE_GRID} value={value} onPick={pick} />
        </Section>
        <RecentColors value={value} onPick={pick} />
        <ProjectColors value={value} onPick={pick} />
        <CustomColor value={value} onChange={pickCustom} />
      </PopoverContent>
    </Popover>
  );
}

function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex h-4 items-center justify-between">
        <h3 className="text-[11px] text-muted-foreground">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Swatch({
  color,
  selected,
  onPick,
}: {
  color: string;
  selected: boolean;
  onPick(color: string): void;
}) {
  return (
    <button
      type="button"
      aria-label={colorName(color)}
      aria-pressed={selected}
      title={colorName(color)}
      onClick={() => onPick(color)}
      className={cn(
        "rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        selected && "ring-2 ring-ring ring-offset-1 ring-offset-popover",
      )}
    >
      <Sample value={color} className="block size-6 rounded-md" />
    </button>
  );
}

function Swatches({
  label,
  colors,
  value,
  onPick,
}: {
  label: string;
  colors: readonly string[];
  value: string;
  onPick(color: string): void;
}) {
  return (
    <fieldset aria-label={label} className="m-0 grid grid-cols-8 gap-1.5 border-0 p-0">
      {colors.map((color) => (
        <Swatch key={color} color={color} selected={color === value} onPick={onPick} />
      ))}
    </fieldset>
  );
}

function RecentColors({ value, onPick }: { value: string; onPick(color: string): void }) {
  const colors = useRecentColors((state) => state.colors);
  return (
    <Section title="Последние">
      {colors.length === 0 ? (
        <RecentEmpty />
      ) : (
        <div className="grid grid-cols-8 gap-1.5">
          {colors.map((color) => (
            <Swatch key={color} color={color} selected={color === value} onPick={onPick} />
          ))}
        </div>
      )}
    </Section>
  );
}

// No recent colours yet: what will appear here.
export function RecentEmpty() {
  return <p className="text-[11px] text-muted-foreground">Пока нет</p>;
}

function ProjectColors({ value, onPick }: { value: string; onPick(color: string): void }) {
  const project = useContext(ColorProjectContext);
  if (!project) {
    return null;
  }
  return <ProjectColorsList {...project} value={value} onPick={onPick} />;
}

function ProjectColorsList({
  projectId,
  canEdit,
  value,
  onPick,
}: {
  projectId: string;
  canEdit: boolean;
  value: string;
  onPick(color: string): void;
}) {
  const colors = useProjectColors(projectId);
  const create = useCreateProjectColor(projectId);
  const remove = useDeleteProjectColor(projectId);
  const savable = value.startsWith("#") && !colors.data?.some((item) => item.color === value);
  return (
    <Section
      title="Цвета проекта"
      aside={
        canEdit && (
          <button
            type="button"
            disabled={!savable || create.isPending}
            onClick={() =>
              create.mutate(value, {
                onError: (error) => toastError(error, "Не удалось сохранить цвет"),
              })
            }
            className="flex items-center gap-0.5 font-medium text-[11px] text-primary outline-none hover:underline focus-visible:underline disabled:pointer-events-none disabled:opacity-50"
          >
            <Icon icon={IconPlus} className="size-3" />
            Сохранить текущий
          </button>
        )
      }
    >
      {colors.data?.length ? (
        <div className="grid grid-cols-8 gap-1.5">
          {colors.data.map((item) =>
            canEdit ? (
              <ContextMenu key={item.id}>
                <ContextMenuTrigger render={<div className="flex" />}>
                  <Swatch color={item.color} selected={item.color === value} onPick={onPick} />
                </ContextMenuTrigger>
                <ContextMenuContent>
                  <ContextMenuItem
                    variant="destructive"
                    onClick={() =>
                      remove.mutate(item.id, {
                        onSuccess: () => toast.success("Цвет удалён из проекта"),
                        onError: (error) => toastError(error, "Не удалось удалить цвет"),
                      })
                    }
                  >
                    <Icon icon={IconTrash} />
                    Удалить из проекта
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            ) : (
              <Swatch
                key={item.id}
                color={item.color}
                selected={item.color === value}
                onPick={onPick}
              />
            ),
          )}
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground">Пока нет</p>
      )}
    </Section>
  );
}

// Area (saturation × brightness), hue and transparency sliders, the screen
// eyedropper (where the browser has one), HEX and opacity fields.
// `compact`: only the area and sliders (the text toolbar has its own HEX).
export function CustomColor({
  value,
  onChange,
  compact = false,
}: {
  value: string;
  onChange(color: string): void;
  compact?: boolean;
}) {
  const fixed = value === "auto" ? "#ffffff" : value;
  const base = toCss(resolveColor(fixed, false));
  const alpha = colorAlpha(fixed);
  // The picker may call back with a handler from an earlier render: compare
  // with the latest value.
  const latest = useRef(fixed);
  latest.current = fixed;
  const picker = (
    <ColorPickerRoot
      inline
      format="rgb"
      value={toCssColor(fixed)}
      onValueChange={(css) => {
        const next = fromCssColor(css);
        // The picker echoes a new value back through HSV, off by a unit or
        // so: that is not a change (it would overwrite a picked swatch).
        if (next && !nearlySame(next, latest.current)) {
          onChange(next);
        }
      }}
      className="flex flex-col gap-2"
    >
      <ColorPickerArea className="h-28 rounded-md" />
      <div className="flex items-center gap-2">
        <Tooltip>
          <TooltipTrigger
            render={
              <ColorPickerEyeDropper
                variant="outline"
                size="icon"
                aria-label="Взять цвет с экрана"
                className="shrink-0"
              />
            }
          />
          <TooltipContent>Взять цвет с экрана</TooltipContent>
        </Tooltip>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <ColorPickerHueSlider />
          <ColorPickerAlphaSlider />
        </div>
      </div>
    </ColorPickerRoot>
  );
  if (compact) return picker;
  return (
    <Section title="Свой цвет">
      {picker}
      <div className="flex gap-1.5">
        <HexField key={base} initial={base} onCommit={(hex) => onChange(withAlpha(hex, alpha))} />
        <AlphaField
          key={alpha}
          initial={alpha}
          onCommit={(next) => onChange(withAlpha(base, next))}
        />
      </div>
    </Section>
  );
}

function HexField({ initial, onCommit }: { initial: string; onCommit(hex: string): void }) {
  const [draft, setDraft] = useState(initial.toUpperCase());
  const hex = normalizeHex(draft);
  const commit = () => {
    if (hex && hex.slice(0, 7) !== initial) {
      onCommit(hex.slice(0, 7));
    } else {
      setDraft(initial.toUpperCase());
    }
  };
  return (
    <Input
      aria-label="Цвет в HEX"
      aria-invalid={hex === null}
      value={draft}
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => event.key === "Enter" && commit()}
      className="min-w-0 flex-1 font-mono text-xs uppercase"
    />
  );
}

function AlphaField({ initial, onCommit }: { initial: number; onCommit(alpha: number): void }) {
  const [draft, setDraft] = useState(String(Math.round(initial * 100)));
  useEffect(() => setDraft(String(Math.round(initial * 100))), [initial]);
  const commit = () => {
    const percent = Number(draft);
    if (Number.isFinite(percent) && draft.trim() !== "") {
      const next = Math.min(100, Math.max(0, Math.round(percent))) / 100;
      if (Math.abs(next - initial) > 0.004) {
        onCommit(next);
        return;
      }
    }
    setDraft(String(Math.round(initial * 100)));
  };
  return (
    <div className="flex h-8 w-17 shrink-0 items-center rounded-lg border border-input bg-background pr-2 text-xs inset-shadow-field focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
      <input
        aria-label="Непрозрачность, %"
        inputMode="numeric"
        value={draft}
        onChange={(event) => setDraft(event.target.value.replace(/[^\d]/g, ""))}
        onBlur={commit}
        onKeyDown={(event) => event.key === "Enter" && commit()}
        className="w-0 min-w-0 flex-1 bg-transparent pl-2 tabular-nums outline-none"
      />
      <span className="text-muted-foreground">%</span>
    </div>
  );
}
