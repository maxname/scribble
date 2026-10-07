import type { CreatePreset } from "@shared/schemas";
import { type QueryKey, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "./ApiProvider";
import type { Component, Member, Page, Project, Role, StylePresetRecord } from "./types";

export const keys = {
  projects: ["projects"] as const,
  project: (projectId: string) => ["projects", projectId] as const,
  pages: (projectId: string) => ["projects", projectId, "pages"] as const,
  page: (projectId: string, pageId: string) => ["projects", projectId, "pages", pageId] as const,
  members: (projectId: string) => ["projects", projectId, "members"] as const,
  components: (projectId: string) => ["projects", projectId, "components"] as const,
  presets: (projectId: string) => ["projects", projectId, "presets"] as const,
};

// Mutation that refreshes exactly the given queries once it succeeds. Exact
// matching matters: keys are nested (["projects"] prefixes ["projects", id]),
// and refetching a just-deleted project (or one the user just left) would 404
// and unmount the screen before its onSuccess can navigate away.
function useApiMutation<Input, Output>(
  run: (input: Input) => Promise<Output>,
  invalidates: (input: Input) => QueryKey[],
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (_output, input) =>
      Promise.all(
        invalidates(input).map((queryKey) =>
          queryClient.invalidateQueries({ queryKey, exact: true }),
        ),
      ),
  });
}

// --- projects ---

export function useProjects() {
  const api = useApi();
  return useQuery({ queryKey: keys.projects, queryFn: () => api.get<Project[]>("/projects") });
}

export function useProject(projectId: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.project(projectId),
    queryFn: () => api.get<Project>(`/projects/${projectId}`),
  });
}

export function useCreateProject() {
  const api = useApi();
  return useApiMutation(
    (name: string) => api.post<Project>("/projects", { name }),
    () => [keys.projects],
  );
}

export function useRenameProject(projectId: string) {
  const api = useApi();
  return useApiMutation(
    (name: string) => api.patch<Project>(`/projects/${projectId}`, { name }),
    () => [keys.projects, keys.project(projectId)],
  );
}

export function useDeleteProject() {
  const api = useApi();
  return useApiMutation(
    (projectId: string) => api.delete(`/projects/${projectId}`),
    () => [keys.projects],
  );
}

// --- pages ---

export function usePages(projectId: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.pages(projectId),
    queryFn: () => api.get<Page[]>(`/projects/${projectId}/pages`),
  });
}

export function usePage(projectId: string, pageId: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.page(projectId, pageId),
    queryFn: () => api.get<Page>(`/projects/${projectId}/pages/${pageId}`),
  });
}

export function useCreatePage(projectId: string) {
  const api = useApi();
  return useApiMutation(
    (name: string) => api.post<Page>(`/projects/${projectId}/pages`, { name }),
    () => [keys.pages(projectId)],
  );
}

export function useRenamePage(projectId: string) {
  const api = useApi();
  return useApiMutation(
    ({ pageId, name }: { pageId: string; name: string }) =>
      api.patch<Page>(`/projects/${projectId}/pages/${pageId}`, { name }),
    ({ pageId }) => [keys.pages(projectId), keys.page(projectId, pageId)],
  );
}

export function useReorderPages(projectId: string) {
  const api = useApi();
  return useApiMutation(
    (ids: string[]) => api.put<Page[]>(`/projects/${projectId}/pages/order`, { ids }),
    () => [keys.pages(projectId)],
  );
}

export function useDeletePage(projectId: string) {
  const api = useApi();
  return useApiMutation(
    (pageId: string) => api.delete(`/projects/${projectId}/pages/${pageId}`),
    () => [keys.pages(projectId)],
  );
}

// --- members ---

export function useMembers(projectId: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.members(projectId),
    queryFn: () => api.get<Member[]>(`/projects/${projectId}/members`),
  });
}

export function useAddMember(projectId: string) {
  const api = useApi();
  return useApiMutation(
    (input: { email: string; role: Role }) =>
      api.post<Member>(`/projects/${projectId}/members`, input),
    () => [keys.members(projectId)],
  );
}

export function useUpdateMember(projectId: string) {
  const api = useApi();
  return useApiMutation(
    ({ userId, role }: { userId: string; role: Role }) =>
      api.patch<Member>(`/projects/${projectId}/members/${encodeURIComponent(userId)}`, { role }),
    () => [keys.members(projectId), keys.project(projectId), keys.projects],
  );
}

export function useRemoveMember(projectId: string) {
  const api = useApi();
  return useApiMutation(
    (userId: string) => api.delete(`/projects/${projectId}/members/${encodeURIComponent(userId)}`),
    () => [keys.members(projectId), keys.projects],
  );
}

// --- components ---

export function useComponents(projectId: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.components(projectId),
    queryFn: () => api.get<Component[]>(`/projects/${projectId}/components`),
  });
}

// --- style presets ---

export function usePresets(projectId: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.presets(projectId),
    queryFn: () => api.get<StylePresetRecord[]>(`/projects/${projectId}/presets`),
  });
}

export function useCreatePreset(projectId: string) {
  const api = useApi();
  return useApiMutation(
    (input: CreatePreset) => api.post<StylePresetRecord>(`/projects/${projectId}/presets`, input),
    () => [keys.presets(projectId)],
  );
}

export function useDeletePreset(projectId: string) {
  const api = useApi();
  return useApiMutation(
    (presetId: string) => api.delete(`/projects/${projectId}/presets/${presetId}`),
    () => [keys.presets(projectId)],
  );
}
