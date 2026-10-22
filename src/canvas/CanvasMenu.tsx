import {
  IconArrowsSplit2,
  IconComponents,
  IconContainer,
  IconCopy,
  IconDownload,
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
import type { BundleMode, BundleSettings } from "./bundle";
import type { Selection } from "./editor";

// What the menu does with edge bundles (editor.ts).
export interface BundleActions {
  // The selected lines into a bundle (a block's links are gathered only
  // as selected lines).
  gather(patch: Partial<BundleSettings>): void;
  change(patch: Partial<BundleSettings>): void;
  dissolve(): void;
  takeOut(): void;
  select(): void;
}

const MODES: { mode: BundleMode; name: string }[] = [
  { mode: "bus", name: "Шина" },
  { mode: "metro", name: "Метро" },
];

// The bundle items for what is selected (editor.ts Selection["bundle"]).
function BundleItems({
  bundle,
  actions,
}: {
  bundle: NonNullable<Selection["bundle"]>;
  actions: BundleActions;
}) {
  const gather = (title: string) => (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        <Icon icon={IconArrowsSplit2} />
        {title}
      </ContextMenuSubTrigger>
      <ContextMenuSubContent className="w-44">
        {MODES.map(({ mode, name }) => (
          <ContextMenuItem key={mode} onClick={() => actions.gather({ mode })}>
            {name}
          </ContextMenuItem>
        ))}
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
  switch (bundle.kind) {
    case "lines":
      return bundle.reason ? (
        <ContextMenuItem disabled className="flex-col items-start gap-0">
          <span className="flex items-center gap-2">
            <Icon icon={IconArrowsSplit2} />
            Собрать в пучок
          </span>
          <span className="text-muted-foreground text-xs">{bundle.reason}</span>
        </ContextMenuItem>
      ) : (
        gather("Собрать в пучок")
      );
    case "block":
      return (
        <>
          <ContextMenuItem onClick={actions.select}>
            <Icon icon={IconArrowsSplit2} />
            Выделить пучок связей
          </ContextMenuItem>
          <ContextMenuItem onClick={actions.dissolve}>Разобрать пучок</ContextMenuItem>
        </>
      );
    case "bundle":
      return (
        <>
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <Icon icon={IconArrowsSplit2} />
              Вид пучка
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="w-44">
              <ContextMenuRadioGroup
                value={bundle.settings.mode}
                onValueChange={(mode) => actions.change({ mode: mode as BundleMode })}
              >
                {MODES.map(({ mode, name }) => (
                  <ContextMenuRadioItem key={mode} value={mode}>
                    {name}
                  </ContextMenuRadioItem>
                ))}
              </ContextMenuRadioGroup>
            </ContextMenuSubContent>
          </ContextMenuSub>
          <ContextMenuItem onClick={actions.dissolve}>Разобрать пучок</ContextMenuItem>
        </>
      );
    case "link":
      return (
        <>
          <ContextMenuItem onClick={actions.takeOut}>
            <Icon icon={IconArrowsSplit2} />
            Вынуть из пучка
          </ContextMenuItem>
          <ContextMenuItem onClick={actions.select}>Выделить весь пучок</ContextMenuItem>
        </>
      );
  }
}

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
  onSaveComponent,
  onBundle,
  onSavePng,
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
  // «Сохранить как компонент» (a single block; components.ts).
  onSaveComponent(): void;
  onBundle: BundleActions;
  // «Сохранить в PNG» (⇧⌘E).
  onSavePng(): void;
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
      <ContextMenuItem disabled={!selection?.canSaveComponent} onClick={onSaveComponent}>
        <Icon icon={IconComponents} />
        Сохранить как компонент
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
      {bundle && <BundleItems bundle={bundle} actions={onBundle} />}
      <ContextMenuItem
        disabled={!!selection && !(selection.ids.length === 1 && selection.types[0] === "frame")}
        onClick={onAddLanes}
      >
        <Icon icon={IconLayoutRows} />
        Добавить дорожки
      </ContextMenuItem>
      <ContextMenuSeparator />
      {/* ⇧⌘E: the selection (a single frame: its content) or the page. */}
      <ContextMenuItem onClick={onSavePng}>
        <Icon icon={IconDownload} />
        Сохранить в PNG
        <ContextMenuShortcut>⇧⌘E</ContextMenuShortcut>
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
