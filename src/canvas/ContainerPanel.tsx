// The container's panel (the design's 4.1, 4.3, 4.4): «Контейнер» (name,
// layout, its place in the layout it is in), «Ряды», «Безопасность»,
// «Цвет», «Граница», «Тримап»; and «Новый контейнер» while one is drawn.
import { CONTAINER_COLORS, ZONE_COLORS, ZONE_NAMES } from "@shared/containers";
import {
  IconArrowDown,
  IconArrowUp,
  IconBoxOff,
  IconContainer,
  IconLayoutRows,
  IconShield,
  IconSquarePlus,
  type TablerIcon,
} from "@tabler/icons-react";
import { useEffect, useId, useState } from "react";
import { IconTreemap } from "@/components/custom-icons";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  type ContainerInfo,
  type ContainerPatch,
  type ContainerSettings,
  containerCaption,
} from "./container";
import { ChoiceSelect, FieldRow, Section, Segmented, Stepper, SwitchRow } from "./StylePanel";

export interface ContainerPanelProps extends ContainerInfo {
  // Its id and name.
  id: string;
  name: string;
  onChange(patch: ContainerPatch): void;
  onRelease(): void;
  onAddChild(): void;
  // A row (this container, or one of its rows) one place up or down.
  onMoveRow(row: string, by: -1 | 1): void;
  onSelect(id: string): void;
}

export interface NewContainerPanelProps {
  capture: boolean;
  settings: ContainerSettings;
  // The one being drawn.
  size: { width: number; height: number } | null;
  onChange(patch: ContainerPatch & { capture?: boolean }): void;
}

const LAYOUT_ITEMS = [
  { value: "free", label: "Свободно" },
  { value: "rows", label: "Ряды" },
  { value: "treemap", label: "Тримап" },
] as const;

const ZONE_ITEMS: { value: ContainerSettings["zone"]; label: string }[] = [
  { value: "none", label: "Нет" },
  { value: "internet", label: ZONE_NAMES.internet },
  { value: "dmz", label: ZONE_NAMES.dmz },
  { value: "internal", label: ZONE_NAMES.internal },
];

const BORDER_ITEMS = [
  { value: "solid", label: "Сплошная" },
  { value: "dashed", label: "Пунктир" },
  { value: "none", label: "Нет" },
] as const;

const WEIGHT_ITEMS = [
  { value: "blocks", label: "Блоки" },
  { value: "edges", label: "Связи" },
  { value: "manual", label: "Вручную" },
] as const;

const segments = <T extends string>(items: readonly { value: T; label: string }[]) =>
  items.map((item) => ({ ...item, content: <span className="text-xs">{item.label}</span> }));

// «Нет» zone's dot (a print colour, like the zones').
const NO_ZONE = "#c9c1bc";

// The panel heading's sign for a container: a shield for a zone, the
// layout's otherwise.
export function containerIcon(settings: ContainerSettings): TablerIcon {
  if (settings.zone !== "none") return IconShield;
  if (settings.layout === "rows") return IconLayoutRows;
  return settings.layout === "treemap" ? IconTreemap : IconContainer;
}

// «Синий», or «Свой» for a colour not among the seven.
const colorName = (color: string) =>
  CONTAINER_COLORS.find((swatch) => swatch.value === color)?.name ?? "Свой";

export function ContainerSections({
  panel,
  disabled,
}: {
  panel: ContainerPanelProps;
  disabled: boolean;
}) {
  const { settings, onChange } = panel;
  const id = useId();
  const [name, setName] = useState(panel.name);
  useEffect(() => setName(panel.name), [panel.name]);
  const label = containerCaption(panel.name);
  const zone = settings.zone === "none" ? null : ZONE_NAMES[settings.zone];
  return (
    <>
      <Section quiet title="Контейнер">
        <FieldRow label="Название" htmlFor={`${id}-name`}>
          <Input
            id={`${id}-name`}
            aria-label="Название контейнера"
            className="min-w-0 flex-1"
            value={name}
            maxLength={160}
            disabled={disabled}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => name !== panel.name && onChange({ name })}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") setName(panel.name);
            }}
          />
        </FieldRow>
        <LayoutField settings={settings} disabled={disabled} onChange={onChange} />
        {panel.laidOut?.layout === "rows" && panel.laidOut.row !== -1 && (
          <FieldRow label="Ряд">
            <span className="min-w-0 flex-1 text-[13px]">
              {panel.laidOut.row + 1} из {panel.laidOut.rows}
            </span>
            <RowButtons
              disabled={disabled}
              first={panel.laidOut.row === 0}
              last={panel.laidOut.row === panel.laidOut.rows - 1}
              onMove={(by) => panel.onMoveRow(panel.id, by)}
            />
          </FieldRow>
        )}
        {panel.laidOut?.layout === "treemap" && panel.laidOut.weight === "manual" && (
          <FieldRow label="Ручной вес">
            <Stepper
              label="Ручной вес контейнера"
              className="w-24"
              value={settings.weight}
              min={0}
              max={1_000_000}
              disabled={disabled}
              onChange={(weight) => onChange({ weight })}
            />
          </FieldRow>
        )}
      </Section>
      {settings.layout === "rows" && panel.rows.length > 0 && (
        <Section quiet title="Ряды" aside={String(panel.rows.length)}>
          <div className="flex flex-col gap-1">
            {panel.rows.map((row, index) => (
              <div
                key={row.id}
                className="flex h-8 items-center gap-1 rounded-md border bg-card pr-0.5 pl-2"
              >
                <button
                  type="button"
                  title={row.name}
                  className="min-w-0 flex-1 truncate text-left text-[13px] outline-none focus-visible:underline"
                  onClick={() => panel.onSelect(row.id)}
                >
                  {row.name}
                </button>
                <span className="flex-none font-mono text-[11px] text-muted-foreground">
                  {row.count}
                </span>
                <RowButtons
                  disabled={disabled}
                  first={index === 0}
                  last={index === panel.rows.length - 1}
                  onMove={(by) => panel.onMoveRow(row.id, by)}
                />
              </div>
            ))}
          </div>
        </Section>
      )}
      <Section quiet title="Безопасность" aside={zone ?? undefined}>
        <ZoneField settings={settings} disabled={disabled} onChange={onChange} />
        <SwitchRow
          label="Шифрование на входе"
          hint="связи через границу — TLS / mTLS"
          checked={settings.encryption.on}
          disabled={disabled}
          onChange={(on) => onChange({ encryption: { on } })}
        />
        {settings.encryption.on && (
          <>
            <FieldRow label="Протокол">
              <Segmented
                label="Протокол"
                className="min-w-0 flex-1"
                value={[settings.encryption.protocol]}
                disabled={disabled}
                onChange={([protocol]) =>
                  (protocol === "TLS" || protocol === "mTLS") &&
                  onChange({ encryption: { protocol } })
                }
                items={segments([
                  { value: "TLS", label: "TLS" },
                  { value: "mTLS", label: "mTLS" },
                ])}
              />
            </FieldRow>
            <SwitchRow
              label="Замки на пересечениях"
              hint="значок на каждой связи через границу"
              checked={settings.encryption.lockMarks}
              disabled={disabled}
              onChange={(lockMarks) => onChange({ encryption: { lockMarks } })}
            />
          </>
        )}
      </Section>
      <ColorSection settings={settings} disabled={disabled} onChange={onChange} />
      <Section quiet title="Граница">
        <Segmented
          label="Линия"
          showLabel
          value={[settings.border]}
          disabled={disabled}
          onChange={([border]) =>
            (border === "solid" || border === "dashed" || border === "none") && onChange({ border })
          }
          items={segments(BORDER_ITEMS)}
        />
        <SwitchRow
          label="Метка в углу"
          hint={`«${label}» на печати и в PNG`}
          checked={settings.cornerLabel}
          disabled={disabled}
          onChange={(cornerLabel) => onChange({ cornerLabel })}
        />
      </Section>
      {settings.layout === "treemap" && (
        <Section quiet title="Тримап">
          <Segmented
            label="Вес"
            showLabel
            value={[settings.treemapWeight]}
            disabled={disabled}
            onChange={([weight]) =>
              (weight === "blocks" || weight === "edges" || weight === "manual") &&
              onChange({ treemapWeight: weight })
            }
            items={segments(WEIGHT_ITEMS)}
          />
          <SwitchRow
            label="Вес в подписи"
            hint="число после имени: «Ingest · 6»"
            checked={settings.showWeight}
            disabled={disabled}
            onChange={(showWeight) => onChange({ showWeight })}
          />
        </Section>
      )}
      {/* What is done less often: a container inside, or none at all. */}
      <Section quiet title="Ещё">
        <Button
          variant="ghost"
          className="w-full justify-start"
          disabled={disabled || !panel.canNest}
          onClick={panel.onAddChild}
        >
          <Icon icon={IconSquarePlus} data-icon="inline-start" />
          Вложенный контейнер
        </Button>
        <Button
          variant="ghost"
          className="w-full justify-start"
          disabled={disabled}
          onClick={panel.onRelease}
        >
          <Icon icon={IconBoxOff} data-icon="inline-start" />
          Убрать контейнер, оставить блоки
        </Button>
      </Section>
    </>
  );
}

// While the container tool is on: what the one drawn next gets.
export function NewContainerSections({
  panel,
  disabled,
}: {
  panel: NewContainerPanelProps;
  disabled: boolean;
}) {
  const { settings, onChange } = panel;
  return (
    <>
      <Section
        quiet
        title="Новый контейнер"
        aside={panel.size ? `${panel.size.width} × ${panel.size.height}` : undefined}
      >
        <LayoutField settings={settings} disabled={disabled} onChange={onChange} />
        <ZoneField settings={settings} disabled={disabled} onChange={onChange} />
      </Section>
      <ColorSection settings={settings} disabled={disabled} onChange={onChange} />
      <Section quiet title="Блоки внутри">
        <SwitchRow
          label="Захватить блоки"
          hint="всё, что попадёт в рамку"
          checked={panel.capture}
          disabled={disabled}
          onChange={(capture) => onChange({ capture })}
        />
      </Section>
    </>
  );
}

interface FieldProps {
  settings: ContainerSettings;
  disabled: boolean;
  onChange(patch: ContainerPatch): void;
}

function LayoutField({ settings, disabled, onChange }: FieldProps) {
  return (
    <Segmented
      label="Раскладка"
      showLabel
      value={[settings.layout]}
      disabled={disabled}
      onChange={([layout]) =>
        (layout === "free" || layout === "rows" || layout === "treemap") && onChange({ layout })
      }
      items={segments(LAYOUT_ITEMS)}
    />
  );
}

function ZoneField({ settings, disabled, onChange }: FieldProps) {
  return (
    <ChoiceSelect
      showLabel
      label="Зона"
      value={settings.zone}
      disabled={disabled}
      items={ZONE_ITEMS}
      renderIcon={(zone) => (
        <span
          aria-hidden
          className="size-2 flex-none rounded-[2px]"
          style={{ background: zone === "none" ? NO_ZONE : ZONE_COLORS[zone] }}
        />
      )}
      onChange={(zone) => onChange({ zone })}
    />
  );
}

// «Цвет»: the seven colours (a zone's until one is picked) and the fill.
function ColorSection({ settings, disabled, onChange }: FieldProps) {
  return (
    <Section quiet title="Цвет" aside={colorName(settings.color)}>
      <div
        role="radiogroup"
        aria-label="Цвет контейнера"
        className="flex items-center gap-1.75 py-0.5"
      >
        {CONTAINER_COLORS.map((swatch) => {
          const checked = swatch.value === settings.color;
          return (
            // biome-ignore lint/a11y/useSemanticElements: a swatch, not a native radio
            <button
              key={swatch.value}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={swatch.name}
              title={swatch.name}
              disabled={disabled}
              onClick={() => onChange({ color: swatch.value })}
              className={cn(
                "size-6 flex-none rounded-md border-[1.5px] outline-none ring-offset-2 ring-offset-sidebar transition-shadow focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-45",
                checked && "ring-[1.5px] ring-ring",
              )}
              // The container's own print colours: its edge and its tint.
              style={{
                borderColor: swatch.value,
                background: `color-mix(in srgb, ${swatch.value} 9%, white)`,
              }}
            />
          );
        })}
      </div>
      <SwitchRow
        label="Заливка"
        hint="полупрозрачная, блоки поверх"
        checked={settings.fill}
        disabled={disabled}
        onChange={(fill) => onChange({ fill })}
      />
    </Section>
  );
}

function RowButtons({
  disabled,
  first,
  last,
  onMove,
}: {
  disabled: boolean;
  first: boolean;
  last: boolean;
  onMove(by: -1 | 1): void;
}) {
  return (
    <>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Выше"
        disabled={disabled || first}
        onClick={() => onMove(-1)}
      >
        <Icon icon={IconArrowUp} />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Ниже"
        disabled={disabled || last}
        onClick={() => onMove(1)}
      >
        <Icon icon={IconArrowDown} />
      </Button>
    </>
  );
}
