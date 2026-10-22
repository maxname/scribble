import {
  IconArrowDown,
  IconArrowUp,
  IconChevronDown,
  IconChevronRight,
  IconComponents,
  IconDots,
  IconFile,
  IconPencil,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";
import { cn } from "cn";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import {
  useAssets,
  useComponents,
  useCreatePage,
  useDeleteComponent,
  useDeletePage,
  useRenameComponent,
  useRenamePage,
  useReorderPages,
} from "@/api/queries";
import type { Component, Page } from "@/api/types";
import { useActivePage } from "@/canvas/active-page";
import { IconLibrarySection, PROJECT_ICONS_ID } from "@/canvas/IconLibrary";
import { INSERT_DRAG_TYPE } from "@/canvas/palette";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Icon } from "@/components/icon";
import { LoadErrorInline } from "@/components/load-error";
import { NameDialog } from "@/components/name-dialog";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { toastError } from "@/lib/notify";
import { projectPath } from "@/tabs/model";
import { LayersList } from "./LayersSection";
import { useSection } from "./outline-store";

// The page list failed to load (nothing to show yet).
export interface PagesFailed {
  error: unknown;
  retrying: boolean;
  retry(): void;
}

interface PagesSidebarProps {
  projectId: string;
  pages: Page[] | undefined;
  pagesFailed: PagesFailed | null;
  activePageId: string | undefined;
  canEdit: boolean;
}

type PageAction = "rename" | "up" | "down" | "delete";

export function PagesSidebar({
  projectId,
  pages,
  pagesFailed,
  activePageId,
  canEdit,
}: PagesSidebarProps) {
  const navigate = useNavigate();
  const createPage = useCreatePage(projectId);
  const renamePage = useRenamePage(projectId);
  const reorder = useReorderPages(projectId);
  const deletePage = useDeletePage(projectId);
  const [renaming, setRenaming] = useState<Page | null>(null);
  const [deleting, setDeleting] = useState<Page | null>(null);
  const assets = useAssets(projectId);

  const addPage = () => {
    const name = `Страница ${(pages?.length ?? 0) + 1}`;
    createPage.mutate(name, {
      onSuccess: (page) => void navigate(projectPath(projectId, page.id)),
      onError: (error) => toastError(error, "Не удалось добавить страницу"),
    });
  };

  const act = (page: Page, action: PageAction) => {
    if (!pages) {
      return;
    }
    if (action === "rename") {
      setRenaming(page);
    } else if (action === "delete") {
      setDeleting(page);
    } else {
      const ids = pages.map((item) => item.id);
      const from = ids.indexOf(page.id);
      const to = action === "up" ? from - 1 : from + 1;
      [ids[from], ids[to]] = [ids[to] as string, ids[from] as string];
      reorder.mutate(ids, {
        onError: (error) => toastError(error, "Не удалось переместить страницу"),
      });
    }
  };

  const pagesSection = useSection("pages");
  const layersSection = useSection("layers");
  const iconsSection = useSection("icons");
  return (
    <ScrollArea className="h-full">
      {/* The design's rhythm: 4px between a section's header and its rows. */}
      <div className="flex flex-col gap-1 p-2">
        <Collapsible {...pagesSection} className="flex flex-col gap-1">
          <div className="flex items-center pr-1">
            <SectionTrigger>Страницы</SectionTrigger>
            {canEdit && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="rounded-md text-muted-foreground [&_svg]:size-3.5"
                      aria-label="Добавить страницу"
                      disabled={createPage.isPending}
                      onClick={addPage}
                    />
                  }
                >
                  <Icon icon={IconPlus} className="size-3.5" />
                </TooltipTrigger>
                <TooltipContent>Добавить страницу</TooltipContent>
              </Tooltip>
            )}
          </div>
          <CollapsibleContent>
            {pages === undefined && pagesFailed ? (
              <LoadErrorInline
                title="Страницы не загрузились"
                error={pagesFailed.error}
                retrying={pagesFailed.retrying}
                onRetry={pagesFailed.retry}
              />
            ) : pages === undefined ? (
              <div className="flex flex-col gap-px">
                <Skeleton className="h-7.5" />
                <Skeleton className="h-7.5" />
              </div>
            ) : (
              <nav aria-label="Страницы" className="flex flex-col gap-px">
                {pages.map((page, index) => (
                  <PageRow
                    key={page.id}
                    projectId={projectId}
                    page={page}
                    active={page.id === activePageId}
                    canEdit={canEdit}
                    first={index === 0}
                    last={index === pages.length - 1}
                    only={pages.length === 1}
                    onAction={(action) => act(page, action)}
                  />
                ))}
              </nav>
            )}
          </CollapsibleContent>
        </Collapsible>

        <SectionDivider />
        <Collapsible {...layersSection} className="flex flex-col gap-1">
          <SectionTrigger>Структура страницы</SectionTrigger>
          <CollapsibleContent>
            <LayersList projectId={projectId} />
          </CollapsibleContent>
        </Collapsible>
        <SectionDivider />
        <ComponentsSection projectId={projectId} canEdit={canEdit} />
        <SectionDivider />

        <Collapsible {...iconsSection} id={PROJECT_ICONS_ID} className="flex flex-col gap-1">
          <SectionTrigger count={assets.data?.length}>Иконки проекта</SectionTrigger>
          <CollapsibleContent>
            <IconLibrarySection projectId={projectId} canEdit={canEdit} />
          </CollapsibleContent>
        </Collapsible>
      </div>

      <NameDialog
        open={renaming !== null}
        onOpenChange={(open) => !open && setRenaming(null)}
        title="Переименовать страницу"
        label="Название страницы"
        submitLabel="Переименовать"
        initialName={renaming?.name}
        pending={renamePage.isPending}
        onSubmit={(name) =>
          renaming &&
          renamePage.mutate(
            { pageId: renaming.id, name },
            {
              onSuccess: () => setRenaming(null),
              onError: (error) => toastError(error, "Не удалось переименовать страницу"),
            },
          )
        }
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Удалить «${deleting?.name ?? ""}»?`}
        description="Страница и её холст будут удалены для всех участников проекта."
        confirmLabel="Удалить страницу"
        destructive
        onConfirm={() => {
          const page = deleting;
          if (!page) {
            return;
          }
          deletePage.mutate(page.id, {
            onSuccess: () => {
              toast.success(`Страница «${page.name}» удалена`);
              if (page.id === activePageId) {
                void navigate(projectPath(projectId), { replace: true });
              }
            },
            onError: (error) => toastError(error, "Не удалось удалить страницу"),
          });
        }}
      />
    </ScrollArea>
  );
}

interface PageRowProps {
  projectId: string;
  page: Page;
  active: boolean;
  canEdit: boolean;
  first: boolean;
  last: boolean;
  only: boolean;
  onAction(action: PageAction): void;
}

function PageRow({ projectId, page, active, canEdit, first, last, only, onAction }: PageRowProps) {
  const row = (
    <div
      className={cn(
        "group/page flex h-7.5 items-center gap-1 rounded-[7px] pr-1 pl-5 text-[13px]",
        active
          ? "bg-sidebar-accent font-medium text-foreground"
          : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
      )}
    >
      <Link
        to={projectPath(projectId, page.id)}
        aria-current={active ? "page" : undefined}
        className="flex min-w-0 flex-1 items-center gap-2 self-stretch outline-none focus-visible:underline"
      >
        <Icon
          icon={IconFile}
          stroke={1.75}
          className={cn("size-3.5 shrink-0", active && "text-primary")}
        />
        <span className="truncate">{page.name}</span>
      </Link>
      {canEdit && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Действия со страницей ${page.name}`}
                className="rounded-md text-muted-foreground opacity-0 group-hover/page:opacity-100 hover:bg-card focus-visible:opacity-100 aria-expanded:bg-card aria-expanded:opacity-100 aria-expanded:shadow-control [&_svg]:size-3.5"
              />
            }
          >
            <Icon icon={IconDots} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-55">
            <PageMenuItems
              kind="dropdown"
              first={first}
              last={last}
              only={only}
              onAction={onAction}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );

  if (!canEdit) {
    return row;
  }
  return (
    <ContextMenu>
      <ContextMenuTrigger>{row}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-55">
        <PageMenuItems kind="context" first={first} last={last} only={only} onAction={onAction} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

// The same actions in the "…" dropdown and in the right-click context menu.
function PageMenuItems({
  kind,
  first,
  last,
  only,
  onAction,
}: {
  kind: "dropdown" | "context";
  first: boolean;
  last: boolean;
  only: boolean;
  onAction(action: PageAction): void;
}) {
  const Group = kind === "dropdown" ? DropdownMenuGroup : ContextMenuGroup;
  const Item = kind === "dropdown" ? DropdownMenuItem : ContextMenuItem;
  const Separator = kind === "dropdown" ? DropdownMenuSeparator : ContextMenuSeparator;
  return (
    <>
      <Group>
        <Item onClick={() => onAction("rename")}>
          <Icon icon={IconPencil} />
          Переименовать
        </Item>
        <Item disabled={first} onClick={() => onAction("up")}>
          <Icon icon={IconArrowUp} />
          Переместить вверх
        </Item>
        <Item disabled={last} onClick={() => onAction("down")}>
          <Icon icon={IconArrowDown} />
          Переместить вниз
        </Item>
      </Group>
      <Separator />
      <Group>
        <Item
          variant="destructive"
          disabled={only}
          title={only ? "Последнюю страницу нельзя удалить" : undefined}
          onClick={() => onAction("delete")}
        >
          <Icon icon={IconTrash} />
          Удалить страницу
        </Item>
      </Group>
    </>
  );
}

// The project's components (src/canvas/components.ts): made from a block
// («Сохранить как компонент»); a row dragged onto the canvas puts in an
// instance; editors rename and delete them (instances keep what they show).
function ComponentsSection({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const components = useComponents(projectId);
  const rename = useRenameComponent(projectId);
  const remove = useDeleteComponent(projectId);
  const [renaming, setRenaming] = useState<Component | null>(null);
  const [deleting, setDeleting] = useState<Component | null>(null);
  // Folded at first (the design's «Компоненты 0»).
  const section = useSection("components", false);
  return (
    <Collapsible {...section} className="flex flex-col gap-1">
      <SectionTrigger count={components.data?.length}>Компоненты</SectionTrigger>
      <CollapsibleContent>
        {components.isPending ? (
          <Skeleton className="h-7.5" />
        ) : components.data?.length ? (
          <ul aria-label="Компоненты проекта" className="flex flex-col gap-px">
            {components.data.map((component) => (
              <li
                key={component.id}
                draggable={canEdit}
                title={canEdit ? "Перетащите на холст, чтобы вставить экземпляр" : undefined}
                onDragStart={(event) => {
                  event.dataTransfer.setData(INSERT_DRAG_TYPE, `component:${component.id}`);
                  event.dataTransfer.effectAllowed = "copy";
                }}
                className="group/component flex h-7.5 items-center gap-2 rounded-[7px] pr-1 pl-5 text-[13px] text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground"
              >
                <Icon icon={IconComponents} className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{component.name}</span>
                {canEdit && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Действия с компонентом ${component.name}`}
                          className="rounded-md text-muted-foreground opacity-0 group-hover/component:opacity-100 hover:bg-card focus-visible:opacity-100 aria-expanded:bg-card aria-expanded:opacity-100 aria-expanded:shadow-control [&_svg]:size-3.5"
                        />
                      }
                    >
                      <Icon icon={IconDots} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      <DropdownMenuItem onClick={() => setRenaming(component)}>
                        <Icon icon={IconPencil} />
                        Переименовать
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => setDeleting(component)}
                      >
                        <Icon icon={IconTrash} />
                        Удалить компонент
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-1 py-1 text-[13px] text-muted-foreground">
            Компонентов пока нет — выделите блок и сохраните его как компонент.
          </p>
        )}
      </CollapsibleContent>
      <NameDialog
        open={renaming !== null}
        onOpenChange={(open) => !open && setRenaming(null)}
        title="Переименовать компонент"
        label="Название компонента"
        submitLabel="Переименовать"
        initialName={renaming?.name}
        pending={rename.isPending}
        onSubmit={(name) =>
          renaming &&
          rename.mutate(
            { id: renaming.id, name },
            {
              onSuccess: () => setRenaming(null),
              onError: (error) => toastError(error, "Не удалось переименовать компонент"),
            },
          )
        }
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Удалить компонент «${deleting?.name ?? ""}»?`}
        description="Экземпляры на схемах проекта останутся блоками с тем, что показывают сейчас."
        confirmLabel="Удалить компонент"
        destructive
        onConfirm={() => {
          const component = deleting;
          if (!component) return;
          // The open page's instances keep what they show now.
          useActivePage.getState().editor?.keepInstanceCopies(component.id);
          remove.mutate(component.id, {
            onSuccess: () => toast.success(`Компонент «${component.name}» удалён`),
            onError: (error) => toastError(error, "Не удалось удалить компонент"),
          });
        }}
      />
    </Collapsible>
  );
}

// Section header that folds its list; the chevron shows the state, the
// optional count sits on the right.
function SectionTrigger({ children, count }: { children: string; count?: number }) {
  return (
    <CollapsibleTrigger className="group/section flex h-7 w-full min-w-0 grow items-center gap-1 rounded-md px-1 text-xs font-semibold text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/30">
      {/* Two glyphs, not a rotated one: a turned chevron blurs at 12px. */}
      <Icon
        icon={IconChevronRight}
        stroke={2.25}
        className="size-3 shrink-0 group-aria-expanded/section:hidden"
      />
      <Icon
        icon={IconChevronDown}
        stroke={2.25}
        className="hidden size-3 shrink-0 group-aria-expanded/section:block"
      />
      <span className="flex-1 text-left text-foreground">{children}</span>
      {count !== undefined && <span className="font-medium tabular-nums">{count}</span>}
    </CollapsibleTrigger>
  );
}

function SectionDivider() {
  return <div aria-hidden className="-mx-2 my-2 h-px bg-sidebar-border" />;
}
