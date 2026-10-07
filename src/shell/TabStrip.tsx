import { IconFolder, IconHome, IconX } from "@tabler/icons-react";
import { cn } from "cn";
import type { MouseEvent } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HOME, type ProjectTab } from "@/tabs/model";
import { useTabs } from "@/tabs/store";
import { useActiveRoute, useTabActions } from "./tabs-routing";

const tabClass = (active: boolean) =>
  cn(
    "group/tab flex h-8 items-center gap-1.5 rounded-md text-sm outline-none transition-colors",
    active
      ? "bg-background text-foreground shadow-xs ring-1 ring-border"
      : "text-muted-foreground hover:bg-muted hover:text-foreground",
  );

// Browser-like tab bar: Home is pinned; project tabs keep a natural width
// (up to 14rem) and shrink evenly when space runs out, down to an icon.
// Tabs close via the button, a middle click, or the context menu.
export function TabStrip() {
  const tabs = useTabs((state) => state.tabs);
  const { activeId } = useActiveRoute();
  const actions = useTabActions();

  return (
    <div
      role="tablist"
      aria-label="Открытые вкладки"
      className="flex min-w-0 flex-1 items-center gap-1"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeId === HOME}
        className={cn(tabClass(activeId === HOME), "shrink-0 px-2.5")}
        onClick={() => actions.select(HOME)}
      >
        <Icon icon={IconHome} className="size-4" />
        Главная
      </button>
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
        {tabs.map((tab) => (
          <TabItem
            key={tab.projectId}
            tab={tab}
            active={tab.projectId === activeId}
            canCloseOthers={tabs.length > 1}
            actions={actions}
          />
        ))}
      </div>
    </div>
  );
}

interface TabItemProps {
  tab: ProjectTab;
  active: boolean;
  canCloseOthers: boolean;
  actions: ReturnType<typeof useTabActions>;
}

function TabItem({ tab, active, canCloseOthers, actions }: TabItemProps) {
  const title = tab.title || "Проект без названия";

  // Middle click closes, like in browsers (mousedown is cancelled to avoid autoscroll).
  const onMouseDown = (event: MouseEvent) => {
    if (event.button === 1) {
      event.preventDefault();
    }
  };
  const onAuxClick = (event: MouseEvent) => {
    if (event.button === 1) {
      event.preventDefault();
      actions.close(tab.projectId);
    }
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger
        className={cn(
          tabClass(active),
          // Natural width up to 14rem, shrinking evenly with the others. The active
          // tab keeps room for its close button.
          "@container basis-56 pr-1 pl-2.5",
          active ? "min-w-24 shrink-[0.5]" : "min-w-10 shrink",
        )}
        onMouseDown={onMouseDown}
        onAuxClick={onAuxClick}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={title}
                className="flex min-w-0 flex-1 items-center gap-1.5 outline-none @max-[4.5rem]:justify-center"
                onClick={() => actions.select(tab.projectId)}
              />
            }
          >
            <Icon icon={IconFolder} className="size-4 shrink-0" />
            <span className="truncate @max-[4.5rem]:hidden">{title}</span>
          </TooltipTrigger>
          <TooltipContent side="bottom">{title}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Закрыть ${title}`}
                className={cn(
                  "shrink-0",
                  // Inactive tabs show the button on hover, and only when wide enough.
                  !active &&
                    "hidden opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100 @[6rem]:inline-flex",
                )}
                onClick={() => actions.close(tab.projectId)}
              />
            }
          >
            <Icon icon={IconX} />
          </TooltipTrigger>
          <TooltipContent side="bottom">
            Закрыть вкладку <Kbd>Средняя кнопка</Kbd>
          </TooltipContent>
        </Tooltip>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuGroup>
          <ContextMenuItem onClick={() => actions.close(tab.projectId)}>Закрыть</ContextMenuItem>
          <ContextMenuItem
            disabled={!canCloseOthers}
            onClick={() => actions.closeOthers(tab.projectId)}
          >
            Закрыть другие
          </ContextMenuItem>
          <ContextMenuItem onClick={actions.closeAll}>Закрыть все</ContextMenuItem>
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  );
}
