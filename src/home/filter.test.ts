import { describe, expect, it } from "vitest";
import type { Project, Role } from "@/api/types";
import { filterProjects, formatAbsolute, formatRelative } from "./filter";

function project(name: string, role: Role, updatedAt: string): Project {
  return { id: name, name, role, createdAt: updatedAt, updatedAt, pages: [], coverFrameId: null };
}

const projects = [
  project("Roadmap", "owner", "2026-10-01T10:00:00.000Z"),
  project("design system", "editor", "2026-10-03T10:00:00.000Z"),
  project("Archive 10", "viewer", "2026-09-01T10:00:00.000Z"),
  project("Archive 9", "owner", "2026-09-02T10:00:00.000Z"),
];

const names = (list: Project[]) => list.map((p) => p.name);

describe("filterProjects", () => {
  it("sorts by last update by default", () => {
    expect(names(filterProjects(projects, { query: "", filter: "all", sort: "updated" }))).toEqual([
      "design system",
      "Roadmap",
      "Archive 9",
      "Archive 10",
    ]);
  });

  it("sorts by name case-insensitively with natural numbers", () => {
    expect(names(filterProjects(projects, { query: "", filter: "all", sort: "name" }))).toEqual([
      "Archive 9",
      "Archive 10",
      "design system",
      "Roadmap",
    ]);
  });

  it("filters owned and shared projects", () => {
    expect(names(filterProjects(projects, { query: "", filter: "mine", sort: "name" }))).toEqual([
      "Archive 9",
      "Roadmap",
    ]);
    expect(names(filterProjects(projects, { query: "", filter: "shared", sort: "name" }))).toEqual([
      "Archive 10",
      "design system",
    ]);
  });

  it("searches names case-insensitively, ignoring surrounding spaces", () => {
    expect(
      names(filterProjects(projects, { query: "  ARCH ", filter: "all", sort: "name" })),
    ).toEqual(["Archive 9", "Archive 10"]);
    expect(filterProjects(projects, { query: "zzz", filter: "all", sort: "name" })).toEqual([]);
  });

  it("does not mutate the input", () => {
    const copy = [...projects];
    filterProjects(projects, { query: "", filter: "all", sort: "name" });
    expect(projects).toEqual(copy);
  });
});

describe("formatRelative", () => {
  const now = Date.parse("2026-10-06T12:00:00.000Z");

  it.each([
    ["2026-10-06T11:59:40.000Z", "только что"],
    ["2026-10-06T11:55:00.000Z", "5 минут назад"],
    ["2026-10-06T09:00:00.000Z", "3 часа назад"],
    ["2026-10-05T12:00:00.000Z", "вчера"],
    ["2026-09-28T12:00:00.000Z", "на прошлой неделе"],
    ["2025-10-06T12:00:00.000Z", "в прошлом году"],
  ])("formats %s as %s", (iso, expected) => {
    expect(formatRelative(iso, now)).toBe(expected);
  });
});

describe("formatAbsolute", () => {
  const now = new Date(2026, 9, 8, 15, 0).getTime();
  it.each([
    [new Date(2026, 9, 8, 14, 32), "Сегодня, 14:32"],
    [new Date(2026, 9, 7, 18, 40), "Вчера, 18:40"],
    [new Date(2026, 9, 5, 16, 2), "5 окт., 16:02"],
    [new Date(2025, 9, 5, 16, 2), "5 окт. 2025 г., 16:02"],
  ])("%s → %s", (date, expected) => {
    expect(formatAbsolute(date.toISOString(), now)).toBe(expected);
  });
});
