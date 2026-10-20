import { IconRectangle, IconRectangleVertical } from "@tabler/icons-react";
import { useEffect, useId, useState } from "react";
import { Icon } from "@/components/icon";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  FORMAT_INFO,
  formatFieldLabel,
  formatListSize,
  type Orientation,
  type PaperFormat,
  PRINT_MARGINS,
  SHEET_FORMATS,
  type SheetCorner,
  type SheetFormat,
} from "./frames";
import type { LegendRow, LegendSettings } from "./legend";
import {
  ChoiceSelect,
  CommitInput,
  LineKindSample,
  Section,
  Segmented,
  Stepper,
  SwitchRow,
} from "./StylePanel";
import {
  type FrameStamp,
  STAMP_STATUS_INFO,
  STAMP_STATUSES,
  type StampFields,
  type StampValues,
} from "./stamp";

// The frame panel's sheet (the design's 5.1–5.4): «Размер» — its format,
// orientation and size — and «Оформление листа» — its stamp, legend and
// print margins (frames.ts, stamp.ts, legend.ts).

export interface SheetPanel {
  format: SheetFormat;
  orientation: Orientation;
  width: number;
  height: number;
  bounds: boolean;
  margins: number | null;
  // A top-level frame: its stamp and legend can be switched on.
  decor: boolean;
  stamp: { fields: FrameStamp; values: StampValues } | null;
  legend: { settings: LegendSettings; rows: readonly LegendRow[] } | null;
  // Without a legend of its own: the sheet whose legend shows here too.
  repeated: string | null;
  onFormat(format: SheetFormat): void;
  onOrientation(orientation: Orientation): void;
  onSize(size: { width?: number; height?: number }): void;
  onBounds(on: boolean): void;
  onMargins(mm: number | null): void;
  onStamp(on: boolean): void;
  onStampChange(
    patch: Partial<Record<keyof StampFields, string | boolean | undefined>> & {
      corner?: SheetCorner;
    },
  ): void;
  onLegend(on: boolean): void;
  onLegendChange(patch: {
    corner?: SheetCorner;
    brief?: boolean;
    hidden?: string[];
    auto?: boolean;
    repeat?: boolean;
  }): void;
}

const LABEL = "w-18 shrink-0 text-muted-foreground text-xs";

const PAPER = SHEET_FORMATS.filter((format) => FORMAT_INFO[format].group === "paper");
const SCREEN = SHEET_FORMATS.filter((format) => FORMAT_INFO[format].group === "screen");
const FORMAT_ITEMS = [
  ...SHEET_FORMATS.map((format) => ({
    value: format as SheetFormat,
    label: FORMAT_INFO[format].name,
  })),
  { value: "custom" as SheetFormat, label: "Свой размер" },
];

const CORNER_ITEMS = [
  { value: "left", label: "В левом нижнем углу", content: <span className="text-xs">Слева</span> },
  {
    value: "right",
    label: "В правом нижнем углу",
    content: <span className="text-xs">Справа</span>,
  },
];

// «Размер»: the format (paper in mm, screens in px, or «Свой размер» — what
// dragging an edge makes it), the orientation, the size in px and whether
// the sheet's bounds show while editing.
export function SheetSizeSection({ sheet, disabled }: { sheet: SheetPanel; disabled: boolean }) {
  return (
    <Section title="Размер">
      <div className="flex items-center gap-2">
        <span className={LABEL}>Формат</span>
        <Select
          items={FORMAT_ITEMS}
          value={sheet.format}
          disabled={disabled}
          onValueChange={(next) => next && sheet.onFormat(next as SheetFormat)}
        >
          <SelectTrigger
            aria-label="Формат"
            className="min-w-0 flex-1 gap-1 pr-1 pl-2 text-[12.5px] [&>svg]:flex-none"
          >
            <SelectValue className="min-w-0">
              {(value: SheetFormat) => (
                <span className="truncate">{formatFieldLabel(value, sheet.orientation)}</span>
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent className="min-w-56">
            <SelectGroup>
              <SelectLabel>Бумага</SelectLabel>
              {PAPER.map((format) => (
                <FormatItem key={format} format={format} />
              ))}
            </SelectGroup>
            <SelectSeparator />
            <SelectGroup>
              <SelectLabel>Экран</SelectLabel>
              {SCREEN.map((format) => (
                <FormatItem key={format} format={format} />
              ))}
            </SelectGroup>
            <SelectSeparator />
            <SelectGroup>
              <SelectItem value="custom">
                <span className="flex-1">Свой размер</span>
                <span className="text-muted-foreground text-xs">тянуть за край</span>
              </SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center gap-2">
        <span className={LABEL}>Ориентация</span>
        <Segmented
          label="Ориентация листа"
          className="min-w-0 flex-1"
          value={[sheet.orientation]}
          disabled={disabled}
          onChange={([next]) => next && sheet.onOrientation(next as Orientation)}
          items={[
            {
              value: "landscape",
              label: "Альбомная",
              content: (
                <span className="flex items-center gap-1 text-xs">
                  <Icon icon={IconRectangle} className="size-3.5 flex-none" />
                  Альбомная
                </span>
              ),
            },
            {
              value: "portrait",
              label: "Книжная",
              content: (
                <span className="flex items-center gap-1 text-xs">
                  <Icon icon={IconRectangleVertical} className="size-3.5 flex-none" />
                  Книжная
                </span>
              ),
            },
          ]}
        />
      </div>
      <div className="flex items-center gap-2">
        <span className={LABEL}>Размер</span>
        <div className="flex min-w-0 flex-1 gap-1.5">
          <PixelField
            label="Ширина листа"
            prefix="W"
            value={sheet.width}
            disabled={disabled}
            onCommit={(width) => sheet.onSize({ width })}
          />
          <PixelField
            label="Высота листа"
            prefix="H"
            value={sheet.height}
            disabled={disabled}
            onCommit={(height) => sheet.onSize({ height })}
          />
        </div>
      </div>
      <SwitchRow
        label="Показывать границы листа"
        hint="поля и формат над листом"
        checked={sheet.bounds}
        disabled={disabled}
        onChange={sheet.onBounds}
      />
    </Section>
  );
}

// A format in the list: its name, and its size (paper in mm, portrait;
// screens in px).
function FormatItem({ format }: { format: PaperFormat }) {
  return (
    <SelectItem value={format}>
      <span className="flex-1">{FORMAT_INFO[format].name}</span>
      <span className="font-mono text-muted-foreground text-xs tabular-nums">
        {formatListSize(format)}
      </span>
    </SelectItem>
  );
}

// A size in whole px, after its letter («W 1587»); committed on Enter or
// leaving the field.
function PixelField({
  label,
  prefix,
  value,
  disabled,
  onCommit,
}: {
  label: string;
  prefix: string;
  value: number;
  disabled: boolean;
  onCommit(value: number): void;
}) {
  const [draft, setDraft] = useState(String(Math.round(value)));
  useEffect(() => setDraft(String(Math.round(value))), [value]);
  const commit = () => {
    const next = Number.parseInt(draft, 10);
    if (Number.isFinite(next) && next > 0 && next !== Math.round(value)) onCommit(next);
    else setDraft(String(Math.round(value)));
  };
  return (
    <div className="relative min-w-0 flex-1">
      <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 font-mono text-[11px] text-muted-foreground">
        {prefix}
      </span>
      <Input
        aria-label={label}
        inputMode="numeric"
        value={draft}
        disabled={disabled}
        className="pl-6 font-mono text-[12.5px] tabular-nums"
        onChange={(event) => setDraft(event.target.value.replace(/\D/g, ""))}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          } else if (event.key === "Escape") {
            setDraft(String(Math.round(value)));
            event.currentTarget.blur();
          }
        }}
      />
    </div>
  );
}

// «Оформление листа»: the stamp (its corner and fields), the legend (its
// corner, rows, view and «На каждом листе») and the print margins.
export function SheetDecorSection({ sheet, disabled }: { sheet: SheetPanel; disabled: boolean }) {
  return (
    <Section title="Оформление листа">
      <SwitchRow
        label="Штамп"
        hint="проект, автор, версия, дата"
        checked={sheet.stamp !== null}
        disabled={disabled}
        onChange={sheet.onStamp}
      />
      {sheet.stamp && <StampFieldsBlock sheet={sheet} disabled={disabled} />}
      <div className="mt-1 border-sidebar-border border-t pt-2">
        <SwitchRow
          label="Легенда"
          hint={
            sheet.legend || !sheet.repeated
              ? "из линий и элементов на фрейме"
              : `с листа «${sheet.repeated}»`
          }
          checked={sheet.legend !== null}
          disabled={disabled}
          onChange={sheet.onLegend}
        />
      </div>
      {sheet.legend && <LegendBlock sheet={sheet} disabled={disabled} />}
      <div className="mt-1 border-sidebar-border border-t pt-2">
        <SwitchRow
          label="Поля печати"
          hint="штамп и легенда внутри них"
          checked={sheet.margins !== null}
          disabled={disabled}
          onChange={(on) => sheet.onMargins(on ? PRINT_MARGINS.default : null)}
        />
      </div>
      {sheet.margins !== null && (
        <div className="flex items-center gap-2">
          <span className={LABEL}>Ширина</span>
          <Stepper
            label="Ширина полей печати"
            className="w-24"
            value={sheet.margins}
            unit="мм"
            min={PRINT_MARGINS.min}
            max={PRINT_MARGINS.max}
            increment={PRINT_MARGINS.step}
            disabled={disabled}
            onChange={(mm) => sheet.onMargins(mm)}
          />
        </div>
      )}
    </Section>
  );
}

// The stamp's corner, view and fields (empty «Схема» and «Проект» show
// their defaults — the frame's and the project's names — as placeholders).
function StampFieldsBlock({ sheet, disabled }: { sheet: SheetPanel; disabled: boolean }) {
  const dateId = useId();
  const stamp = sheet.stamp;
  if (!stamp) return null;
  const { fields, values } = stamp;
  const onChange = sheet.onStampChange;
  return (
    <>
      <div className="flex items-center gap-2">
        <span className={LABEL}>Угол</span>
        <Segmented
          label="Угол штампа"
          className="min-w-0 flex-1"
          value={[fields.corner]}
          disabled={disabled}
          onChange={([next]) => next && onChange({ corner: next as SheetCorner })}
          items={CORNER_ITEMS}
        />
      </div>
      <div className="flex items-center gap-2">
        <span className={LABEL}>Вид</span>
        <Segmented
          label="Вид штампа"
          className="min-w-0 flex-1"
          value={[fields.line ? "line" : "full"]}
          disabled={disabled}
          onChange={([next]) => next && onChange({ line: next === "line" })}
          items={[
            {
              value: "full",
              label: "Полный — таблица в углу листа",
              content: <span className="text-xs">Полный</span>,
            },
            {
              value: "line",
              label: "Строка — вдоль низа листа",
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
        <span className={LABEL}>Статус</span>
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
        <label htmlFor={dateId} className={LABEL}>
          Дата
        </label>
        <Input
          id={dateId}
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
    </>
  );
}

// The legend's corner, gathering, rows (checkboxes and counts), view and
// «На каждом листе».
function LegendBlock({ sheet, disabled }: { sheet: SheetPanel; disabled: boolean }) {
  const base = useId();
  const legend = sheet.legend;
  if (!legend) return null;
  const { settings } = legend;
  const onChange = sheet.onLegendChange;
  const auto = !settings.rows;
  const rows = settings.rows ?? legend.rows;
  const hidden = new Set(settings.hidden ?? []);
  return (
    <>
      <div className="flex items-center gap-2">
        <span className={LABEL}>Угол</span>
        <Segmented
          label="Угол легенды"
          className="min-w-0 flex-1"
          value={[settings.corner]}
          disabled={disabled}
          onChange={([next]) => next && onChange({ corner: next as SheetCorner })}
          items={CORNER_ITEMS}
        />
      </div>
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
              <span className="flex w-4.5 flex-none justify-center">
                <span className="size-2.5 rounded-full bg-[#57504b]" />
              </span>
            ) : row.swatch.kind === "line" ? (
              <span className="flex-none text-[#57504b]">
                <LineKindSample kind={row.swatch.line} width={24} />
              </span>
            ) : (
              <span
                className="h-3 w-4.5 flex-none rounded-[2px] border"
                style={{ background: row.swatch.fill, borderColor: row.swatch.stroke }}
              />
            )}
            <span className="min-w-0 flex-1 truncate" title={row.label}>
              {row.label}
            </span>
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
        <span className={LABEL}>Вид</span>
        <Segmented
          label="Вид легенды"
          className="min-w-0 flex-1"
          value={[settings.view === "brief" ? "brief" : "full"]}
          disabled={disabled}
          onChange={([next]) => next && onChange({ brief: next === "brief" })}
          items={[
            {
              value: "full",
              label: "Полная — разделы рядом, с заголовками",
              content: <span className="text-xs">Полная</span>,
            },
            {
              value: "brief",
              label: "Краткая — одним столбцом, без заголовков",
              content: <span className="text-xs">Краткая</span>,
            },
          ]}
        />
      </div>
      <SwitchRow
        label="На каждом листе"
        hint="на листах без своей легенды"
        checked={!!settings.repeat}
        disabled={disabled}
        onChange={(on) => onChange({ repeat: on })}
      />
    </>
  );
}
