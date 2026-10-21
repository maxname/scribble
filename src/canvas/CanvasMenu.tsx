import {
  IconArrowsSplit2,
  IconContainer,
  IconCopy,
  IconLayoutRows,
  IconLink,
  IconShield,
  IconStackBackward,
  IconStackForward,
  IconTrash,
} from "@tabler/icons-react";
import { IconGroup, IconUngroup } from "@/components/custom-icons";
import { Icon } from "@/components/icon";
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@/components/ui/context-menu";
import type { ArrangeOp } from "./arrange";
import type { BundleSettings } from "./bundle";
import type { Selection } from "./editor";

// The canvas's right-click menu for the selection (the editor selects what
// is under the pointer first).
export function CanvasMenu({
  selection,
  onGroup,
  onUngroup,
  onWrap,
  onDuplicate,
  onArrange,
  onDelete,
  onAddZone,
  onAddLanes,
  onDuplicateAsRef,
  onBundle,
}: {
  selection: Selection | null;
  onGroup(): void;
  onUngroup(): void;
  onWrap(): void;
  onDuplicate(): void;
  onArrange(op: ArrangeOp): void;
  onDelete(): void;
  onAddZone(): void;
  onAddLanes(): void;
  onDuplicateAsRef(): void;
  onBundle(patch: Partial<BundleSettings> | null): void;
}) {
  const none = !selection;
  const bundle = selection?.bundle;
  return (
    <ContextMenuContent className="w-60">
      <ContextMenuItem disabled={!selection || selection.units < 2} onClick={onGroup}>
        <Icon icon={IconGroup} />
        Сгруппировать
        <ContextMenuShortcut>⌘G</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem disabled={!selection?.hasGroups} onClick={onUngroup}>
        <Icon icon={IconUngroup} />
        Разгруппировать
        <ContextMenuShortcut>⇧⌘G</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem disabled={!selection?.canWrap} onClick={onWrap}>
        <Icon icon={IconContainer} />В контейнер
        <ContextMenuShortcut>⌥⌘G</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem disabled={none} onClick={onDuplicate}>
        <Icon icon={IconCopy} />
        Дублировать
        <ContextMenuShortcut>⌘D</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem disabled={!selection?.canRefer} onClick={onDuplicateAsRef}>
        <Icon icon={IconLink} />
        Дублировать как ссылку
      </ContextMenuItem>
      <ContextMenuItem disabled={none} onClick={() => onArrange("front")}>
        <Icon icon={IconStackForward} />
        На передний план
        <ContextMenuShortcut>⌥⌘]</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem disabled={none} onClick={() => onArrange("back")}>
        <Icon icon={IconStackBackward} />
        На задний план
        <ContextMenuShortcut>⌥⌘[</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem disabled={!selection?.canAddZone} onClick={onAddZone}>
        <Icon icon={IconShield} />
        Обвести зоной безопасности
      </ContextMenuItem>
      {bundle && !bundle.settings && (
        <ContextMenuItem onClick={() => onBundle({ mode: "tree" })}>
          <Icon icon={IconArrowsSplit2} />
          Собрать в пучок
          <ContextMenuShortcut>B</ContextMenuShortcut>
        </ContextMenuItem>
      )}
      {bundle && (
        // A block with several links, or lines sharing a block: their bundle.
        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <Icon icon={IconArrowsSplit2} />
            Пучок связей
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-56">
            <ContextMenuRadioGroup
              value={bundle.settings?.mode ?? "apart"}
              onValueChange={(value) =>
                onBundle(value === "apart" ? null : { mode: value as BundleSettings["mode"] })
              }
            >
              <ContextMenuRadioItem value="apart">Отдельно</ContextMenuRadioItem>
              <ContextMenuRadioItem value="tree">Шина</ContextMenuRadioItem>
              <ContextMenuRadioItem value="metro">Метро</ContextMenuRadioItem>
            </ContextMenuRadioGroup>
          </ContextMenuSubContent>
        </ContextMenuSub>
      )}
      <ContextMenuItem
        disabled={!!selection && !(selection.ids.length === 1 && selection.types[0] === "frame")}
        onClick={onAddLanes}
      >
        <Icon icon={IconLayoutRows} />
        Добавить дорожки
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem variant="destructive" disabled={none} onClick={onDelete}>
        <Icon icon={IconTrash} />
        Удалить
        <ContextMenuShortcut>Del</ContextMenuShortcut>
      </ContextMenuItem>
    </ContextMenuContent>
  );
}
