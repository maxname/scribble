import { IconArrowUpRight, IconLayersSelected, IconUnlink } from "@tabler/icons-react";
import { useEffect, useId, useState } from "react";
import { IconBundleLinks } from "@/components/custom-icons";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  BUNDLE_RADIUS,
  type BundleGroupBy,
  type BundleSettings,
  bundleSummary,
  MAX_BUNDLE_LABEL,
  MAX_BUNDLE_RADIUS,
  WAY_WORDS,
} from "./bundle";
import type { Selection } from "./editor";
import { ChoiceSelect, FieldRow, Section, Segmented, Stepper, SwitchRow } from "./StylePanel";
import type { Routing } from "./style";

// What the panel shows of edge bundles (editor.ts Selection["bundle"]) and
// what it does with them.
export type BundlePanelProps = NonNullable<Selection["bundle"]> & {
  onChange(patch: Partial<BundleSettings>): void;
  onDissolve(): void;
  onTakeOut(): void;
  onSelectAll(): void;
  onGather(): void;
  // «Вести по пучку» (a link).
  onFollow(follow: boolean): void;
  // Lines to gather: how they run («Линия»).
  routing: Routing;
  onRouting(routing: Routing): void;
};

// How lines run, in the panel's and the lines' mini bar's words.
export const LINE_ROUTES: { value: Routing; label: string }[] = [
  { value: "straight", label: "Прямая" },
  { value: "orthogonal", label: "Ломаная" },
  { value: "curved", label: "Кривая" },
];

const GROUPS: { value: BundleGroupBy; label: string }[] = [
  { value: "contour", label: "По контурам" },
  { value: "direction", label: "По направлению" },
];

const text = (label: string) => <span className="text-[12.5px]">{label}</span>;

// «Подпись»: the bundle's own words, drawn once on its trunk (also typed in
// place: a double-click on the trunk, Enter). Written when the field is
// left or Enter pressed; Esc puts back what is stored.
function BundleLabelField({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange(label: string): void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <FieldRow label="Подпись" htmlFor={id}>
      <Input
        id={id}
        aria-label="Подпись пучка"
        className="min-w-0 flex-1"
        value={draft}
        maxLength={MAX_BUNDLE_LABEL}
        placeholder="Без подписи"
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => draft !== value && onChange(draft)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") setDraft(value);
        }}
      />
    </FieldRow>
  );
}

// The panel's bundle sections (the design's 5.9, 6.2–6.5) — they stand for
// the line's own sections then (StylePanel leaves those out): a bundle
// selected whole — «Вид» Нет / Шина / Метро («Нет» takes it apart), a bus's
// «Отводы» Острые / Плавные and «Радиус», a metro's «Группы» and «Толщина по
// числу связей»; «Связи» — how many, from where,
// how many containers, «Разобрать пучок». One of its links — «k из N»,
// «Вести по пучку», «Вынуть из пучка», «Выделить весь пучок». Lines to
// gather — «Связи N · из X», «Линия» Прямая / Ломаная / Кривая, «Собрать в
// пучок B», or why not.
export function BundleSections({
  panel,
  disabled,
}: {
  panel: BundlePanelProps;
  disabled: boolean;
}) {
  if (panel.kind === "bundle") {
    const { settings, onChange } = panel;
    const bus = settings.mode === "bus";
    const summary = bundleSummary(panel);
    return (
      <>
        <Section quiet title="Пучок связей">
          <Segmented
            label="Вид"
            showLabel
            value={[settings.mode]}
            disabled={disabled}
            onChange={([mode]) => {
              if (mode === "none") panel.onDissolve();
              else if (mode) onChange({ mode: mode as BundleSettings["mode"] });
            }}
            items={[
              { value: "none", label: "Нет — каждая связь своей дорогой", content: text("Нет") },
              {
                value: "bus",
                label: "Одна линия, от неё отводы к каждой цели",
                content: text("Шина"),
              },
              {
                value: "metro",
                label: "Каждая связь своей линией, параллельно",
                content: text("Метро"),
              },
            ]}
          />
          <BundleLabelField
            value={settings.label ?? ""}
            disabled={disabled}
            onChange={(label) => onChange({ label })}
          />
          {bus ? (
            <>
              <FieldRow label="Отводы">
                <Segmented
                  label="Отводы"
                  value={[settings.elbow]}
                  disabled={disabled}
                  onChange={([elbow]) =>
                    elbow && onChange({ elbow: elbow as BundleSettings["elbow"] })
                  }
                  items={[
                    { value: "sharp", label: "Острые отводы", content: text("Острые") },
                    { value: "rounded", label: "Плавные отводы", content: text("Плавные") },
                  ]}
                />
              </FieldRow>
              {settings.elbow === "rounded" && (
                <FieldRow label="Радиус">
                  <Stepper
                    label="Радиус отводов"
                    className="min-w-0 flex-1"
                    value={settings.radius || BUNDLE_RADIUS}
                    unit="px"
                    min={2}
                    max={MAX_BUNDLE_RADIUS}
                    increment={2}
                    disabled={disabled}
                    onChange={(radius) => onChange({ radius })}
                  />
                </FieldRow>
              )}
            </>
          ) : (
            <>
              <FieldRow label="Группы">
                <ChoiceSelect
                  label="Группы"
                  className="min-w-0 flex-1"
                  items={GROUPS}
                  value={settings.groupBy}
                  disabled={disabled}
                  onChange={(groupBy) => onChange({ groupBy })}
                />
              </FieldRow>
              <SwitchRow
                label="Толщина по числу связей"
                checked={settings.weighted}
                disabled={disabled}
                onChange={(weighted) => onChange({ weighted })}
              />
            </>
          )}
        </Section>
        <Section quiet title="Связи" aside={String(panel.links)}>
          <span title={panel.name} className="truncate text-[12.5px] leading-normal">
            {summary.count} {summary.way} <b className="font-semibold">{panel.name}</b>
            {summary.containers && ` · ${summary.containers}`}
          </span>
          <Button
            variant="outline"
            className="w-full justify-start"
            disabled={disabled}
            onClick={panel.onDissolve}
          >
            <Icon icon={IconUnlink} data-icon="inline-start" />
            Разобрать пучок
          </Button>
        </Section>
      </>
    );
  }
  if (panel.kind === "link") {
    return (
      <Section quiet title="Связь в пучке" aside={`${panel.index} из ${panel.links}`}>
        <SwitchRow
          label="Вести по пучку"
          hint={`общий маршрут со всеми связями ${panel.name}`}
          checked={panel.follow}
          disabled={disabled}
          onChange={panel.onFollow}
        />
        <Button
          variant="outline"
          className="w-full justify-start"
          disabled={disabled}
          onClick={panel.onTakeOut}
        >
          <Icon icon={IconArrowUpRight} data-icon="inline-start" />
          Вынуть из пучка
        </Button>
        <Button variant="outline" className="w-full justify-start" onClick={panel.onSelectAll}>
          <Icon icon={IconLayersSelected} data-icon="inline-start" />
          Выделить весь пучок
        </Button>
      </Section>
    );
  }
  if (panel.kind === "lines") {
    return (
      <Section
        quiet
        title="Связи"
        aside={panel.name ? `${panel.lines} · ${WAY_WORDS[panel.way]} ${panel.name}` : undefined}
      >
        {!panel.reason && (
          <Segmented
            label="Линия"
            showLabel
            value={[panel.routing]}
            disabled={disabled}
            onChange={([routing]) => routing && panel.onRouting(routing as Routing)}
            items={LINE_ROUTES.map((item) => ({
              value: item.value,
              label: item.label,
              content: text(item.label),
            }))}
          />
        )}
        <Button
          className="mt-1 w-full justify-start"
          disabled={disabled || !!panel.reason}
          onClick={panel.onGather}
        >
          <Icon icon={IconBundleLinks} data-icon="inline-start" />
          <span className="flex-1 text-left">Собрать в пучок</span>
          <span className="font-mono text-[11px] opacity-75">B</span>
        </Button>
        {panel.reason && (
          <span className="truncate text-muted-foreground text-xs">Нельзя: {panel.reason}</span>
        )}
      </Section>
    );
  }
  return null;
}
