import {
  IconChevronDown,
  IconClock,
  IconDots,
  IconDownload,
  IconLayoutGrid,
  IconList,
  IconLogout,
  IconPencil,
  IconPlus,
  IconSearch,
  IconTrash,
  IconUpload,
} from "@tabler/icons-react";
import { cn } from "cn";
import { type ReactNode, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { useCreateProject, useProjects } from "@/api/queries";
import type { Project } from "@/api/types";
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
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDocumentTitle } from "@/lib/document-title";
import { errorMessage, toastError } from "@/lib/notify";
import { type ProjectAction, ProjectDialogs } from "@/project/ProjectDialogs";
import { useTabs } from "@/tabs/store";
import {
  filterProjects,
  formatAbsolute,
  formatRelative,
  type ProjectFilter,
  type ProjectSort,
} from "./filter";
import { ImportDialog } from "./ImportDialog";
import { FrameOverlay, ProjectPreview } from "./ProjectPreview";
import { type ProjectView, useHomePrefs } from "./prefs";
import { cardThumbs, zoneAt } from "./thumbnails";

const SORT_ITEMS = [
  { label: "По дате", value: "updated" },
  { label: "По названию", value: "name" },
];

const FILTER_ITEMS: { value: ProjectFilter; label: string }[] = [
  { value: "all", label: "Все" },
  { value: "mine", label: "Мои" },
  { value: "shared", label: "Общие" },
];

const RECENTS_SHOWN = 4;

const projectPath = (project: Project) => `/projects/${project.id}`;

// Registers the tab with its title right away (the URL alone has no name).
function rememberTab(project: Project) {
  useTabs.getState().open({ projectId: project.id, title: project.name });
}

// A muted track with raised options (the panel's segmented control).
const segmentedClass = "h-8 gap-0.5 rounded-lg bg-muted p-0.5";
const segmentClass =
  "h-full rounded-md px-3 font-normal text-[13px] text-muted-foreground hover:bg-transparent hover:text-foreground aria-pressed:bg-card aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-control";

export function HomeTab() {
  useDocumentTitle("Проекты");
  const projects = useProjects();
  const createProject = useCreateProject();
  const navigate = useNavigate();
  const { view, filter, sort, set } = useHomePrefs();
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [acting, setActing] = useState<{ project: Project; action: ProjectAction } | null>(null);

  const list = projects.data ?? [];
  const visible = useMemo(
    () => filterProjects(list, { query, filter, sort }),
    [list, query, filter, sort],
  );
  const filtered = query.trim() !== "" || filter !== "all";
  const onAction = (project: Project, action: ProjectAction) => setActing({ project, action });

  const onCreate = (name: string) =>
    createProject.mutate(name, {
      onSuccess: (project) => {
        setCreating(false);
        toast.success(`Проект «${project.name}» создан`);
        rememberTab(project);
        void navigate(projectPath(project));
      },
      onError: (error) => toastError(error, "Не удалось создать проект"),
    });

  const newProject = (
    <Button onClick={() => setCreating(true)}>
      <Icon icon={IconPlus} data-icon="inline-start" />
      Новый проект
    </Button>
  );

  return (
    <ScrollArea className="h-full">
      <div className="mx-auto flex max-w-[1184px] flex-col gap-7 px-8 py-7">
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto flex items-baseline gap-2.5">
            <h1 className="font-semibold text-[22px] tracking-[-0.01em]">Проекты</h1>
            {list.length > 0 && (
              <span className="text-muted-foreground text-sm tabular-nums">{list.length}</span>
            )}
          </div>
          <InputGroup className="w-60 bg-card inset-shadow-field">
            <InputGroupAddon>
              <Icon icon={IconSearch} />
            </InputGroupAddon>
            <InputGroupInput
              aria-label="Поиск проектов"
              placeholder="Поиск проектов"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </InputGroup>
          <ToggleGroup
            spacing={0.5}
            aria-label="Фильтр проектов"
            className={segmentedClass}
            value={[filter]}
            onValueChange={(value: string[]) => {
              const next = value[0] as ProjectFilter | undefined;
              if (next) {
                set({ filter: next });
              }
            }}
          >
            {FILTER_ITEMS.map((item) => (
              <ToggleGroupItem key={item.value} value={item.value} className={segmentClass}>
                {item.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Select
            items={SORT_ITEMS}
            value={sort}
            onValueChange={(value) => set({ sort: value as ProjectSort })}
          >
            <SelectTrigger aria-label="Сортировка проектов" className="w-32 bg-card text-[13px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {SORT_ITEMS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <ToggleGroup
            spacing={0.5}
            aria-label="Вид"
            className={segmentedClass}
            value={[view]}
            onValueChange={(value: string[]) => {
              const next = value[0] as ProjectView | undefined;
              if (next) {
                set({ view: next });
              }
            }}
          >
            {(
              [
                ["grid", "Плитка", IconLayoutGrid],
                ["list", "Список", IconList],
              ] as const
            ).map(([value, label, icon]) => (
              <Tooltip key={value}>
                <TooltipTrigger
                  render={
                    <ToggleGroupItem
                      value={value}
                      aria-label={label}
                      className={cn(segmentClass, "w-7.5 px-0")}
                    />
                  }
                >
                  <Icon icon={icon} />
                </TooltipTrigger>
                <TooltipContent>{label}</TooltipContent>
              </Tooltip>
            ))}
          </ToggleGroup>
          <Button variant="outline" onClick={() => setImporting(true)}>
            <Icon icon={IconUpload} data-icon="inline-start" />
            Импорт
          </Button>
          {newProject}
        </div>

        {projects.isPending ? (
          <ProjectsSkeleton view={view} />
        ) : projects.isError ? (
          <div
            role="alert"
            className="flex items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3"
          >
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium text-destructive text-sm">
                Не удалось загрузить проекты
              </span>
              <span className="truncate text-muted-foreground text-[13px]">
                {errorMessage(projects.error)}
              </span>
            </div>
            <Button variant="outline" onClick={() => void projects.refetch()}>
              Повторить
            </Button>
          </div>
        ) : list.length === 0 ? (
          <EmptyProjects>{newProject}</EmptyProjects>
        ) : (
          <>
            {!filtered && <RecentProjects projects={list} />}
            <section className="flex flex-col gap-3">
              <h2 className="font-semibold text-[13px] text-muted-foreground">
                {filtered ? `Найдено: ${visible.length} из ${list.length}` : "Все проекты"}
              </h2>
              {visible.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-input border-dashed px-4 py-10 text-center">
                  <span className="font-semibold">Ничего не найдено</span>
                  <span className="text-muted-foreground text-[13px]">
                    Измените запрос или фильтр.
                  </span>
                  <Button
                    variant="outline"
                    className="mt-1"
                    onClick={() => {
                      setQuery("");
                      set({ filter: "all" });
                    }}
                  >
                    Сбросить фильтры
                  </Button>
                </div>
              ) : view === "grid" ? (
                <ProjectGrid projects={visible} onAction={onAction} />
              ) : (
                <ProjectList projects={visible} onAction={onAction} />
              )}
            </section>
          </>
        )}
      </div>

      <ImportDialog open={importing} onOpenChange={setImporting} />
      <NameDialog
        open={creating}
        onOpenChange={setCreating}
        title="Новый проект"
        description="Проект содержит страницы и общую библиотеку компонентов."
        label="Название"
        submitLabel="Создать проект"
        pending={createProject.isPending}
        onSubmit={onCreate}
      />
      {acting && (
        <ProjectDialogs
          key={acting.project.id}
          project={acting.project}
          action={acting.action}
          onClose={() => setActing(null)}
        />
      )}
    </ScrollArea>
  );
}

function RecentProjects({ projects }: { projects: Project[] }) {
  const recents = useTabs((state) => state.recents);
  const byId = new Map(projects.map((project) => [project.id, project]));
  const items = recents
    .flatMap((recent) => {
      const project = byId.get(recent.projectId);
      return project ? [{ project, openedAt: recent.openedAt }] : [];
    })
    .slice(0, RECENTS_SHOWN);
  if (items.length === 0) {
    return null;
  }
  const now = Date.now();
  return (
    <section className="flex flex-col gap-3">
      <h2 className="flex items-center gap-1.5 font-semibold text-[13px] text-muted-foreground">
        <Icon icon={IconClock} className="size-3.5" />
        Недавние
      </h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
        {items.map(({ project, openedAt }) => (
          <Link
            key={project.id}
            to={projectPath(project)}
            onClick={() => rememberTab(project)}
            className="group/recent flex items-center gap-3 rounded-xl border bg-card py-2 pr-3 pl-2 shadow-panel outline-none transition-[translate,box-shadow] hover:-translate-y-px hover:shadow-float focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <ProjectPreview thumbs={cardThumbs(project)} size="recent" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.75">
              <span className="truncate font-semibold text-sm">{project.name}</span>
              <span className="text-muted-foreground text-xs">
                Открыт {formatRelative(new Date(openedAt).toISOString(), now)}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

// The ⋯ menu of a project: owners rename and delete, others leave.
function ProjectMenu({
  project,
  onAction,
  className,
}: {
  project: Project;
  onAction(project: Project, action: ProjectAction): void;
  className?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Действия с проектом ${project.name}`}
            className={cn("relative z-10 text-muted-foreground", className)}
          />
        }
      >
        <Icon icon={IconDots} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-53">
        {project.role === "owner" ? (
          <>
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => onAction(project, "rename")}>
                <Icon icon={IconPencil} />
                Переименовать
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onAction(project, "export")}>
                <Icon icon={IconDownload} />
                Экспортировать…
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem variant="destructive" onClick={() => onAction(project, "delete")}>
                <Icon icon={IconTrash} />
                Удалить проект
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </>
        ) : (
          <>
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => onAction(project, "export")}>
                <Icon icon={IconDownload} />
                Экспортировать…
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem variant="destructive" onClick={() => onAction(project, "leave")}>
                <Icon icon={IconLogout} />
                Покинуть проект
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ProjectGrid({
  projects,
  onAction,
}: {
  projects: Project[];
  onAction(project: Project, action: ProjectAction): void;
}) {
  const now = Date.now();
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4">
      {projects.map((project) => (
        <ProjectCard key={project.id} project={project} now={now} onAction={onAction} />
      ))}
    </div>
  );
}

// A project card. Moving the pointer over the preview pages through the
// project's frames (equal zones, no arrows or autoplay); a click opens the
// project on the frame shown.
function ProjectCard({
  project,
  now,
  onAction,
}: {
  project: Project;
  now: number;
  onAction(project: Project, action: ProjectAction): void;
}) {
  const thumbs = useMemo(() => cardThumbs(project), [project]);
  const [shown, setShown] = useState<number | null>(null);
  const frames = thumbs.kind === "frames" ? thumbs.frames : [];
  const index = shown ?? (thumbs.kind === "frames" ? thumbs.cover : 0);
  const frame = frames[index];
  const scrubbing = shown !== null && frames.length > 1;
  const target = frame
    ? `/projects/${project.id}/pages/${frame.pageId}?frame=${encodeURIComponent(frame.frameId)}`
    : projectPath(project);

  return (
    <article
      className="group/card relative flex flex-col overflow-hidden rounded-xl border bg-card shadow-panel transition-[translate,box-shadow] has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50 hover:-translate-y-0.5 hover:shadow-float"
      onPointerMove={(event) => {
        const preview = event.currentTarget.firstElementChild?.getBoundingClientRect();
        if (!preview || frames.length <= 1) {
          return;
        }
        const over = event.clientY >= preview.top && event.clientY <= preview.bottom;
        setShown(over ? zoneAt(event.clientX - preview.left, preview.width, frames.length) : null);
      }}
      onPointerLeave={() => setShown(null)}
    >
      <ProjectPreview thumbs={thumbs} size="card" index={index}>
        {thumbs.kind === "frames" && (
          <FrameOverlay
            frames={frames}
            index={index}
            pageCount={thumbs.pageCount}
            scrubbing={scrubbing}
          />
        )}
      </ProjectPreview>
      {!scrubbing && (
        <span className="pointer-events-none absolute top-2.5 right-2.5 flex h-6 items-center rounded-md bg-card px-2 font-medium text-xs opacity-0 shadow-control transition-opacity group-hover/card:opacity-100">
          Открыть
        </span>
      )}
      <div className="flex flex-col gap-1.5 px-3 pt-2.5 pb-3">
        <div className="flex items-center gap-2">
          <Link
            to={target}
            onClick={() => rememberTab(project)}
            className="min-w-0 flex-1 truncate font-semibold text-sm outline-none after:absolute after:inset-0"
          >
            {project.name}
          </Link>
          <ProjectMenu project={project} onAction={onAction} className="-my-1 -mr-1 size-6" />
        </div>
        <div className="flex items-center gap-2">
          <RoleBadge role={project.role} />
          <span className="truncate text-muted-foreground text-xs">
            {/* An untouched new project reads «Создан». */}
            {thumbs.kind === "empty" && project.createdAt === project.updatedAt
              ? "Создан"
              : "Изменён"}{" "}
            {formatRelative(project.updatedAt, now)}
          </span>
        </div>
      </div>
    </article>
  );
}

const LIST_COLUMNS = "grid grid-cols-[minmax(0,1fr)_160px_200px_48px] items-center pr-3 pl-4";

function ProjectList({
  projects,
  onAction,
}: {
  projects: Project[];
  onAction(project: Project, action: ProjectAction): void;
}) {
  const { sort } = useHomePrefs();
  const now = Date.now();
  return (
    <table className="block overflow-hidden rounded-xl border bg-card shadow-panel">
      <thead className="block">
        <tr
          className={cn(
            LIST_COLUMNS,
            "h-9 border-b bg-muted font-medium text-muted-foreground text-xs",
          )}
        >
          <SortableHead active={sort === "name"} order="ascending">
            Название
          </SortableHead>
          <th scope="col" className="text-left font-medium">
            Роль
          </th>
          <SortableHead active={sort === "updated"} order="descending">
            Изменён
          </SortableHead>
          <th scope="col">
            <span className="sr-only">Действия</span>
          </th>
        </tr>
      </thead>
      <tbody className="block">
        {projects.map((project) => (
          <tr
            key={project.id}
            className={cn(
              LIST_COLUMNS,
              "relative h-13 border-b transition-colors last:border-b-0 hover:bg-muted/50 has-[a:focus-visible]:bg-muted/50",
            )}
          >
            <td className="flex min-w-0 items-center gap-3">
              <ProjectPreview thumbs={cardThumbs(project)} size="row" />
              <Link
                to={projectPath(project)}
                onClick={() => rememberTab(project)}
                className="truncate font-medium text-sm outline-none after:absolute after:inset-0 focus-visible:underline"
              >
                {project.name}
              </Link>
            </td>
            <td>
              <RoleBadge role={project.role} />
            </td>
            <td className="text-muted-foreground text-[13px]">
              {formatAbsolute(project.updatedAt, now)}
            </td>
            <td className="flex justify-end">
              <ProjectMenu project={project} onAction={onAction} className="size-8" />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SortableHead({
  active,
  order,
  children,
}: {
  active: boolean;
  order: "ascending" | "descending";
  children: ReactNode;
}) {
  return (
    <th
      scope="col"
      aria-sort={active ? order : undefined}
      className={cn("flex items-center gap-1 text-left font-medium", active && "text-foreground")}
    >
      {children}
      {active && <Icon icon={IconChevronDown} className="size-3" />}
    </th>
  );
}

function EmptyProjects({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-105 flex-col items-center justify-center gap-3 rounded-2xl border border-input border-dashed bg-[radial-gradient(color-mix(in_oklab,var(--foreground)_10%,transparent)_1px,transparent_1.2px)] bg-size-[20px_20px] px-4 text-center">
      <div aria-hidden className="relative mb-1 h-13 w-18">
        <div className="absolute inset-0 rounded-[4px] border bg-card shadow-panel" />
        <div className="absolute top-2.5 left-2.5 h-3 w-5.5 rounded-[2px] border border-[#7fa0da] bg-[#e6eefb]" />
        <div className="absolute top-7 left-10 h-3 w-5.5 rounded-[2px] border border-[#6fb08c] bg-[#e3f2ea]" />
        <svg className="absolute inset-0" viewBox="0 0 72 52" fill="none" aria-hidden="true">
          <path
            d="M32 16 H37 V34 H40"
            stroke="#57504b"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <span className="font-semibold text-base">Проектов пока нет</span>
      <span className="max-w-85 text-pretty text-muted-foreground text-[13px]">
        Создайте проект, чтобы рисовать схемы. Коллег можно пригласить из проекта кнопкой
        «Поделиться».
      </span>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

function ProjectsSkeleton({ view }: { view: ProjectView }) {
  const keys = ["a", "b", "c", "d", "e", "f", "g", "h"];
  return view === "grid" ? (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4">
      {keys.map((key) => (
        <div key={key} className="overflow-hidden rounded-xl border bg-card">
          <Skeleton className="h-32 rounded-none" />
          <div className="flex flex-col gap-2 p-3">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-4 w-2/5" />
          </div>
        </div>
      ))}
    </div>
  ) : (
    <div className="flex flex-col gap-px overflow-hidden rounded-xl border bg-card">
      {keys.map((key) => (
        <Skeleton key={key} className="h-13 rounded-none" />
      ))}
    </div>
  );
}
