import {
  IconChevronDown,
  IconChevronRight,
  IconChevronUp,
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
  useComponents,
  useCreatePage,
  useDeletePage,
  useRenamePage,
  useReorderPages,
} from "@/api/queries";
import type { Page } from "@/api/types";
import { IconLibrarySection } from "@/canvas/IconLibrary";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Icon } from "@/components/icon";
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

interface PagesSidebarProps {
  projectId: string;
  pages: Page[] | undefined;
  activePageId: string | undefined;
  canEdit: boolean;
}

type PageAction = "rename" | "up" | "down" | "delete";

export function PagesSidebar({ projectId, pages, activePageId, canEdit }: PagesSidebarProps) {
  const navigate = useNavigate();
  const createPage = useCreatePage(projectId);
  const renamePage = useRenamePage(projectId);
  const reorder = useReorderPages(projectId);
  const deletePage = useDeletePage(projectId);
  const [renaming, setRenaming] = useState<Page | null>(null);
  const [deleting, setDeleting] = useState<Page | null>(null);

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

  return (
    <ScrollArea className="h-full">
      <div className="flex flex-col gap-1 p-2">
        <Collapsible defaultOpen>
          <div className="flex items-center justify-between">
            <SectionTrigger>Страницы</SectionTrigger>
            {canEdit && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Добавить страницу"
                      disabled={createPage.isPending}
                      onClick={addPage}
                    />
                  }
                >
                  <Icon icon={IconPlus} />
                </TooltipTrigger>
                <TooltipContent>Добавить страницу</TooltipContent>
              </Tooltip>
            )}
          </div>
          <CollapsibleContent>
            {pages === undefined ? (
              <div className="flex flex-col gap-1 py-1">
                <Skeleton className="h-8" />
                <Skeleton className="h-8" />
              </div>
            ) : (
              <nav aria-label="Страницы" className="flex flex-col gap-px py-1">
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

        <ComponentsSection projectId={projectId} />

        <Collapsible defaultOpen>
          <SectionTrigger>Иконки проекта</SectionTrigger>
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
        "group/page flex h-8 items-center gap-1 rounded-md pr-1 pl-2 text-sm",
        active ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60",
      )}
    >
      <Link
        to={projectPath(projectId, page.id)}
        aria-current={active ? "page" : undefined}
        className="flex min-w-0 flex-1 items-center gap-1.5 outline-none focus-visible:underline"
      >
        <Icon icon={IconFile} className="size-4 shrink-0" />
        <span className="truncate">{page.name}</span>
      </Link>
      {canEdit && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Действия со страницей ${page.name}`}
                className="opacity-0 group-hover/page:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
              />
            }
          >
            <Icon icon={IconDots} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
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
      <ContextMenuContent>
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
          <Icon icon={IconChevronUp} />
          Переместить вверх
        </Item>
        <Item disabled={last} onClick={() => onAction("down")}>
          <Icon icon={IconChevronDown} />
          Переместить вниз
        </Item>
      </Group>
      <Separator />
      <Group>
        <Item variant="destructive" disabled={only} onClick={() => onAction("delete")}>
          <Icon icon={IconTrash} />
          {only ? "Последнюю страницу нельзя удалить" : "Удалить"}
        </Item>
      </Group>
    </>
  );
}

// Read-only for now: components are created from canvas elements later.
function ComponentsSection({ projectId }: { projectId: string }) {
  const components = useComponents(projectId);
  return (
    <Collapsible defaultOpen>
      <SectionTrigger>Компоненты</SectionTrigger>
      <CollapsibleContent>
        {components.isPending ? (
          <Skeleton className="my-1 h-8" />
        ) : components.data?.length ? (
          <ul className="flex flex-col gap-px py-1">
            {components.data.map((component) => (
              <li
                key={component.id}
                className="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground"
              >
                <Icon icon={IconComponents} className="size-4 shrink-0" />
                <span className="truncate">{component.name}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-2 py-1 text-sm text-muted-foreground">
            Компонентов пока нет. Элементы холста можно превратить в компоненты для повторного
            использования.
          </p>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

// Section header that folds its list; the chevron shows the state.
function SectionTrigger({ children }: { children: string }) {
  return (
    <CollapsibleTrigger className="group/section flex h-7 items-center gap-1 rounded-md px-1 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30">
      <Icon
        icon={IconChevronRight}
        className="size-3.5 transition-transform group-aria-expanded/section:rotate-90"
      />
      {children}
    </CollapsibleTrigger>
  );
}
