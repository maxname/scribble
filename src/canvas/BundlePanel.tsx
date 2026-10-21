import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { plural } from "@/lib/plural";
import { BUNDLE_RADIUS, type BundleSettings, MAX_BUNDLE_RADIUS } from "./bundle";
import type { Selection } from "./editor";
import { FieldRow, Section, Segmented, Stepper, SwitchRow } from "./StylePanel";

// What the panel shows of edge bundles (editor.ts Selection["bundle"]) and
// what it does with them.
export type BundlePanelProps = NonNullable<Selection["bundle"]> & {
  onChange(patch: Partial<BundleSettings>): void;
  onDissolve(): void;
  onTakeOut(): void;
  onSelectAll(): void;
  onGather(): void;
};

const links = (n: number) => `${n} ${plural(n, ["связь", "связи", "связей"])}`;
const WAY = { out: "из", in: "в", both: "у" } as const;

// The panel's bundle sections (the design's 6.2–6.5): a bundle selected
// whole — its view, elbows, grouping, «Собирать автоматически», its links and
// «Разобрать пучок»; one of its links — «k из N», «Вынуть из пучка»,
// «Выделить весь пучок»; lines to gather — «Собрать в пучок», or why not.
export function BundleSections({
  panel,
  disabled,
}: {
  panel: BundlePanelProps;
  disabled: boolean;
}) {
  if (panel.kind === "bundle") {
    const { settings, onChange } = panel;
    return (
      <>
        <Section title="Пучок связей" aside={panel.name}>
          <FieldRow label="Вид">
            <Segmented
              label="Вид пучка"
              value={[settings.mode]}
              disabled={disabled}
              onChange={([mode]) => mode && onChange({ mode: mode as BundleSettings["mode"] })}
              items={[
                {
                  value: "bus",
                  label: "Одна линия, от неё отводы к каждой цели",
                  content: <span className="text-xs">Шина</span>,
                },
                {
                  value: "metro",
                  label: "Каждая связь своей линией, параллельно",
                  content: <span className="text-xs">Метро</span>,
                },
              ]}
            />
          </FieldRow>
          <FieldRow label="Отводы">
            <Segmented
              label="Отводы"
              value={[settings.elbow]}
              disabled={disabled}
              onChange={([elbow]) => elbow && onChange({ elbow: elbow as BundleSettings["elbow"] })}
              items={[
                {
                  value: "sharp",
                  label: "Острые отводы",
                  content: <span className="text-xs">Острые</span>,
                },
                {
                  value: "rounded",
                  label: "Скруглённые отводы",
                  content: <span className="text-xs">Скруглённые</span>,
                },
              ]}
            />
          </FieldRow>
          {settings.elbow === "rounded" && (
            <FieldRow label="Радиус">
              <Stepper
                label="Радиус отводов"
                className="w-24"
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
          <FieldRow label="Группы">
            <Segmented
              label="Группы"
              value={[settings.groupBy]}
              disabled={disabled}
              onChange={([groupBy]) =>
                groupBy && onChange({ groupBy: groupBy as BundleSettings["groupBy"] })
              }
              items={[
                {
                  value: "contour",
                  label: "По контейнерам, в которых лежат цели",
                  content: <span className="text-xs">Контейнеры</span>,
                },
                {
                  value: "direction",
                  label: "По направлению от блока",
                  content: <span className="text-xs">Направление</span>,
                },
              ]}
            />
          </FieldRow>
          <SwitchRow
            label="Собирать автоматически"
            hint={`Новые связи «${panel.name}» попадут в пучок`}
            checked={settings.autoCollect}
            disabled={disabled}
            onChange={(autoCollect) => onChange({ autoCollect })}
          />
        </Section>
        <Section title="Связи" aside={String(panel.links)}>
          <span title={panel.name} className="truncate text-xs">
            {links(panel.links)} {WAY[panel.way]} «{panel.name}»
          </span>
          <Button variant="outline" disabled={disabled} onClick={panel.onDissolve}>
            Разобрать пучок
          </Button>
        </Section>
      </>
    );
  }
  if (panel.kind === "link") {
    return (
      <Section title="Связь в пучке" aside={`${panel.index} из ${panel.links}`}>
        <Button variant="outline" disabled={disabled} onClick={panel.onTakeOut}>
          Вынуть из пучка
        </Button>
        <Button variant="ghost" onClick={panel.onSelectAll}>
          Выделить весь пучок
        </Button>
      </Section>
    );
  }
  if (panel.kind === "lines") {
    return (
      <Section
        title="Пучок связей"
        aside={panel.name ? `${links(panel.lines)} · «${panel.name}»` : links(panel.lines)}
      >
        <Button variant="outline" disabled={disabled || !!panel.reason} onClick={panel.onGather}>
          Собрать в пучок <Kbd>B</Kbd>
        </Button>
        {panel.reason && (
          <span className="truncate text-muted-foreground text-xs">Нельзя: {panel.reason}</span>
        )}
      </Section>
    );
  }
  return null;
}
