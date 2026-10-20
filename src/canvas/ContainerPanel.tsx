import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { plural } from "@/lib/plural";
import type { ContainerPatch, ContainerSettings } from "./container";
import { ChoiceSelect, Section, SwitchRow } from "./StylePanel";

export interface ContainerPanelProps {
  name: string;
  settings: ContainerSettings;
  depth: number;
  children: number;
  crossings: number;
  onChange(patch: ContainerPatch): void;
  onRelease(): void;
  onAddChild?(): void;
}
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
  return (
    <>
      <Section title="Контейнер" aside={`${panel.children} внутри`}>
        <label
          htmlFor={`${id}-name`}
          className="flex items-center gap-2 text-muted-foreground text-xs"
        >
          <span className="w-18 shrink-0">Название</span>
          <Input
            id={`${id}-name`}
            aria-label="Название контейнера"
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
        </label>
        <ChoiceSelect
          showLabel
          label="Раскладка"
          value={settings.layout}
          disabled={disabled}
          items={[
            { value: "free", label: "Свободно" },
            { value: "rows", label: "Ряды" },
            { value: "treemap", label: "Тримап" },
          ]}
          onChange={(layout) => onChange({ layout })}
        />
        {settings.layout !== "free" && (
          <p className="text-muted-foreground text-xs">
            Раскладка распределяет дочерние контейнеры. Блоки внутри сохраняют своё расположение.
          </p>
        )}
        {panel.onAddChild && (
          <Button
            variant="secondary"
            className="h-auto min-h-8 whitespace-normal py-2 text-center"
            disabled={disabled || panel.depth >= 4}
            onClick={panel.onAddChild}
          >
            Добавить вложенный контейнер
          </Button>
        )}
        <p className="text-muted-foreground text-xs">Уровень {panel.depth} из 4</p>
      </Section>
      <Section title="Безопасность">
        <ChoiceSelect
          showLabel
          label="Зона"
          value={settings.zone}
          disabled={disabled}
          items={[
            { value: "none", label: "Нет" },
            { value: "dmz", label: "DMZ" },
            { value: "internal", label: "Внутренний контур" },
            { value: "internet", label: "Интернет" },
          ]}
          onChange={(zone) => onChange({ zone })}
        />
        <SwitchRow
          label="Шифрование на входе"
          checked={settings.encryption.on}
          disabled={disabled}
          onChange={(on) => onChange({ encryption: { on } })}
        />
        {settings.encryption.on && (
          <>
            <ChoiceSelect
              showLabel
              label="Протокол"
              value={settings.encryption.protocol}
              disabled={disabled}
              items={[
                { value: "TLS", label: "TLS" },
                { value: "mTLS", label: "mTLS" },
              ]}
              onChange={(protocol) => onChange({ encryption: { protocol } })}
            />
            <SwitchRow
              label="Замки на пересечениях"
              checked={settings.encryption.lockMarks}
              disabled={disabled}
              onChange={(lockMarks) => onChange({ encryption: { lockMarks } })}
            />
          </>
        )}
        <p className="text-muted-foreground text-xs" aria-live="polite">
          {settings.zone === "dmz" ? "DMZ · " : ""}
          {panel.crossings}{" "}
          {plural(panel.crossings, ["связь пересекает", "связи пересекают", "связей пересекают"])}{" "}
          границу
        </p>
      </Section>
      <Section title="Оформление">
        <label
          htmlFor={`${id}-color`}
          className="flex items-center justify-between gap-2 text-muted-foreground text-xs"
        >
          Цвет контейнера
          <Input
            id={`${id}-color`}
            aria-label="Цвет контейнера"
            type="color"
            value={settings.color}
            disabled={disabled}
            className="w-16 p-1"
            onChange={(event) => onChange({ color: event.target.value })}
          />
        </label>
        <SwitchRow
          label="Заливка"
          checked={settings.fill}
          disabled={disabled}
          onChange={(fill) => onChange({ fill })}
        />
        <ChoiceSelect
          showLabel
          label="Граница"
          value={settings.border}
          disabled={disabled}
          items={[
            { value: "solid", label: "Сплошная" },
            { value: "dashed", label: "Пунктир" },
            { value: "none", label: "Нет" },
          ]}
          onChange={(border) => onChange({ border })}
        />
        <SwitchRow
          label="Метка в углу"
          checked={settings.cornerLabel}
          disabled={disabled}
          onChange={(cornerLabel) => onChange({ cornerLabel })}
        />
      </Section>
      <Section title="Тримап">
        {settings.layout === "treemap" && (
          <SwitchRow
            label="Вес в подписи"
            checked={settings.showWeight}
            disabled={disabled}
            onChange={(showWeight) => onChange({ showWeight })}
          />
        )}
        {settings.layout === "treemap" && (
          <ChoiceSelect
            showLabel
            label="Площадь по"
            value={settings.treemapWeight}
            disabled={disabled}
            items={[
              { value: "blocks", label: "Числу блоков" },
              { value: "edges", label: "Числу связей" },
              { value: "manual", label: "Вручную" },
            ]}
            onChange={(treemapWeight) => onChange({ treemapWeight })}
          />
        )}
        <label
          htmlFor={`${id}-weight`}
          className="flex items-center gap-2 text-muted-foreground text-xs"
        >
          <span className="w-18 shrink-0">Ручной вес</span>
          <Input
            id={`${id}-weight`}
            aria-label="Ручной вес контейнера"
            type="number"
            min={0}
            max={1000000}
            value={settings.weight}
            disabled={disabled}
            onChange={(event) => {
              const weight = event.currentTarget.valueAsNumber;
              if (Number.isFinite(weight)) onChange({ weight });
            }}
          />
        </label>
        <p className="text-muted-foreground text-xs">
          Используется, когда у родителя выбран вес «Вручную».
        </p>
      </Section>
      <Section title="Содержимое">
        <Button
          variant="secondary"
          className="h-auto min-h-8 whitespace-normal py-2 text-center"
          disabled={disabled}
          onClick={panel.onRelease}
        >
          Убрать контейнер, оставить блоки
        </Button>
      </Section>
    </>
  );
}
