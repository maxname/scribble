import {
  IconArrowDown,
  IconArrowUp,
  IconArrowUpRight,
  IconListTree,
  IconTrash,
} from "@tabler/icons-react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/plural";
import { DiagramEditAction } from "./DiagramOverlay";
import { DIAGRAM_INFO } from "./diagram";
import { branchBlocksBlocked } from "./mind-blocks";
import {
  countNodes,
  MIND_COLOR_INFO,
  MIND_COLORS,
  MIND_LAYOUT_INFO,
  MIND_LAYOUTS,
  type MindColor,
  type MindLayout,
  type MindmapSettings,
  type MindNode,
} from "./mindmap";
import { ChoiceSelect, FieldRow, Section, Segmented, SwitchRow, TextField } from "./StylePanel";

export interface MindmapPanelProps {
  settings: MindmapSettings;
  // The picked node and the colour it wears (its branch's, as drawn).
  picked: { node: MindNode; depth: number; parentLayout: MindLayout; color: MindColor } | null;
  sheets: readonly { frameId: string; label: string }[];
  // In its edit mode (else the map as an object).
  editing: boolean;
  onEdit(): void;
  textOpen: boolean;
  onText(open: boolean): void;
  onLayout(layout: MindLayout | null): void;
  onSettings?(patch: Pick<Partial<MindmapSettings>, "colorByBranch" | "roundedBranches">): void;
  onNode(
    item: string,
    patch: {
      text?: string;
      color?: MindColor | null;
      layout?: MindLayout | null;
      progress?: number | null;
      priority?: 1 | 2 | 3 | null;
      done?: boolean;
      note?: string;
      link?: string | null;
      collapsed?: boolean;
    },
  ): void;
  onAddChild(): void;
  // «Добавить»: a branch from the centre, a node at the end of the last one.
  onAddBranch(): void;
  onAddNode(): void;
  onMove(by: -1 | 1): void;
  onOutdent(): void;
  onRemove(): void;
  // «Ветку → блоки на схеме»: the picked branch as blocks beside the map.
  onToBlocks(): void;
}

const LAYOUT_ITEMS = MIND_LAYOUTS.map((layout) => ({
  value: layout,
  label: MIND_LAYOUT_INFO[layout].name,
}));

const NODES = ["узел", "узла", "узлов"] as const;

// The panel of a mind map. As an object: its settings (the structure),
// «Открыть как текст» and «Редактировать». In its edit mode with nothing
// picked: the same settings and «Добавить»; with a node picked: its words,
// branch colour, own structure, marks and place.
export function MindmapSections({
  panel,
  disabled,
}: {
  panel: MindmapPanelProps;
  disabled: boolean;
}) {
  const { settings, picked, editing } = panel;
  const root = settings.root;
  const node = picked?.node;
  const isRoot = node?.id === root.id;
  const count = countNodes(root) + 1;
  return (
    <>
      {!node && (
        <Section title={DIAGRAM_INFO.mindmap.name} aside={`${count} ${plural(count, NODES)}`}>
          <ChoiceSelect
            label="Структура"
            showLabel
            items={LAYOUT_ITEMS}
            value={root.layout ?? "mindmap"}
            disabled={disabled}
            onChange={(layout) => panel.onNode(root.id, { layout })}
          />
          <SwitchRow
            label="Цвет по веткам"
            hint="у каждой ветки свой оттенок"
            checked={settings.colorByBranch !== false}
            disabled={disabled || !panel.onSettings}
            onChange={(colorByBranch) => panel.onSettings?.({ colorByBranch })}
          />
          <SwitchRow
            label="Скруглённые ветки"
            checked={settings.roundedBranches !== false}
            disabled={disabled || !panel.onSettings}
            onChange={(roundedBranches) => panel.onSettings?.({ roundedBranches })}
          />
          <Button
            variant={panel.textOpen ? "secondary" : "outline"}
            className="w-full"
            onClick={() => panel.onText(!panel.textOpen)}
          >
            <Icon icon={IconListTree} data-icon="inline-start" />
            {panel.textOpen ? "Скрыть текст" : DIAGRAM_INFO.mindmap.text}
          </Button>
        </Section>
      )}

      {!editing && <DiagramEditAction disabled={disabled} onEdit={panel.onEdit} />}

      {editing && !node && (
        <Section title="Добавить">
          <div className="grid grid-cols-2 gap-1">
            <Button variant="outline" disabled={disabled} onClick={panel.onAddBranch}>
              Ветка
            </Button>
            <Button
              variant="outline"
              disabled={disabled || root.children.length === 0}
              onClick={panel.onAddNode}
            >
              Узел
            </Button>
          </div>
        </Section>
      )}

      {node && picked && (
        <Section
          title={isRoot ? "Центр" : "Узел"}
          aside={isRoot ? undefined : `уровень ${picked.depth}`}
        >
          <TextField
            key={`${node.id}-text`}
            label="Текст"
            value={node.text}
            disabled={disabled}
            onCommit={(text) => panel.onNode(node.id, { text })}
          />
        </Section>
      )}

      {node && picked && !isRoot && (
        <Section title="Ветка" aside={colorName(picked.color)}>
          <FieldRow label="Цвет">
            <div className="flex flex-1 flex-wrap gap-1">
              {MIND_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={MIND_COLOR_INFO[color].name}
                  aria-pressed={node.color === color}
                  disabled={disabled}
                  onClick={() =>
                    panel.onNode(node.id, { color: node.color === color ? null : color })
                  }
                  className="size-6 rounded-full border-2 outline-none aria-pressed:ring-2 aria-pressed:ring-ring aria-pressed:ring-offset-1"
                  style={{
                    background: MIND_COLOR_INFO[color].fill,
                    borderColor: MIND_COLOR_INFO[color].line,
                  }}
                />
              ))}
            </div>
          </FieldRow>
          <ChoiceSelect
            label="Структура"
            showLabel
            items={
              [
                // Short, so it fits the field whole (the branch it
                // follows shows its structure on the canvas).
                { value: "inherit", label: "Как у ветки" },
                ...LAYOUT_ITEMS.filter(
                  (item) => item.value !== "mindmap" && item.value !== "ishikawa",
                ),
              ] as { value: string; label: string }[]
            }
            value={node.layout ?? ("inherit" as string)}
            disabled={disabled}
            onChange={(value) =>
              panel.onNode(node.id, {
                layout: value === "inherit" ? null : (value as MindLayout),
              })
            }
          />
        </Section>
      )}

      {node && picked && (
        <Section title="Метки">
          <Segmented
            label="Прогресс"
            showLabel
            value={[node.progress === undefined ? "none" : String(node.progress)]}
            disabled={disabled}
            onChange={([value]) =>
              value && panel.onNode(node.id, { progress: value === "none" ? null : Number(value) })
            }
            items={["none", "25", "50", "75", "100"].map((value) => ({
              value,
              label: value === "none" ? "Без прогресса" : `${value}%`,
              content: <span className="text-[11px]">{value === "none" ? "—" : value}</span>,
            }))}
          />
          <Segmented
            label="Приоритет"
            showLabel
            value={[node.priority ? String(node.priority) : "none"]}
            disabled={disabled}
            onChange={([value]) =>
              value &&
              panel.onNode(node.id, {
                priority: value === "none" ? null : (Number(value) as 1 | 2 | 3),
              })
            }
            items={["none", "1", "2", "3"].map((value) => ({
              value,
              label: value === "none" ? "Без приоритета" : `Приоритет ${value}`,
              content: <span className="text-xs">{value === "none" ? "—" : value}</span>,
            }))}
          />
          <SwitchRow
            label="Готово"
            checked={!!node.done}
            disabled={disabled}
            onChange={(done) => panel.onNode(node.id, { done })}
          />
          <TextField
            key={`${node.id}-note`}
            label="Заметка"
            value={node.note ?? ""}
            placeholder="Необязательно"
            disabled={disabled}
            onCommit={(note) => panel.onNode(node.id, { note })}
          />
          <ChoiceSelect
            label="Ссылка на лист"
            showLabel
            items={[
              { value: "none", label: "Нет" },
              ...panel.sheets.map((sheet) => ({ value: sheet.frameId, label: sheet.label })),
            ]}
            value={node.link?.frame ?? "none"}
            disabled={disabled}
            onChange={(link) => panel.onNode(node.id, { link: link === "none" ? null : link })}
          />
          {node.children.length > 0 && (
            <SwitchRow
              label="Свернуть ветку"
              hint={`внутри ${countNodes(node)} ${plural(countNodes(node), NODES)}`}
              checked={!!node.collapsed}
              disabled={disabled}
              onChange={(collapsed) => panel.onNode(node.id, { collapsed })}
            />
          )}
        </Section>
      )}

      {node && picked && (
        <Section title="Место">
          <Button
            variant="outline"
            className="w-full"
            disabled={disabled}
            onClick={panel.onAddChild}
          >
            Дочерний узел{" "}
            <span className="ml-auto font-mono text-muted-foreground text-xs">Tab</span>
          </Button>
          {!isRoot && (
            <div className="flex gap-1">
              <Button
                variant="outline"
                size="icon"
                aria-label="Выше"
                disabled={disabled}
                onClick={() => panel.onMove(-1)}
              >
                <Icon icon={IconArrowUp} />
              </Button>
              <Button
                variant="outline"
                size="icon"
                aria-label="Ниже"
                disabled={disabled}
                onClick={() => panel.onMove(1)}
              >
                <Icon icon={IconArrowDown} />
              </Button>
              <Button
                variant="outline"
                className="flex-1 px-2"
                disabled={disabled || picked.depth < 2}
                onClick={panel.onOutdent}
              >
                Уровень выше
              </Button>
              <Button
                variant="outline"
                size="icon"
                aria-label="Удалить ветку"
                disabled={disabled}
                onClick={panel.onRemove}
              >
                <Icon icon={IconTrash} />
              </Button>
            </div>
          )}
        </Section>
      )}

      {(editing || node) && (
        <Section title="Действия">
          <BranchToBlocks
            label={isRoot ? "Всю карту → блоки на схеме" : "Ветку → блоки на схеме"}
            blocked={branchBlocksBlocked(!!node, !disabled)}
            onClick={panel.onToBlocks}
          />
        </Section>
      )}
    </>
  );
}

// «Синяя» (the section «Ветка»'s aside).
function colorName(color: MindColor): string {
  const name = MIND_COLOR_INFO[color].name;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// «Ветку → блоки на схеме», and on the line under it why it is off.
function BranchToBlocks({
  label,
  blocked,
  onClick,
}: {
  label: string;
  blocked: string | null;
  onClick(): void;
}) {
  return (
    <>
      <Button
        variant="outline"
        className="w-full justify-start"
        disabled={!!blocked}
        onClick={onClick}
      >
        <Icon icon={IconArrowUpRight} data-icon="inline-start" />
        {label}
      </Button>
      {blocked && (
        <span title={blocked} className="truncate text-[11px] text-muted-foreground">
          {blocked}
        </span>
      )}
    </>
  );
}
