import {
  Add01Icon,
  Clock01Icon,
  Folder01Icon,
  GridViewIcon,
  ListViewIcon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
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
import { toastError } from "@/lib/notify";
import { useTabs } from "@/tabs/store";
import { filterProjects, formatRelative, type ProjectFilter, type ProjectSort } from "./filter";
import { type ProjectView, useHomePrefs } from "./prefs";

const SORT_ITEMS = [
  { label: "Last updated", value: "updated" },
  { label: "Name", value: "name" },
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
        toast.success(`Created “${project.name}”`);
        rememberTab(project);
        void navigate(projectPath(project));
      },
      onError: (error) => toastError(error, "Could not create the project"),
    });

  return (
    <ScrollArea className="h-full">
      <div className="mx-auto flex max-w-6xl flex-col gap-5 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto font-heading text-base font-semibold">Projects</h1>
          <InputGroup className="w-56">
            <InputGroupAddon>
              <Icon icon={Search01Icon} />
            </InputGroupAddon>
            <InputGroupInput
              aria-label="Search projects"
              placeholder="Search projects"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </InputGroup>
          <ToggleGroup
            variant="outline"
            size="sm"
            spacing={0}
            aria-label="Filter projects"
            value={[filter]}
            onValueChange={(value: string[]) => {
              const next = value[0] as ProjectFilter | undefined;
              if (next) {
                set({ filter: next });
              }
            }}
          >
            <ToggleGroupItem value="all">All</ToggleGroupItem>
            <ToggleGroupItem value="mine">Mine</ToggleGroupItem>
            <ToggleGroupItem value="shared">Shared</ToggleGroupItem>
          </ToggleGroup>
          <Select
            items={SORT_ITEMS}
            value={sort}
            onValueChange={(value) => set({ sort: value as ProjectSort })}
          >
            <SelectTrigger size="sm" aria-label="Sort projects" className="w-32">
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
            size="sm"
            spacing={0}
            aria-label="Layout"
            value={[view]}
            onValueChange={(value: string[]) => {
              const next = value[0] as ProjectView | undefined;
              if (next) {
                set({ view: next });
              }
            }}
          >
            <Tooltip>
              <TooltipTrigger render={<ToggleGroupItem value="grid" aria-label="Grid" />}>
                <Icon icon={GridViewIcon} />
              </TooltipTrigger>
              <TooltipContent>Grid</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger render={<ToggleGroupItem value="list" aria-label="List" />}>
                <Icon icon={ListViewIcon} />
              </TooltipTrigger>
              <TooltipContent>List</TooltipContent>
            </Tooltip>
          </ToggleGroup>
          <Button size="sm" onClick={() => setCreating(true)}>
            <Icon icon={Add01Icon} data-icon="inline-start" />
            New project
          </Button>
        </div>

        {projects.isPending ? (
          <ProjectsSkeleton />
        ) : projects.isError ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>Could not load projects</EmptyTitle>
              <EmptyDescription>{projects.error.message}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" size="sm" onClick={() => void projects.refetch()}>
                Retry
              </Button>
            </EmptyContent>
          </Empty>
        ) : list.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Icon icon={Folder01Icon} />
              </EmptyMedia>
              <EmptyTitle>No projects yet</EmptyTitle>
              <EmptyDescription>
                Create a project, then add pages to it and invite people to collaborate.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" onClick={() => setCreating(true)}>
                <Icon icon={Add01Icon} data-icon="inline-start" />
                New project
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            {!filtered && <RecentProjects projects={list} />}
            <section className="flex flex-col gap-2">
              <h2 className="text-xs font-medium text-muted-foreground">
                {filtered ? `${visible.length} of ${list.length} projects` : "All projects"}
              </h2>
              {visible.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyTitle>No matching projects</EmptyTitle>
                    <EmptyDescription>Try another search or filter.</EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setQuery("");
                        set({ filter: "all" });
                      }}
                    >
                      Clear filters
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
        title="New project"
        description="Projects hold pages and a shared component library."
        label="Name"
        submitLabel="Create project"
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
        <Icon icon={Clock01Icon} className="size-3.5" />
        Recent
      </h2>
      <div className="flex flex-wrap gap-2">
        {items.map((project) => (
          <Button
            key={project.id}
            variant="outline"
            size="sm"
            className="max-w-64"
            nativeButton={false}
            render={<Link to={projectPath(project)} onClick={() => rememberTab(project)} />}
          >
            <Icon icon={Folder01Icon} data-icon="inline-start" />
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
            <CardDescription>Updated {formatRelative(project.updatedAt, now)}</CardDescription>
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
            <TableHead>Name</TableHead>
            <TableHead className="w-24">Role</TableHead>
            <TableHead className="w-40">Updated</TableHead>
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
