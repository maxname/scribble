import type { Project } from "@/api/types";

export const PROJECT_FILTERS = ["all", "mine", "shared"] as const;
export type ProjectFilter = (typeof PROJECT_FILTERS)[number];

export const PROJECT_SORTS = ["updated", "name"] as const;
export type ProjectSort = (typeof PROJECT_SORTS)[number];

export interface ProjectQuery {
  query: string;
  filter: ProjectFilter;
  sort: ProjectSort;
}

// "mine" = projects I own; "shared" = projects others shared with me.
export function filterProjects(
  projects: readonly Project[],
  { query, filter, sort }: ProjectQuery,
) {
  const needle = query.trim().toLocaleLowerCase();
  return projects
    .filter((project) => {
      if (filter === "mine" && project.role !== "owner") {
        return false;
      }
      if (filter === "shared" && project.role === "owner") {
        return false;
      }
      return needle === "" || project.name.toLocaleLowerCase().includes(needle);
    })
    .sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })
        : b.updatedAt.localeCompare(a.updatedAt),
    );
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

const relative = new Intl.RelativeTimeFormat("ru", { numeric: "auto" });

// "5 минут назад", "вчера", "на прошлой неделе"...
export function formatRelative(iso: string, now: number): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) {
      return relative.format(Math.round(seconds / size), unit);
    }
  }
  return "только что";
}
