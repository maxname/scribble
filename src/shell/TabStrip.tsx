import { IconFolder, IconHome, IconX } from "@tabler/icons-react";
import { cn } from "cn";
import { Fragment, type MouseEvent, useEffect, useRef } from "react";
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
    "group/tab flex h-8 items-center rounded-lg text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
    active
      ? "bg-card font-medium text-foreground shadow-control"
      : "text-muted-foreground hover:bg-card/60 hover:text-foreground",
  );

// A thin divider between inactive tabs (hidden next to the active one).
function Separator({ hidden }: { hidden: boolean }) {
  return (
    <span
      aria-hidden
      className={cn("h-4 w-px shrink-0 bg-input opacity-70", hidden && "opacity-0")}
    />
  );
}

// Browser-like tab bar on a muted track: Home is a pinned icon; project tabs
// are up to 180px and shrink evenly when space runs out. Below 72px inactive
// tabs collapse to an icon (down to 36px); the active one keeps 140px. When
// even that does not fit (many tabs in a narrow window), the track scrolls
// instead of pushing the header out, keeping the active tab in view.
// Tabs close via the button, a middle click, or the context menu.
export function TabStrip() {
  const tabs = useTabs((state) => state.tabs);
  const { activeId } = useActiveRoute();
  const actions = useTabActions();
  const homeActive = activeId === HOME;
  const track = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new active tab or tab count
  useEffect(() => {
    track.current
      ?.querySelector('[role="tab"][aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeId, tabs.length]);

  return (
    <div
      ref={track}
      role="tablist"
      aria-label="Открытые вкладки"
      className="flex h-9 min-w-0 shrink items-center gap-0.5 overflow-x-auto rounded-[10px] bg-muted p-0.5 [scrollbar-width:none]"
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              role="tab"
              aria-selected={homeActive}
              aria-label="Главная"
              className={cn(
                tabClass(homeActive),
                "size-8 shrink-0 justify-center",
                homeActive && "text-primary",
              )}
              onClick={() => actions.select(HOME)}
            />
          }
        >
          <Icon icon={IconHome} className="size-[15px]" />
        </TooltipTrigger>
        <TooltipContent side="bottom">Главная</TooltipContent>
      </Tooltip>
      {tabs.map((tab, index) => {
        const active = tab.projectId === activeId;
        const previousActive = index === 0 ? homeActive : tabs[index - 1]?.projectId === activeId;
        return (
          <Fragment key={tab.projectId}>
            <Separator hidden={active || previousActive} />
            <TabItem tab={tab} active={active} canCloseOthers={tabs.length > 1} actions={actions} />
          </Fragment>
        );
      })}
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
          // Natural width up to 180px, shrinking evenly with the others. The active
          // tab keeps 140px for its title and close button.
          "@container w-45 shrink basis-45 pr-1.5",
          active ? "min-w-35" : "min-w-9",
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
                className="flex min-w-0 flex-1 items-center gap-1.5 self-stretch pl-2.5 outline-none @max-[4.5rem]:justify-center @max-[4.5rem]:pl-1.5"
                onClick={() => actions.select(tab.projectId)}
              />
            }
          >
            <Icon icon={IconFolder} className={cn("size-3.5 shrink-0", active && "text-primary")} />
            <span className="truncate @max-[4.5rem]:hidden">{title}</span>
          </TooltipTrigger>
          <TooltipContent side="bottom">{title}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Закрыть ${title}`}
                className={cn(
                  "size-5 shrink-0 rounded-md text-muted-foreground [&_svg]:size-3",
                  // Inactive tabs show the button only when wide enough.
                  !active && "hidden opacity-80 hover:opacity-100 @[6rem]:inline-flex",
                )}
                onClick={() => actions.close(tab.projectId)}
              />
            }
          >
            <Icon icon={IconX} stroke={2.25} />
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
