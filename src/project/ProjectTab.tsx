import {
  Cancel01Icon,
  Delete02Icon,
  Logout01Icon,
  MoreHorizontalIcon,
  PencilEdit02Icon,
  SidebarLeftIcon,
  SquareLock02Icon,
  UserGroupIcon,
} from "@hugeicons/core-free-icons";
import { useEffect, useState } from "react";
import { useAuth } from "react-oidc-context";
import { usePanelRef } from "react-resizable-panels";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import {
  useDeleteProject,
  usePages,
  useProject,
  useRemoveMember,
  useRenameProject,
} from "@/api/queries";
import type { Project } from "@/api/types";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Icon } from "@/components/icon";
import { NameDialog } from "@/components/name-dialog";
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
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { toastError } from "@/lib/notify";
import { useTabActions } from "@/shell/tabs-routing";
import { projectPath } from "@/tabs/model";
import { useTabs } from "@/tabs/store";
import { CanvasPlaceholder } from "./CanvasPlaceholder";
import { PagesSidebar } from "./PagesSidebar";
import { ShareDialog } from "./ShareDialog";

export function ProjectTab() {
  const { projectId = "", pageId } = useParams();
  const project = useProject(projectId);

  if (project.isPending) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex h-9 items-center gap-2 border-b px-2">
          <Skeleton className="h-4 w-40" />
        </div>
        <div className="flex min-h-0 flex-1">
          <div className="flex w-60 flex-col gap-1 border-r p-2">
            <Skeleton className="h-6" />
            <Skeleton className="h-6" />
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
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon icon={SquareLock02Icon} />
        </EmptyMedia>
        <EmptyTitle role="alert">
          {gone ? "Project not available" : "Could not load the project"}
        </EmptyTitle>
        <EmptyDescription>
          {gone ? "It was deleted, or you no longer have access to it." : error.message}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        {gone ? (
          <Button size="sm" variant="outline" onClick={() => actions.forget(projectId)}>
            Close tab
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={retry}>
            Retry
          </Button>
        )}
      </EmptyContent>
    </Empty>
  );
}

function ProjectWorkspace({ project, pageId }: { project: Project; pageId: string | undefined }) {
  const navigate = useNavigate();
  const actions = useTabActions();
  const pages = usePages(project.id);
  const sidebar = usePanelRef();
  const [collapsed, setCollapsed] = useState(false);
  const [dialog, setDialog] = useState<"share" | "rename" | "delete" | "leave" | null>(null);
  const renameProject = useRenameProject(project.id);
  const deleteProject = useDeleteProject();
  const removeMember = useRemoveMember(project.id);
  const myId = useAuth().user?.profile.sub;

  const tab = useTabs((state) => state.tabs.find((item) => item.projectId === project.id));
  const isOwner = project.role === "owner";
  const canEdit = project.role !== "viewer";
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
      sidebar.current.expand();
    } else {
      sidebar.current?.collapse();
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1.5 border-b px-2">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={collapsed ? "Show sidebar" : "Hide sidebar"}
                aria-pressed={!collapsed}
                onClick={toggleSidebar}
              />
            }
          >
            <Icon icon={SidebarLeftIcon} />
          </TooltipTrigger>
          <TooltipContent>{collapsed ? "Show sidebar" : "Hide sidebar"}</TooltipContent>
        </Tooltip>
        <Separator orientation="vertical" className="h-4" />
        <h1 className="truncate text-xs font-semibold">{project.name}</h1>
        {activePage && (
          <span className="truncate text-xs text-muted-foreground">/ {activePage.name}</span>
        )}
        <RoleBadge role={project.role} />
        <div className="ml-auto flex items-center gap-1">
          <Button size="sm" variant="outline" onClick={() => setDialog("share")}>
            <Icon icon={UserGroupIcon} data-icon="inline-start" />
            Share
          </Button>
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger
                render={
                  <DropdownMenuTrigger
                    render={<Button variant="ghost" size="icon-sm" aria-label="Project actions" />}
                  />
                }
              >
                <Icon icon={MoreHorizontalIcon} />
              </TooltipTrigger>
              <TooltipContent>Project actions</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="min-w-44">
              <DropdownMenuGroup>
                {isOwner && (
                  <DropdownMenuItem onClick={() => setDialog("rename")}>
                    <Icon icon={PencilEdit02Icon} />
                    Rename project
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => actions.close(project.id)}>
                  <Icon icon={Cancel01Icon} />
                  Close tab
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => setDialog("leave")}>
                  <Icon icon={Logout01Icon} />
                  Leave project
                </DropdownMenuItem>
                {isOwner && (
                  <DropdownMenuItem variant="destructive" onClick={() => setDialog("delete")}>
                    <Icon icon={Delete02Icon} />
                    Delete project
                  </DropdownMenuItem>
                )}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <ResizablePanel
          id="sidebar"
          panelRef={sidebar}
          defaultSize={240}
          minSize={180}
          maxSize={420}
          collapsible
          collapsedSize={0}
          onResize={(size) => setCollapsed(size.inPixels === 0)}
          className="bg-muted/20"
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
            <CanvasPlaceholder
              key={activePage.id}
              pageId={activePage.id}
              pageName={activePage.name}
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
      <NameDialog
        open={dialog === "rename"}
        onOpenChange={(open) => setDialog(open ? "rename" : null)}
        title="Rename project"
        label="Project name"
        submitLabel="Rename"
        initialName={project.name}
        pending={renameProject.isPending}
        onSubmit={(name) =>
          renameProject.mutate(name, {
            onSuccess: () => setDialog(null),
            onError: (error) => toastError(error, "Could not rename the project"),
          })
        }
      />
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={(open) => setDialog(open ? "delete" : null)}
        title={`Delete “${project.name}”?`}
        description="All pages and components are deleted for every member. This cannot be undone."
        confirmLabel="Delete project"
        destructive
        onConfirm={() =>
          deleteProject.mutate(project.id, {
            onSuccess: () => {
              toast.success(`Deleted “${project.name}”`);
              actions.forget(project.id);
            },
            onError: (error) => toastError(error, "Could not delete the project"),
          })
        }
      />
      <ConfirmDialog
        open={dialog === "leave"}
        onOpenChange={(open) => setDialog(open ? "leave" : null)}
        title={`Leave “${project.name}”?`}
        description="You lose access to this project until an owner invites you again."
        confirmLabel="Leave project"
        destructive
        onConfirm={() =>
          myId &&
          removeMember.mutate(myId, {
            onSuccess: () => {
              toast.success(`You left “${project.name}”`);
              actions.forget(project.id);
            },
            onError: (error) => toastError(error, "Could not leave the project"),
          })
        }
      />
    </div>
  );
}
