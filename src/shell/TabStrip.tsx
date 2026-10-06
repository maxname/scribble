import { Cancel01Icon, Folder01Icon, Home01Icon } from "@hugeicons/core-free-icons";
import { cn } from "cn";
import { type MouseEvent, useEffect, useRef } from "react";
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
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HOME, type ProjectTab } from "@/tabs/model";
import { useTabs } from "@/tabs/store";
import { useActiveRoute, useTabActions } from "./tabs-routing";

const tabClass = (active: boolean) =>
  cn(
    "group/tab flex h-7 shrink-0 items-center gap-1 rounded-md text-xs outline-none transition-colors",
    active
      ? "bg-background text-foreground shadow-xs ring-1 ring-border"
      : "text-muted-foreground hover:bg-muted hover:text-foreground",
  );

// Browser-like tab bar: Home is pinned, project tabs scroll horizontally and
// can be closed (button, middle click, or the context menu).
export function TabStrip() {
  const tabs = useTabs((state) => state.tabs);
  const { activeId } = useActiveRoute();
  const actions = useTabActions();

  return (
    <div role="tablist" aria-label="Open tabs" className="flex min-w-0 flex-1 items-center gap-1">
      <button
        type="button"
        role="tab"
        aria-selected={activeId === HOME}
        className={cn(tabClass(activeId === HOME), "px-2")}
        onClick={() => actions.select(HOME)}
      >
        <Icon icon={Home01Icon} className="size-3.5" />
        Home
      </button>
      <ScrollArea className="min-w-0 flex-1 [mask-image:linear-gradient(to_right,transparent,black_12px,black_calc(100%-12px),transparent)]">
        <div className="flex w-max items-center gap-1 pt-1 pb-2">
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
        <ScrollBar orientation="horizontal" className="data-horizontal:h-1.5" />
      </ScrollArea>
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
  const ref = useRef<HTMLDivElement>(null);
  const title = tab.title || "Untitled project";

  // Keep the active tab in view, also when it grows (e.g. its title loads).
  useEffect(() => {
    const element = ref.current;
    if (!active || !element) {
      return;
    }
    const reveal = () => element.scrollIntoView({ block: "nearest", inline: "nearest" });
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(element);
    return () => observer.disconnect();
  }, [active]);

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
        ref={ref}
        className={cn(tabClass(active), "max-w-56 pr-0.5 pl-2")}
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
                className="flex min-w-0 items-center gap-1.5 outline-none"
                onClick={() => actions.select(tab.projectId)}
              />
            }
          >
            <Icon icon={Folder01Icon} className="size-3.5 shrink-0" />
            <span className="truncate">{title}</span>
          </TooltipTrigger>
          <TooltipContent side="bottom">{title}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Close ${title}`}
                className={cn(
                  !active && "opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100",
                )}
                onClick={() => actions.close(tab.projectId)}
              />
            }
          >
            <Icon icon={Cancel01Icon} />
          </TooltipTrigger>
          <TooltipContent side="bottom">
            Close tab <Kbd>Middle click</Kbd>
          </TooltipContent>
        </Tooltip>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuGroup>
          <ContextMenuItem onClick={() => actions.close(tab.projectId)}>Close</ContextMenuItem>
          <ContextMenuItem
            disabled={!canCloseOthers}
            onClick={() => actions.closeOthers(tab.projectId)}
          >
            Close others
          </ContextMenuItem>
          <ContextMenuItem onClick={actions.closeAll}>Close all</ContextMenuItem>
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  );
}
