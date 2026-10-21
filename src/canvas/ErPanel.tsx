import {
  IconArrowDown,
  IconArrowUp,
  IconCode,
  IconLayoutDistributeHorizontal,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { DiagramEditAction } from "./DiagramOverlay";
import { DEFAULT_SHOWN } from "./er";
import {
  type ErColumnPatch,
  type ErPick,
  type ErSettings,
  type ErTablePatch,
  erRows,
  erTableRelations,
} from "./er-diagram";
import {
  ChoiceSelect,
  FieldRow,
  Section,
  Segmented,
  Stepper,
  SwitchRow,
  TextField,
} from "./StylePanel";

export interface ErPanelProps {
  settings: ErSettings;
  picked: ErPick | null;
  editing: boolean;
  onEdit(): void;
  textOpen?: boolean;
  onText?(open: boolean): void;
  onChange(patch: Partial<Pick<ErSettings, "notation" | "showTypes" | "keysOnly">>): void;
  onSelect(table: string, column?: string | null): void;
  onRelation(id: string | null): void;
  onTable(table: string, patch: ErTablePatch): void;
  onColumn(table: string, column: string, patch: ErColumnPatch): void;
  onMoveColumn(table: string, column: string, by: -1 | 1): void;
  onAddTable(): void;
  onAddColumn(table: string): void;
  onRemoveTable(table: string): void;
  onRemoveColumn(table: string, column: string): void;
  onLayout?(): void;
}

// A column's key badges in the panel: PK, FK.
function Keys({ pk, fk }: { pk?: boolean; fk?: boolean }) {
  const badge = "rounded-[3px] px-1 font-mono font-semibold text-[9.5px]";
  return (
    <>
      {pk && <span className={cn(badge, "bg-warning/15 text-warning")}>PK</span>}
      {fk && <span className={cn(badge, "bg-info/15 text-info")}>FK</span>}
    </>
  );
}

// The data model's sections (the spec's 2.9): as an object and in its edit
// mode with nothing picked, the model's settings («Нотация», «Типы колонок»,
// «Только ключи», «Разложить по связям»), «Добавить» (editing) and «Открыть
// как DDL»; with a table picked, «Таблица» (name, schema, folding, how many
// columns show), «Колонки N из M» (a click picks one; «+ Колонка»),
// «Колонка» for the picked one (name, type, keys, ↑↓) and «Связи» (a click
// lights the relation's columns in both tables).
export function ErSections({ panel, disabled }: { panel: ErPanelProps; disabled: boolean }) {
  const { settings, picked } = panel;
  const table = settings.tables.find((t) => t.id === picked?.table);
  const count = settings.tables.length;
  if (!table) {
    return (
      <>
        <Section
          title="Модель данных"
          aside={`${count} ${plural(count, ["таблица", "таблицы", "таблиц"])}`}
        >
          {/* Under its label: «Crow’s foot» is too long for half of a row. */}
          <Segmented
            label="Нотация"
            showLabel
            items={[
              { value: "crow", label: "Crow’s foot", content: "Crow’s foot" },
              { value: "uml", label: "UML", content: "UML" },
            ]}
            value={[settings.notation]}
            disabled={disabled}
            onChange={([notation]) =>
              panel.onChange({ notation: notation === "uml" ? "uml" : "crow" })
            }
          />
          <SwitchRow
            label="Типы колонок"
            hint="int, text, uuid…"
            checked={settings.showTypes}
            disabled={disabled}
            onChange={(showTypes) => panel.onChange({ showTypes })}
          />
          <SwitchRow
            label="Только ключи"
            hint="скрыть обычные колонки"
            checked={settings.keysOnly}
            disabled={disabled}
            onChange={(keysOnly) => panel.onChange({ keysOnly })}
          />
          {panel.onLayout && count > 1 && (
            <Button
              variant="outline"
              className="w-full"
              disabled={disabled}
              onClick={panel.onLayout}
            >
              <Icon icon={IconLayoutDistributeHorizontal} data-icon="inline-start" />
              Разложить по связям
            </Button>
          )}
        </Section>
        {panel.editing && (
          <Section title="Добавить">
            <Button
              variant="outline"
              className="w-full justify-start"
              disabled={disabled}
              onClick={panel.onAddTable}
            >
              <Icon icon={IconPlus} data-icon="inline-start" />
              <span className="flex-1 text-left">Таблица</span>
              <span className="font-mono text-[11px] text-muted-foreground">T</span>
            </Button>
          </Section>
        )}
        {panel.onText && (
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
      </>
    );
  }
  const { columns } = table.table;
  const column = picked?.relation ? undefined : columns.find((c) => c.id === picked?.column);
  const shown = erRows(settings, table.table).columns.length;
  const relations = erTableRelations(settings, table.id);
  const targets = settings.tables
    .filter((t) => t.id !== table.id)
    .flatMap((t) =>
      t.table.columns.map((c) => ({
        value: `${t.id}|${c.id}`,
        label: `${t.table.name}.${c.name}`,
      })),
    );
  return (
    <>
      <Section title="Таблица">
        <TextField
          key={`${table.id}-name`}
          label="Имя"
          name="Имя таблицы"
          value={table.table.name}
          mono
          disabled={disabled}
          onCommit={(name) => panel.onTable(table.id, { name })}
        />
        <TextField
          key={`${table.id}-schema`}
          label="Схема"
          value={table.table.schema ?? ""}
          placeholder="public"
          mono
          disabled={disabled}
          onCommit={(schema) => panel.onTable(table.id, { schema })}
        />
        <SwitchRow
          label="Свернуть до заголовка"
          checked={!!table.table.collapsed}
          disabled={disabled}
          onChange={(collapsed) => panel.onTable(table.id, { collapsed })}
        />
        {!table.table.collapsed && columns.length > 1 && (
          <FieldRow label="Видно">
            <Stepper
              label="Сколько колонок видно"
              className="min-w-0 flex-1"
              value={Math.min(table.table.shown ?? DEFAULT_SHOWN, columns.length)}
              min={1}
              max={columns.length}
              disabled={disabled}
              onChange={(value) => panel.onTable(table.id, { shown: value })}
            />
          </FieldRow>
        )}
        <Button
          variant="outline"
          className="w-full"
          disabled={disabled}
          onClick={() => panel.onRemoveTable(table.id)}
        >
          <Icon icon={IconTrash} data-icon="inline-start" />
          Удалить таблицу
        </Button>
      </Section>
      <Section title="Колонки" aside={`${shown} из ${columns.length}`}>
        <div className="flex flex-col gap-1">
          {columns.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={item.id === column?.id}
              onClick={() => panel.onSelect(table.id, item.id === column?.id ? null : item.id)}
              className="flex h-7 items-center gap-1.5 rounded-md border bg-card px-2 text-left font-mono text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 aria-pressed:border-ring aria-pressed:ring-2 aria-pressed:ring-ring/20"
            >
              <span
                title={item.name}
                className={cn("min-w-0 flex-1 truncate", item.pk && "font-bold")}
              >
                {item.name || "—"}
              </span>
              <Keys pk={item.pk} fk={!!item.fk} />
              <span
                title={item.type}
                className="max-w-1/3 truncate text-[11px] text-muted-foreground"
              >
                {item.type}
              </span>
            </button>
          ))}
          <Button
            variant="outline"
            className="w-full justify-start border-dashed"
            disabled={disabled || !panel.editing}
            onClick={() => panel.onAddColumn(table.id)}
          >
            <Icon icon={IconPlus} data-icon="inline-start" />
            <span className="flex-1 text-left">Колонка</span>
            <span className="font-mono text-[11px] text-muted-foreground">Enter</span>
          </Button>
        </div>
      </Section>
      {column && (
        <Section title="Колонка" aside={column.name}>
          <TextField
            key={`${column.id}-name`}
            label="Имя"
            name="Имя колонки"
            value={column.name}
            mono
            disabled={disabled}
            onCommit={(name) => panel.onColumn(table.id, column.id, { name })}
          />
          <TextField
            key={`${column.id}-type`}
            label="Тип"
            name="Тип колонки"
            value={column.type}
            placeholder="bigint"
            mono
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
            label="Ссылается на (FK)"
            showLabel
            items={[{ value: "none", label: "Нет" }, ...targets]}
            value={column.fk ? `${column.fk.table}|${column.fk.column}` : "none"}
            disabled={disabled}
            onChange={(value: string) => {
              const [target, other] = value.split("|");
              panel.onColumn(table.id, column.id, {
                fk: value === "none" || !target || !other ? null : { table: target, column: other },
              });
            }}
          />
          <div className="flex gap-1">
            <Button
              variant="outline"
              size="icon"
              aria-label="Выше"
              disabled={disabled || columns[0]?.id === column.id}
              onClick={() => panel.onMoveColumn(table.id, column.id, -1)}
            >
              <Icon icon={IconArrowUp} />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Ниже"
              disabled={disabled || columns.at(-1)?.id === column.id}
              onClick={() => panel.onMoveColumn(table.id, column.id, 1)}
            >
              <Icon icon={IconArrowDown} />
            </Button>
            <Button
              variant="outline"
              className="flex-1"
              disabled={disabled}
              onClick={() => panel.onRemoveColumn(table.id, column.id)}
            >
              <Icon icon={IconTrash} data-icon="inline-start" />
              Удалить
            </Button>
          </div>
        </Section>
      )}
      <Section title="Связи" aside={`${relations.length}`}>
        {relations.length > 0 && (
          <div className="flex flex-col gap-1">
            {relations.map((relation) => (
              <button
                key={relation.id}
                type="button"
                aria-pressed={picked?.relation === relation.id}
                onClick={() =>
                  panel.onRelation(picked?.relation === relation.id ? null : relation.id)
                }
                className="flex h-7 items-center gap-1.5 rounded-md border bg-card px-2 text-left font-mono text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 aria-pressed:border-ring aria-pressed:ring-2 aria-pressed:ring-ring/20"
              >
                <span title={relation.from} className="min-w-0 truncate">
                  {relation.from}
                </span>
                <span className="flex-none text-muted-foreground">→</span>
                <span title={relation.to} className="min-w-0 flex-1 truncate">
                  {relation.to}
                </span>
                <span className="flex-none text-[10.5px] text-muted-foreground">
                  {relation.cardinality}
                </span>
              </button>
            ))}
          </div>
        )}
      </Section>
    </>
  );
}
