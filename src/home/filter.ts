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

const time = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });
const dayMonth = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short" });
const dayMonthYear = new Intl.DateTimeFormat("ru", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

// "Сегодня, 14:32", "Вчера, 18:40", "5 окт., 16:02", "5 окт. 2025 г., 16:02".
export function formatAbsolute(iso: string, now: number): string {
  const date = new Date(iso);
  const days = Math.round((startOfDay(new Date(now)) - startOfDay(date)) / (24 * 3600 * 1000));
  const clock = time.format(date);
  if (days === 0) {
    return `Сегодня, ${clock}`;
  }
  if (days === 1) {
    return `Вчера, ${clock}`;
  }
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return `${(sameYear ? dayMonth : dayMonthYear).format(date)}, ${clock}`;
}
