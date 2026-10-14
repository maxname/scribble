import {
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
  ContextMenuSeparator,
  ContextMenuShortcut,
} from "@/components/ui/context-menu";
import type { ArrangeOp } from "./arrange";
import type { Selection } from "./editor";

// The canvas's right-click menu for the selection (the editor selects what
// is under the pointer first).
export function CanvasMenu({
  selection,
  onGroup,
  onUngroup,
  onDuplicate,
  onArrange,
  onDelete,
  onAddZone,
  onAddLanes,
  onDuplicateAsRef,
}: {
  selection: Selection | null;
  onGroup(): void;
  onUngroup(): void;
  onDuplicate(): void;
  onArrange(op: ArrangeOp): void;
  onDelete(): void;
  onAddZone(): void;
  onAddLanes(): void;
  onDuplicateAsRef(): void;
}) {
  const none = !selection;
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
      <ContextMenuItem
        disabled={!selection?.canAddZone || selection.types.includes("zone")}
        onClick={onAddZone}
      >
        <Icon icon={IconShield} />
        Обвести зоной безопасности
      </ContextMenuItem>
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
