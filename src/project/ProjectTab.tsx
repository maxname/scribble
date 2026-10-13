import {
  IconDots,
  IconDownload,
  IconLayoutSidebar,
  IconLayoutSidebarRight,
  IconLock,
  IconLogout,
  IconPencil,
  IconSitemap,
  IconSparkles,
  IconTrash,
  IconUsers,
  IconX,
} from "@tabler/icons-react";
import { cn } from "cn";
import { useEffect, useMemo, useState } from "react";
import { usePanelRef } from "react-resizable-panels";
import { useNavigate, useParams } from "react-router";
import { activityOf, useAgent } from "@/agent/agent-store";
import { ApiError } from "@/api/client";
import { useAgentStatus, usePages, useProject } from "@/api/queries";
import type { Project } from "@/api/types";
import { PageCanvas } from "@/canvas/PageCanvas";
import { useProjectPresence } from "@/collab/usePresence";
import { StateIcon, StateScreen } from "@/components/brand";
import { Icon } from "@/components/icon";
import { RoleBadge } from "@/components/role-badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DiagramImportDialog } from "@/diagram/DiagramImportDialog";
import { errorMessage } from "@/lib/notify";
import { useTabActions } from "@/shell/tabs-routing";
import { projectPath } from "@/tabs/model";
import { useTabs } from "@/tabs/store";
import { SIDEBAR_WIDTH, useOutline, useSection } from "./outline-store";
import { PagesSidebar } from "./PagesSidebar";
import { PresenceStack } from "./PresenceStack";
import { ProjectDialogs } from "./ProjectDialogs";
import { ShareDialog } from "./ShareDialog";

export function ProjectTab() {
  const { projectId = "", pageId } = useParams();
  const project = useProject(projectId);

  if (project.isPending) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex h-11 items-center gap-2 border-b px-2">
          <Skeleton className="h-4 w-40" />
        </div>
        <div className="flex min-h-0 flex-1">
          <div className="flex w-60 flex-col gap-1 border-r p-2">
            <Skeleton className="h-8" />
            <Skeleton className="h-8" />
          </div>
        </div>
      </div>
    );
  }
  if (project.isError) {
    return (
      <ProjectUnavailable
        projectId={projectId}
        error={project.error}
        retry={() => void project.refetch()}
      />
    );
  }
  return <ProjectWorkspace project={project.data} pageId={pageId} />;
}

function ProjectUnavailable({
  projectId,
  error,
  retry,
}: {
  projectId: string;
  error: Error;
  retry(): void;
}) {
  const actions = useTabActions();
  const gone = error instanceof ApiError && error.status === 404;
  return (
    <StateScreen
      media={
        <StateIcon>
          <Icon icon={IconLock} />
        </StateIcon>
      }
      title={gone ? "Проект удалён или доступ закрыт" : "Не удалось загрузить проект"}
      description={gone ? "Попросите владельца проекта открыть доступ." : errorMessage(error)}
      action={
        gone ? (
          <Button variant="outline" onClick={() => actions.forget(projectId)}>
            Закрыть вкладку
          </Button>
        ) : (
          <Button variant="outline" onClick={retry}>
            Повторить
          </Button>
        )
      }
    />
  );
}

function ProjectWorkspace({ project, pageId }: { project: Project; pageId: string | undefined }) {
  const navigate = useNavigate();
  const actions = useTabActions();
  const pages = usePages(project.id);
  const sidebar = usePanelRef();
  // The sidebar opens as it was left (read once: the panel owns it after).
  const [saved] = useState(() => useOutline.getState().sidebar);
  const setSidebar = useOutline((state) => state.setSidebar);
  const [collapsed, setCollapsed] = useState(saved.hidden);
  // My agent at work on one of this project's pages («pageId|label»: a
  // string, so the store's other changes do not re-render).
  const agentAt = useAgent((state) => {
    for (const page of pages.data ?? []) {
      const label = activityOf(state.conversations[page.id]);
      if (label) return `${page.id}|${label}`;
    }
    return "";
  });
  const [agentPage = "", agentLabel = ""] = agentAt.split("|");
  const myAgent = useMemo(
    () => (agentPage && agentLabel ? { pageId: agentPage, label: agentLabel } : null),
    [agentPage, agentLabel],
  );
  const presence = useProjectPresence(project.id, pageId, myAgent);
  const [dialog, setDialog] = useState<
    "share" | "rename" | "delete" | "leave" | "export" | "diagram" | null
  >(null);

  const tab = useTabs((state) => state.tabs.find((item) => item.projectId === project.id));
  const isOwner = project.role === "owner";
  const canEdit = project.role !== "viewer";
  // The canvas' properties panel, shown until hidden (remembered).
  const properties = useSection("properties");
  // The agent's panel takes the right panel's place while open.
  const agentOn = useAgentStatus().data?.enabled === true;
  const agentOpen = useOutline((state) => state.panel === "agent") && properties.open;
  const toggleAgent = () => {
    const outline = useOutline.getState();
    if (agentOpen) {
      outline.setPanel("properties");
      // Viewers have no properties panel: closing the agent hides the panel.
      if (!canEdit) outline.setSection("properties", false);
    } else {
      outline.setPanel("agent");
      outline.setSection("properties", true);
    }
  };
  const activePage = pages.data?.find((page) => page.id === pageId);

  // Keep the tab's title in sync (the tab may appear only after hydration).
  useEffect(() => {
    if (tab && tab.title !== project.name) {
      useTabs.getState().update(project.id, { title: project.name });
    }
  }, [tab, project.id, project.name]);

  // No page (or a deleted one) in the URL: show the page last open in this tab, else the first.
  const rememberedPageId = tab?.pageId ?? null;
  useEffect(() => {
    const list = pages.data;
    if (!list?.length || (pageId && list.some((page) => page.id === pageId))) {
      return;
    }
    const target = list.find((page) => page.id === rememberedPageId) ?? list[0];
    if (target) {
      void navigate(projectPath(project.id, target.id), { replace: true });
    }
  }, [pages.data, pageId, rememberedPageId, project.id, navigate]);

  const toggleSidebar = () => {
    if (sidebar.current?.isCollapsed()) {
      // Back to the width it had (not the minimum, when it opened hidden).
      sidebar.current.resize(`${useOutline.getState().sidebar.width}px`);
    } else {
      sidebar.current?.collapse();
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2.5 border-b bg-card pr-2.5 pl-2">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                aria-label={collapsed ? "Показать боковую панель" : "Скрыть боковую панель"}
                aria-pressed={!collapsed}
                onClick={toggleSidebar}
              />
            }
          >
            <Icon icon={IconLayoutSidebar} />
          </TooltipTrigger>
          <TooltipContent>
            {collapsed ? "Показать боковую панель" : "Скрыть боковую панель"}
          </TooltipContent>
        </Tooltip>
        <div className="flex min-w-0 items-center gap-1.5 text-sm">
          <h1 className="truncate font-semibold">{project.name}</h1>
          {activePage && (
            <>
              <span aria-hidden className="text-input">
                /
              </span>
              <span className="truncate text-muted-foreground">{activePage.name}</span>
            </>
          )}
        </div>
        <RoleBadge role={project.role} />
        <div className="ml-auto flex items-center gap-2.5">
          <PresenceStack project={project} presence={presence} />
          <Separator orientation="vertical" className="h-5 data-vertical:self-center" />
          {agentOn && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    aria-pressed={agentOpen}
                    onClick={toggleAgent}
                    className={cn(
                      agentOpen &&
                        "bg-primary/13 text-primary hover:bg-primary/18 hover:text-primary",
                    )}
                  />
                }
              >
                <Icon icon={IconSparkles} data-icon="inline-start" />
                Агент
              </TooltipTrigger>
              <TooltipContent>
                {agentOpen ? "Закрыть агента" : "Спросить агента о схеме"} <Kbd>⌘K</Kbd>
              </TooltipContent>
            </Tooltip>
          )}
          <Button variant="outline" onClick={() => setDialog("share")}>
            <Icon icon={IconUsers} data-icon="inline-start" />
            Поделиться
          </Button>
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger
                render={
                  <DropdownMenuTrigger
                    render={<Button variant="ghost" size="icon" aria-label="Действия с проектом" />}
                  />
                }
              >
                <Icon icon={IconDots} />
              </TooltipTrigger>
              <TooltipContent>Действия с проектом</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="min-w-44">
              <DropdownMenuGroup>
                {isOwner && (
                  <DropdownMenuItem onClick={() => setDialog("rename")}>
                    <Icon icon={IconPencil} />
                    Переименовать проект
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => setDialog("export")}>
                  <Icon icon={IconDownload} />
                  Экспортировать проект…
                </DropdownMenuItem>
                {canEdit && (
                  <DropdownMenuItem onClick={() => setDialog("diagram")}>
                    <Icon icon={IconSitemap} />
                    <span className="flex-1">Импорт диаграммы…</span>
                    <span className="text-[11px] text-muted-foreground">Mermaid, draw.io</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => actions.close(project.id)}>
                  <Icon icon={IconX} />
                  Закрыть вкладку
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => setDialog("leave")}>
                  <Icon icon={IconLogout} />
                  Покинуть проект
                </DropdownMenuItem>
                {isOwner && (
                  <DropdownMenuItem variant="destructive" onClick={() => setDialog("delete")}>
                    <Icon icon={IconTrash} />
                    Удалить проект
                  </DropdownMenuItem>
                )}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {canEdit && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={
                      properties.open ? "Скрыть панель свойств" : "Показать панель свойств"
                    }
                    aria-pressed={properties.open}
                    onClick={() => properties.onOpenChange(!properties.open)}
                  />
                }
              >
                <Icon icon={IconLayoutSidebarRight} />
              </TooltipTrigger>
              <TooltipContent>
                {properties.open ? "Скрыть панель свойств" : "Показать панель свойств"}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <ResizablePanel
          id="sidebar"
          panelRef={sidebar}
          defaultSize={saved.hidden ? 0 : saved.width}
          minSize={SIDEBAR_WIDTH.min}
          maxSize={SIDEBAR_WIDTH.max}
          collapsible
          collapsedSize={0}
          onResize={(size) => {
            const hidden = size.inPixels === 0;
            setCollapsed(hidden);
            // Remembered for the next time a project opens.
            setSidebar(hidden ? { hidden } : { hidden, width: Math.round(size.inPixels) });
          }}
          className="bg-sidebar"
        >
          <PagesSidebar
            projectId={project.id}
            pages={pages.data}
            activePageId={activePage?.id}
            canEdit={canEdit}
          />
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel id="canvas" minSize={320}>
          {activePage ? (
            <PageCanvas
              key={activePage.id}
              projectId={project.id}
              pageId={activePage.id}
              canEdit={canEdit}
            />
          ) : (
            <div className="flex h-full items-center justify-center">
              <Spinner />
            </div>
          )}
        </ResizablePanel>
      </ResizablePanelGroup>

      <ShareDialog
        project={project}
        open={dialog === "share"}
        onOpenChange={(open) => setDialog(open ? "share" : null)}
        onLeft={() => actions.forget(project.id)}
      />
      <ProjectDialogs
        project={project}
        action={dialog === "share" || dialog === "diagram" ? null : dialog}
        pageId={pageId}
        onClose={() => setDialog(null)}
      />
      <DiagramImportDialog
        projectId={project.id}
        open={dialog === "diagram"}
        onOpenChange={(open) => setDialog(open ? "diagram" : null)}
      />
    </div>
  );
}
