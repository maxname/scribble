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
  marginsHint,
  type Orientation,
  type PaperFormat,
  PRINT_MARGINS,
  SHEET_FORMATS,
  type SheetCorner,
  type SheetFormat,
  type SheetPart,
} from "./frames";
import { type LegendRow, type LegendSettings, legendPanelRows, rowsLabel } from "./legend";
import { ChoiceSelect, Section, Segmented, Stepper, SwitchRow } from "./StylePanel";
import {
  type FrameStamp,
  parseStampDate,
  STAMP_STATUS_INFO,
  STAMP_STATUSES,
  type StampFields,
  type StampValues,
  stampDate,
} from "./stamp";

// The frame panel's sheet (the design's 5.1–5.4): «Размер» — its format,
// orientation and size —, «Оформление листа» — whether it has a stamp, a
// legend and print margins, and their corners —, and the panels of its
// stamp and its legend picked on the canvas (frames.ts, stamp.ts,
// legend.ts).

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
  // Its stamp or legend picked on the canvas: the panel is that part's.
  part: SheetPart | null;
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

// The list's items (the design's 5.2): 30px rows, the check on the left in
// the ring colour, the size on the right.
const FORMAT_ITEM =
  "min-h-7.5 pr-2 pl-7 [&>span.absolute]:right-auto [&>span.absolute]:left-2 [&>span.absolute]:text-primary!";

// «Размер»: the format (paper in mm, screens in px, or «Свой размер» — what
// dragging an edge makes it), the orientation, the size in px and whether
// the sheet's bounds show while editing.
export function SheetSizeSection({ sheet, disabled }: { sheet: SheetPanel; disabled: boolean }) {
  return (
    <Section title="Размер" aside="мм — печать, px — холст">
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
            className="min-w-0 flex-1 gap-1 pr-1.5 pl-2.5 text-[13px] [&>svg]:flex-none"
          >
            <SelectValue className="min-w-0">
              {(value: SheetFormat) => (
                <span className="truncate">{formatFieldLabel(value, sheet.orientation)}</span>
              )}
            </SelectValue>
          </SelectTrigger>
          {/* Under the field, as wide as it (not over it). */}
          <SelectContent
            alignItemWithTrigger={false}
            align="end"
            className="w-(--anchor-width) min-w-56"
          >
            <SelectGroup>
              <SelectLabel className="font-medium">Бумага</SelectLabel>
              {PAPER.map((format) => (
                <FormatItem key={format} format={format} />
              ))}
            </SelectGroup>
            <SelectSeparator className="mx-1.5" />
            <SelectGroup>
              <SelectLabel className="font-medium">Экран</SelectLabel>
              {SCREEN.map((format) => (
                <FormatItem key={format} format={format} />
              ))}
            </SelectGroup>
            <SelectSeparator className="mx-1.5" />
            <SelectGroup>
              <SelectItem value="custom" className={FORMAT_ITEM}>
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
              content: <Icon icon={IconRectangle} className="size-3.5 flex-none" />,
            },
            {
              value: "portrait",
              label: "Книжная",
              content: <Icon icon={IconRectangleVertical} className="size-3.5 flex-none" />,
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
        hint="поля печати затемнены; что за краем, не попадёт в Word и PNG"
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
    <SelectItem value={format} className={FORMAT_ITEM}>
      <span className="flex-1">{FORMAT_INFO[format].name}</span>
      <span className="text-muted-foreground text-xs tabular-nums">{formatListSize(format)}</span>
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
      <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-muted-foreground text-xs">
        {prefix}
      </span>
      <Input
        aria-label={label}
        inputMode="numeric"
        value={draft}
        disabled={disabled}
        className="pr-1 pl-5.5 text-[13px] tabular-nums"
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

// «Оформление листа»: whether the sheet has a stamp and a legend (and in
// which corner), and print margins. Their own settings are in their panels
// (a press on them on the canvas).
export function SheetDecorSection({ sheet, disabled }: { sheet: SheetPanel; disabled: boolean }) {
  return (
    <Section title="Оформление листа" aside="для печати и PNG">
      <SwitchRow
        label="Штамп"
        hint="проект, автор, версия, дата · из проекта"
        checked={sheet.stamp !== null}
        disabled={disabled}
        onChange={sheet.onStamp}
      />
      {sheet.stamp && (
        <CornerRow
          label="Угол штампа"
          value={sheet.stamp.fields.corner}
          disabled={disabled}
          onChange={(corner) => sheet.onStampChange({ corner })}
        />
      )}
      <SwitchRow
        label="Легенда"
        hint={
          sheet.legend || !sheet.repeated
            ? "собирается из стилей и иконок на фрейме"
            : `с листа «${sheet.repeated}»`
        }
        checked={sheet.legend !== null}
        disabled={disabled}
        onChange={sheet.onLegend}
      />
      {sheet.legend && (
        <CornerRow
          label="Угол легенды"
          value={sheet.legend.settings.corner}
          disabled={disabled}
          onChange={(corner) => sheet.onLegendChange({ corner })}
        />
      )}
      <SwitchRow
        label="Поля печати"
        hint={marginsHint(sheet.format, sheet.margins)}
        checked={sheet.margins !== null}
        disabled={disabled}
        onChange={(on) => sheet.onMargins(on ? PRINT_MARGINS.default : null)}
      />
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

// «Угол»: Слева / Справа.
function CornerRow({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: SheetCorner;
  disabled: boolean;
  onChange(corner: SheetCorner): void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className={LABEL}>Угол</span>
      <Segmented
        label={label}
        className="min-w-0 flex-1"
        value={[value]}
        disabled={disabled}
        onChange={([next]) => next && onChange(next as SheetCorner)}
        items={CORNER_ITEMS}
      />
    </div>
  );
}

// The panel of a sheet's stamp picked on the canvas: its view and its
// fields (empty «Схема» and «Проект» show their defaults — the frame's and
// the project's names — as placeholders; the date is typed the Russian way).
export function StampSections({ sheet, disabled }: { sheet: SheetPanel; disabled: boolean }) {
  const stamp = sheet.stamp;
  if (!stamp) return null;
  const { fields, values } = stamp;
  const onChange = sheet.onStampChange;
  return (
    <Section
      title="Штамп"
      aside={values.sheet ? `лист ${values.sheet.n} из ${values.sheet.of}` : undefined}
    >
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
      <TextField
        label="Схема"
        value={fields.title ?? ""}
        placeholder={values.title || "Название фрейма"}
        maxLength={160}
        disabled={disabled}
        onCommit={(title) => onChange({ title })}
      />
      <TextField
        label="Проект"
        value={fields.project ?? ""}
        placeholder={values.project || "Проект"}
        disabled={disabled}
        onCommit={(project) => onChange({ project })}
      />
      <TextField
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
      <TextField
        label="Дата"
        value={stampDate(fields.date)}
        placeholder="дд.мм.гггг"
        disabled={disabled}
        parse={(typed) => {
          const date = parseStampDate(typed);
          return date === null ? null : date;
        }}
        onCommit={(date) => onChange({ date: date || undefined })}
      />
      <TextField
        label="Автор"
        value={fields.author ?? ""}
        placeholder="М. Комлев"
        disabled={disabled}
        onCommit={(author) => onChange({ author })}
      />
      <TextField
        label="Согласовал"
        value={fields.approver ?? ""}
        placeholder="И. Козлова"
        disabled={disabled}
        onCommit={(approver) => onChange({ approver })}
      />
    </Section>
  );
}

// A text field after its label, committed on Enter or leaving it (Esc puts
// it back). `parse`: what is written for the words typed (null: refused,
// the field goes back).
function TextField({
  label,
  value,
  placeholder,
  maxLength = 80,
  disabled,
  parse,
  onCommit,
}: {
  label: string;
  value: string;
  placeholder?: string;
  maxLength?: number;
  disabled: boolean;
  parse?(typed: string): string | null;
  onCommit(value: string): void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const typed = draft.trim();
    if (typed === value) return;
    const next = parse ? parse(typed) : typed;
    if (next === null) setDraft(value);
    else onCommit(next);
  };
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <Input
        id={id}
        value={draft}
        maxLength={maxLength}
        placeholder={placeholder}
        disabled={disabled}
        className="min-w-0 flex-1 text-[13px]"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          } else if (event.key === "Escape") {
            setDraft(value);
            event.currentTarget.blur();
          }
        }}
      />
    </div>
  );
}

// The panel of a sheet's legend picked on the canvas (the design's 5.4):
// «Собирать автоматически», its rows (a tick and how many on the frame),
// «Вид»; «Печать» — «На каждом листе».
export function LegendSections({ sheet, disabled }: { sheet: SheetPanel; disabled: boolean }) {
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
      <Section quiet title="Легенда" aside={rowsLabel(rows.length)}>
        <SwitchRow
          label="Собирать автоматически"
          hint="из линий и элементов на фрейме"
          checked={auto}
          disabled={disabled}
          onChange={(on) => onChange({ auto: on })}
        />
        <div className="flex flex-col">
          {legendPanelRows(rows).map((row, index) => (
            <label
              key={row.key}
              htmlFor={`${base}-${index}`}
              className="flex h-7 cursor-pointer items-center gap-2.5 text-[13px]"
            >
              <Checkbox
                id={`${base}-${index}`}
                checked={row.keys.some((key) => !hidden.has(key))}
                disabled={disabled}
                onCheckedChange={(on) =>
                  onChange({
                    hidden: on
                      ? [...hidden].filter((key) => !row.keys.includes(key))
                      : [...new Set([...hidden, ...row.keys])],
                  })
                }
              />
              <span className="min-w-0 flex-1 truncate" title={row.label}>
                {row.label}
              </span>
              <span className="text-muted-foreground text-xs tabular-nums">{row.count}</span>
            </label>
          ))}
          {rows.length === 0 && (
            <span className="py-1 text-muted-foreground text-xs">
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
      </Section>
      <Section quiet title="Печать">
        <SwitchRow
          label="На каждом листе"
          hint="повторять в PNG и при печати"
          checked={!!settings.repeat}
          disabled={disabled}
          onChange={(on) => onChange({ repeat: on })}
        />
      </Section>
    </>
  );
}
