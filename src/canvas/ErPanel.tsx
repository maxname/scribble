import { IconCode, IconPlus, IconTrash } from "@tabler/icons-react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/plural";
import { DiagramEditAction } from "./DiagramOverlay";
import type { ErColumnPatch, ErPick, ErSettings } from "./er-diagram";
import { ChoiceSelect, Section, SwitchRow, TextField } from "./StylePanel";

export interface ErPanelProps {
  settings: ErSettings;
  picked: ErPick | null;
  editing: boolean;
  onEdit(): void;
  textOpen?: boolean;
  onText?(open: boolean): void;
  onChange(patch: Partial<Pick<ErSettings, "notation" | "showTypes" | "keysOnly">>): void;
  onSelect(table: string, column?: string | null): void;
  onTable(table: string, patch: { name?: string; schema?: string }): void;
  onColumn(table: string, column: string, patch: ErColumnPatch): void;
  onAddTable(): void;
  onAddColumn(table?: string): void;
  onRemoveTable(table: string): void;
  onRemoveColumn(table: string, column: string): void;
  onLayout?(): void;
}
export function ErSections({ panel, disabled }: { panel: ErPanelProps; disabled: boolean }) {
  const { settings, picked } = panel;
  const table = settings.tables.find((t) => t.id === picked?.table);
  const column = table?.table.columns.find((c) => c.id === picked?.column);
  return (
    <>
      {!table && (
        <Section
          title="Модель данных"
          aside={`${settings.tables.length} ${plural(settings.tables.length, ["таблица", "таблицы", "таблиц"])}`}
        >
          <span className="-mt-1 text-[11px] text-muted-foreground">
            {settings.relations.length}{" "}
            {plural(settings.relations.length, ["связь", "связи", "связей"])}
          </span>
          <ChoiceSelect
            label="Нотация"
            showLabel
            value={settings.notation}
            items={[
              { value: "crow", label: "Crow’s foot" },
              { value: "uml", label: "UML" },
            ]}
            disabled={disabled}
            onChange={(notation) => panel.onChange({ notation })}
          />
          <SwitchRow
            label="Показывать типы"
            checked={settings.showTypes}
            disabled={disabled}
            onChange={(showTypes) => panel.onChange({ showTypes })}
          />
          <SwitchRow
            label="Только ключи"
            checked={settings.keysOnly}
            disabled={disabled}
            onChange={(keysOnly) => panel.onChange({ keysOnly })}
          />
          {panel.onLayout && (
            <Button
              variant="outline"
              className="w-full"
              disabled={disabled}
              onClick={panel.onLayout}
            >
              Разложить по связям
            </Button>
          )}
        </Section>
      )}
      {!table && panel.onText && (
        <Section title="Текст">
          <Button
            variant={panel.textOpen ? "secondary" : "outline"}
            className="w-full"
            onClick={() => panel.onText?.(!panel.textOpen)}
          >
            <Icon icon={IconCode} data-icon="inline-start" />
            {panel.textOpen ? "Скрыть текст" : "Открыть как DDL"}
          </Button>
        </Section>
      )}
      {!panel.editing && <DiagramEditAction disabled={disabled} onEdit={panel.onEdit} />}
      {panel.editing && !table && (
        <Section title="Таблицы">
          {settings.tables.map((t) => (
            <button
              key={t.id}
              type="button"
              className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted data-[selected=true]:bg-primary-soft"
              onClick={() => panel.onSelect(t.id)}
            >
              <span
                className="min-w-0 flex-1 truncate"
                title={[t.table.schema, t.table.name].filter(Boolean).join(".")}
              >
                {t.table.schema ? `${t.table.schema}.` : ""}
                {t.table.name}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {t.table.columns.length}
              </span>
            </button>
          ))}
          <Button
            variant="outline"
            className="w-full"
            disabled={disabled}
            onClick={panel.onAddTable}
          >
            <Icon icon={IconPlus} data-icon="inline-start" />
            Таблица
          </Button>
        </Section>
      )}
      {table && !column && (
        <Section title="Таблица">
          <TextField
            label="Имя"
            value={table.table.name}
            disabled={disabled}
            onCommit={(name) => panel.onTable(table.id, { name })}
          />
          <TextField
            label="Схема"
            value={table.table.schema ?? ""}
            disabled={disabled}
            onCommit={(schema) => panel.onTable(table.id, { schema })}
          />
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="flex-1"
              disabled={disabled}
              onClick={() => panel.onAddColumn(table.id)}
            >
              + Колонка
            </Button>
            <Button
              variant="ghost"
              aria-label="Удалить таблицу"
              disabled={disabled}
              onClick={() => panel.onRemoveTable(table.id)}
            >
              <Icon icon={IconTrash} />
            </Button>
          </div>
          {table.table.columns.map((c) => (
            <button
              key={c.id}
              type="button"
              className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-muted data-[selected=true]:bg-primary-soft"
              onClick={() => panel.onSelect(table.id, c.id)}
            >
              <span className="w-8 shrink-0 text-[10px] text-muted-foreground">
                {c.pk ? "PK" : c.fk ? "FK" : ""}
              </span>
              <span className="min-w-0 flex-1 truncate" title={c.name}>
                {c.name}
              </span>
              <span className="max-w-1/2 min-w-0 break-all text-xs text-muted-foreground">
                {c.type}
              </span>
            </button>
          ))}
        </Section>
      )}
      {table && column && (
        <Section title="Колонка">
          <TextField
            label="Имя колонки"
            value={column.name}
            disabled={disabled}
            onCommit={(name) => panel.onColumn(table.id, column.id, { name })}
          />
          <TextField
            label="Тип"
            value={column.type}
            disabled={disabled}
            onCommit={(type) => panel.onColumn(table.id, column.id, { type })}
          />
          <SwitchRow
            label="Первичный ключ (PK)"
            checked={!!column.pk}
            disabled={disabled}
            onChange={(pk) => panel.onColumn(table.id, column.id, { pk })}
          />
          <ChoiceSelect
            label="Внешний ключ (FK)"
            showLabel
            value={column.fk ? `${column.fk.table}|${column.fk.column}` : ("none" as string)}
            disabled={disabled}
            items={[
              { value: "none", label: "Нет" },
              ...settings.tables
                .filter((t) => t.id !== table.id)
                .flatMap((t) =>
                  t.table.columns.map((c) => ({
                    value: `${t.id}|${c.id}`,
                    label: `${t.table.name}.${c.name}`,
                  })),
                ),
            ]}
            onChange={(value) => {
              const [target, id] = value.split("|");
              panel.onColumn(table.id, column.id, {
                fk: value !== "none" && target && id ? { table: target, column: id } : null,
              });
            }}
          />
          <Button
            variant="outline"
            className="w-full"
            disabled={disabled}
            onClick={() => panel.onRemoveColumn(table.id, column.id)}
          >
            Удалить колонку
          </Button>
        </Section>
      )}
    </>
  );
}
