import {
  IconDots,
  IconDownload,
  IconInfoCircle,
  IconLayoutSidebar,
  IconLayoutSidebarRight,
  IconLock,
  IconLogout,
  IconPencil,
  IconSitemap,
  IconTrash,
  IconUsers,
  IconX,
} from "@tabler/icons-react";
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePanelRef } from "react-resizable-panels";
import { useNavigate, useParams } from "react-router";
import { activityOf, useAgent } from "@/agent/agent-store";
import { ApiError } from "@/api/client";
import { usePages, useProject } from "@/api/queries";
import type { Project } from "@/api/types";
import { PageCanvas } from "@/canvas/PageCanvas";
import { useProjectPresence } from "@/collab/usePresence";
import { StateIcon, StateScreen } from "@/components/brand";
import { Icon } from "@/components/icon";
import { LoadError } from "@/components/load-error";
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
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DiagramImportDialog } from "@/diagram/DiagramImportDialog";
import { useDocumentTitle } from "@/lib/document-title";
import { loadState } from "@/lib/load-state";
import { errorMessage } from "@/lib/notify";
import { useTabActions } from "@/shell/tabs-routing";
import { projectPath } from "@/tabs/model";
import { useTabs } from "@/tabs/store";
import { SIDEBAR_WIDTH, useOutline, useSection } from "./outline-store";
import { type PagesFailed, PagesSidebar } from "./PagesSidebar";
import { PresenceStack } from "./PresenceStack";
import { ProjectDialogs } from "./ProjectDialogs";
import { ShareDialog } from "./ShareDialog";
import { MIN_WINDOW, togglePanel, workspaceLayout } from "./workspace-layout";

export function ProjectTab() {
  const { projectId = "", pageId } = useParams();
  const project = useProject(projectId);

  if (project.isPending) {
    return <ProjectLoading projectId={projectId} />;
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

// While the project loads, the tab keeps the name its tab strip knows.
function ProjectLoading({ projectId }: { projectId: string }) {
  const known = useTabs((state) => state.tabs.find((tab) => tab.projectId === projectId)?.title);
  useDocumentTitle(known);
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
  useDocumentTitle(gone ? "Проект недоступен" : "Не удалось загрузить проект");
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

// An element's width, kept up to date (`initial` before it is laid out).
function useWidth(ref: RefObject<HTMLElement | null>, initial: number): number {
  const [width, setWidth] = useState(initial);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(element.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

function ProjectWorkspace({ project, pageId }: { project: Project; pageId: string | undefined }) {
  const navigate = useNavigate();
  const actions = useTabActions();
  const pages = usePages(project.id);
  const sidebar = usePanelRef();
  const root = useRef<HTMLDivElement>(null);
  const width = useWidth(root, window.innerWidth);
  const saved = useOutline((state) => state.sidebar);
  const setSidebar = useOutline((state) => state.setSidebar);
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

  // Which panels the window has room for (workspace-layout.ts has the rule):
  // the remembered choices, and panels opened by hand where they do not fit
  // (until the window gets to where they fit, or no longer do).
  const [forced, setForced] = useState({ sidebar: false, properties: false });
  const choices = {
    sidebar: { wanted: !saved.hidden, forced: forced.sidebar },
    properties: { wanted: properties.open, forced: forced.properties },
  };
  const layout = workspaceLayout({
    width,
    sidebar: { ...choices.sidebar, width: saved.width },
    properties: { ...choices.properties, available: canEdit },
  });
  const [fitted, setFitted] = useState({
    sidebar: layout.sidebar.fits,
    properties: layout.properties.fits,
  });
  if (fitted.sidebar !== layout.sidebar.fits || fitted.properties !== layout.properties.fits) {
    setFitted({ sidebar: layout.sidebar.fits, properties: layout.properties.fits });
    setForced((current) => ({
      sidebar: current.sidebar && fitted.sidebar === layout.sidebar.fits,
      properties: current.properties && fitted.properties === layout.properties.fits,
    }));
  }
  const toggle = (panel: "sidebar" | "properties") => {
    const next = togglePanel(choices[panel], layout[panel].shown, layout[panel].fits);
    if (panel === "sidebar") setSidebar({ hidden: !next.wanted });
    else properties.onOpenChange(next.wanted);
    setForced((current) => ({ ...current, [panel]: next.forced }));
  };
  // The sidebar panel follows the layout (dragged by the user, it reports
  // back in `onLayoutChanged`).
  const sidebarShown = layout.sidebar.shown;
  const sidebarWidth = useRef(layout.sidebar.width);
  sidebarWidth.current = layout.sidebar.width;
  useEffect(() => {
    const panel = sidebar.current;
    if (!panel) return;
    if (sidebarShown && panel.isCollapsed()) {
      // Back to the width it had (not the minimum, when it opened hidden).
      panel.resize(`${sidebarWidth.current}px`);
    } else if (!sidebarShown && !panel.isCollapsed()) {
      panel.collapse();
    }
  }, [sidebarShown, sidebar]);
  // The notice for windows under MIN_WINDOW, until closed.
  const [noticeClosed, setNoticeClosed] = useState(false);
  const activePage = pages.data?.find((page) => page.id === pageId);
  // «Page 1 · Project — scribble», as the bar above the canvas reads.
  useDocumentTitle(activePage?.name, project.name);
  // The page list failed with nothing to show: an error with «Повторить» in
  // the canvas area and the sidebar instead of an endless wait.
  const pagesFailed: PagesFailed | null =
    loadState(pages) === "error"
      ? { error: pages.error, retrying: pages.isFetching, retry: () => void pages.refetch() }
      : null;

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

  return (
    <div ref={root} className="flex h-full flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2.5 border-b bg-card pr-2.5 pl-2">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                aria-label={sidebarShown ? "Скрыть боковую панель" : "Показать боковую панель"}
                aria-pressed={sidebarShown}
                onClick={() => toggle("sidebar")}
              />
            }
          >
            <Icon icon={IconLayoutSidebar} />
          </TooltipTrigger>
          <TooltipContent>
            {sidebarShown ? "Скрыть боковую панель" : "Показать боковую панель"}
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
          <Button variant="outline" onClick={() => setDialog("share")}>
            <Icon icon={IconUsers} data-icon="inline-start" />
            <span className="max-md:sr-only">Поделиться</span>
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
                      layout.properties.shown ? "Скрыть панель свойств" : "Показать панель свойств"
                    }
                    aria-pressed={layout.properties.shown}
                    onClick={() => toggle("properties")}
                  />
                }
              >
                <Icon icon={IconLayoutSidebarRight} />
              </TooltipTrigger>
              <TooltipContent>
                {layout.properties.shown ? "Скрыть панель свойств" : "Показать панель свойств"}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      {layout.narrow && !noticeClosed && (
        <div
          role="status"
          className="flex min-h-8 shrink-0 items-center gap-2 border-b bg-muted px-3 py-1 text-muted-foreground text-xs"
        >
          <Icon icon={IconInfoCircle} className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">
            Редактор рассчитан на ширину от {MIN_WINDOW} px — схему можно смотреть, двигать и
            масштабировать.
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Закрыть подсказку"
            onClick={() => setNoticeClosed(true)}
          >
            <Icon icon={IconX} />
          </Button>
        </div>
      )}

      <ResizablePanelGroup
        orientation="horizontal"
        className="min-h-0 flex-1"
        onLayoutChanged={(_layout, meta) => {
          const panel = sidebar.current;
          if (!meta.isUserInteraction || !panel) return;
          // Dragged by the user: their choice, remembered.
          const hidden = panel.isCollapsed();
          if (hidden === sidebarShown) toggle("sidebar");
          if (!hidden) setSidebar({ width: Math.round(panel.getSize().inPixels) });
        }}
      >
        <ResizablePanel
          id="sidebar"
          panelRef={sidebar}
          defaultSize={layout.sidebar.shown ? layout.sidebar.width : 0}
          minSize={SIDEBAR_WIDTH.min}
          maxSize={SIDEBAR_WIDTH.max}
          collapsible
          collapsedSize={0}
          groupResizeBehavior="preserve-pixel-size"
          className="bg-sidebar"
        >
          <PagesSidebar
            projectId={project.id}
            pages={pages.data}
            pagesFailed={pagesFailed}
            activePageId={activePage?.id}
            canEdit={canEdit}
          />
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel id="canvas" minSize={layout.canvasMin}>
          {activePage ? (
            <PageCanvas
              key={activePage.id}
              projectId={project.id}
              pageId={activePage.id}
              canEdit={canEdit}
              properties={layout.properties.shown ? layout.properties.mode : null}
            />
          ) : pagesFailed ? (
            <LoadError
              title="Не удалось загрузить страницы"
              error={pagesFailed.error}
              retrying={pagesFailed.retrying}
              onRetry={pagesFailed.retry}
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
