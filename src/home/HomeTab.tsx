import {
  IconClock,
  IconFolder,
  IconLayoutGrid,
  IconList,
  IconPlus,
  IconSearch,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { useCreateProject, useProjects } from "@/api/queries";
import type { Project } from "@/api/types";
import { Icon } from "@/components/icon";
import { NameDialog } from "@/components/name-dialog";
import { RoleBadge } from "@/components/role-badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { errorMessage, toastError } from "@/lib/notify";
import { useTabs } from "@/tabs/store";
import { filterProjects, formatRelative, type ProjectFilter, type ProjectSort } from "./filter";
import { type ProjectView, useHomePrefs } from "./prefs";

const SORT_ITEMS = [
  { label: "По дате", value: "updated" },
  { label: "По названию", value: "name" },
];

const projectPath = (project: Project) => `/projects/${project.id}`;

// Registers the tab with its title right away (the URL alone has no name).
function rememberTab(project: Project) {
  useTabs.getState().open({ projectId: project.id, title: project.name });
}

export function HomeTab() {
  const projects = useProjects();
  const createProject = useCreateProject();
  const navigate = useNavigate();
  const { view, filter, sort, set } = useHomePrefs();
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);

  const list = projects.data ?? [];
  const visible = useMemo(
    () => filterProjects(list, { query, filter, sort }),
    [list, query, filter, sort],
  );
  const filtered = query.trim() !== "" || filter !== "all";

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

  return (
    <ScrollArea className="h-full">
      <div className="mx-auto flex max-w-6xl flex-col gap-5 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto font-heading text-base font-semibold">Проекты</h1>
          <InputGroup className="w-56">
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
            variant="outline"
            spacing={0}
            aria-label="Фильтр проектов"
            value={[filter]}
            onValueChange={(value: string[]) => {
              const next = value[0] as ProjectFilter | undefined;
              if (next) {
                set({ filter: next });
              }
            }}
          >
            <ToggleGroupItem value="all">Все</ToggleGroupItem>
            <ToggleGroupItem value="mine">Мои</ToggleGroupItem>
            <ToggleGroupItem value="shared">Общие</ToggleGroupItem>
          </ToggleGroup>
          <Select
            items={SORT_ITEMS}
            value={sort}
            onValueChange={(value) => set({ sort: value as ProjectSort })}
          >
            <SelectTrigger aria-label="Сортировка проектов" className="w-32">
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
            variant="outline"
            spacing={0}
            aria-label="Вид"
            value={[view]}
            onValueChange={(value: string[]) => {
              const next = value[0] as ProjectView | undefined;
              if (next) {
                set({ view: next });
              }
            }}
          >
            <Tooltip>
              <TooltipTrigger render={<ToggleGroupItem value="grid" aria-label="Плитка" />}>
                <Icon icon={IconLayoutGrid} />
              </TooltipTrigger>
              <TooltipContent>Плитка</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger render={<ToggleGroupItem value="list" aria-label="Список" />}>
                <Icon icon={IconList} />
              </TooltipTrigger>
              <TooltipContent>Список</TooltipContent>
            </Tooltip>
          </ToggleGroup>
          <Button onClick={() => setCreating(true)}>
            <Icon icon={IconPlus} data-icon="inline-start" />
            Новый проект
          </Button>
        </div>

        {projects.isPending ? (
          <ProjectsSkeleton />
        ) : projects.isError ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>Не удалось загрузить проекты</EmptyTitle>
              <EmptyDescription>{errorMessage(projects.error)}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={() => void projects.refetch()}>
                Повторить
              </Button>
            </EmptyContent>
          </Empty>
        ) : list.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Icon icon={IconFolder} />
              </EmptyMedia>
              <EmptyTitle>Проектов пока нет</EmptyTitle>
              <EmptyDescription>
                Создайте проект, добавьте в него страницы и пригласите коллег к совместной работе.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={() => setCreating(true)}>
                <Icon icon={IconPlus} data-icon="inline-start" />
                Новый проект
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            {!filtered && <RecentProjects projects={list} />}
            <section className="flex flex-col gap-2">
              <h2 className="text-xs font-medium text-muted-foreground">
                {filtered ? `Найдено: ${visible.length} из ${list.length}` : "Все проекты"}
              </h2>
              {visible.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyTitle>Ничего не найдено</EmptyTitle>
                    <EmptyDescription>Измените запрос или фильтр.</EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setQuery("");
                        set({ filter: "all" });
                      }}
                    >
                      Сбросить фильтры
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : view === "grid" ? (
                <ProjectGrid projects={visible} />
              ) : (
                <ProjectTable projects={visible} />
              )}
            </section>
          </>
        )}
      </div>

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
    </ScrollArea>
  );
}

function RecentProjects({ projects }: { projects: Project[] }) {
  const recents = useTabs((state) => state.recents);
  const byId = new Map(projects.map((project) => [project.id, project]));
  const items = recents
    .map((recent) => byId.get(recent.projectId))
    .filter((project): project is Project => project !== undefined)
    .slice(0, 6);
  if (items.length === 0) {
    return null;
  }
  return (
    <section className="flex flex-col gap-2">
      <h2 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon icon={IconClock} className="size-4" />
        Недавние
      </h2>
      <div className="flex flex-wrap gap-2">
        {items.map((project) => (
          <Button
            key={project.id}
            variant="outline"
            className="max-w-64"
            nativeButton={false}
            render={<Link to={projectPath(project)} onClick={() => rememberTab(project)} />}
          >
            <Icon icon={IconFolder} data-icon="inline-start" />
            <span className="truncate">{project.name}</span>
          </Button>
        ))}
      </div>
    </section>
  );
}

function ProjectGrid({ projects }: { projects: Project[] }) {
  const now = Date.now();
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-2">
      {projects.map((project) => (
        <Card
          key={project.id}
          size="sm"
          className="relative transition-shadow hover:ring-foreground/25 has-focus-visible:ring-ring"
        >
          <CardHeader>
            <CardTitle className="truncate">
              <Link
                to={projectPath(project)}
                onClick={() => rememberTab(project)}
                className="outline-none after:absolute after:inset-0"
              >
                {project.name}
              </Link>
            </CardTitle>
            <CardDescription>Изменён {formatRelative(project.updatedAt, now)}</CardDescription>
            <CardAction>
              <RoleBadge role={project.role} />
            </CardAction>
          </CardHeader>
        </Card>
      ))}
    </div>
  );
}

function ProjectTable({ projects }: { projects: Project[] }) {
  const now = Date.now();
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Название</TableHead>
            <TableHead className="w-24">Роль</TableHead>
            <TableHead className="w-40">Изменён</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {projects.map((project) => (
            <TableRow key={project.id} className="relative">
              <TableCell className="max-w-0 truncate font-medium">
                <Link
                  to={projectPath(project)}
                  onClick={() => rememberTab(project)}
                  className="outline-none after:absolute after:inset-0 focus-visible:underline"
                >
                  {project.name}
                </Link>
              </TableCell>
              <TableCell>
                <RoleBadge role={project.role} />
              </TableCell>
              <TableCell className="text-muted-foreground">
                {formatRelative(project.updatedAt, now)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function ProjectsSkeleton() {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-2">
      {["a", "b", "c", "d", "e", "f"].map((key) => (
        <Skeleton key={key} className="h-16 rounded-lg" />
      ))}
    </div>
  );
}
