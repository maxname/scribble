import { decodeProblem } from "@shared/image-size";
import type { ProjectPageBlocks } from "@shared/page-blocks";
import type { ProjectTemplate } from "@shared/page-diagrams";
import type { RawNode } from "@shared/preview";
import type { CreatePreset } from "@shared/schemas";
import { type QueryKey, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useApi } from "./ApiProvider";
import type { ApiClient } from "./client";
import type {
  AssetRecord,
  Component,
  Member,
  Page,
  Project,
  ProjectColorRecord,
  Role,
  StylePresetRecord,
} from "./types";

export const keys = {
  agent: ["agent"] as const,
  projects: ["projects"] as const,
  project: (projectId: string) => ["projects", projectId] as const,
  pages: (projectId: string) => ["projects", projectId, "pages"] as const,
  page: (projectId: string, pageId: string) => ["projects", projectId, "pages", pageId] as const,
  members: (projectId: string) => ["projects", projectId, "members"] as const,
  components: (projectId: string) => ["projects", projectId, "components"] as const,
  blocks: (projectId: string) => ["projects", projectId, "blocks"] as const,
  templates: (projectId: string) => ["projects", projectId, "templates"] as const,
  presets: (projectId: string) => ["projects", projectId, "presets"] as const,
  colors: (projectId: string) => ["projects", projectId, "colors"] as const,
  assets: (projectId: string) => ["projects", projectId, "assets"] as const,
  assetFile: (projectId: string, assetId: string) =>
    ["projects", projectId, "assets", assetId, "file"] as const,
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

// --- agent ---

export interface AgentStatus {
  enabled: boolean;
  provider?: "anthropic" | "openai";
  model?: string;
}

// Whether the administrator turned the editor's agent on (set at server start).
export function useAgentStatus() {
  const api = useApi();
  return useQuery({
    queryKey: keys.agent,
    queryFn: () => api.get<AgentStatus>("/agent"),
    staleTime: Number.POSITIVE_INFINITY,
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

export function useSetProjectCover(projectId: string) {
  const api = useApi();
  return useApiMutation(
    (frameId: string | null) => api.put(`/projects/${projectId}/cover`, { frameId }),
    () => [keys.projects, keys.project(projectId)],
  );
}

export interface ExportSummary {
  pages: {
    id: string;
    name: string;
    bytes: number;
    frames?: {
      id: string;
      name: string;
      // Its place (thumbnails stored before they had one: none).
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      format?: string;
      orientation?: string;
    }[];
  }[];
  icons: { count: number; bytes: number };
  presets: number;
  colors: number;
  documentBytes: number;
}

// What the export dialog shows (fetched when it opens).
export function useExportSummary(projectId: string, enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["projects", projectId, "export-summary"],
    queryFn: () => api.get<ExportSummary>(`/projects/${projectId}/export/summary`),
    enabled,
    staleTime: 0,
  });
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

// The project's components with their masters. `live` (an open page draws
// instances from it): read again every 30 s, as well as on focus — other
// people's edits of masters arrive so.
export function useComponents(projectId: string, { live = false }: { live?: boolean } = {}) {
  const api = useApi();
  return useQuery({
    queryKey: keys.components(projectId),
    queryFn: () => api.get<Component[]>(`/projects/${projectId}/components`),
    refetchOnWindowFocus: true,
    ...(live && { refetchInterval: 30_000 }),
  });
}

// --- the project's block index ---

// Every page's referable blocks (shared/page-blocks.ts), stored by the server
// with each page: what participants on other pages stand for. Fresh enough by
// refetching — on focus and every 30 s while a page is open (`live`).
export function useProjectBlocks(projectId: string, live = true) {
  const api = useApi();
  return useQuery({
    queryKey: keys.blocks(projectId),
    queryFn: () =>
      api.get<{ pages: ProjectPageBlocks[] }>(`/projects/${projectId}/blocks`).then((r) => r.pages),
    refetchOnWindowFocus: true,
    refetchInterval: live ? 30_000 : false,
    staleTime: 5_000,
  });
}

// Every page's diagrams as templates (shared/page-diagrams.ts), stored by
// the server with each page: what «+ Вставить» offers as copies. The open
// page's own come from its live document instead.
export function useProjectTemplates(projectId: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.templates(projectId),
    queryFn: () =>
      api
        .get<{ templates: ProjectTemplate[] }>(`/projects/${projectId}/templates`)
        .then((r) => r.templates),
    refetchOnWindowFocus: true,
    staleTime: 10_000,
  });
}

// One template's node as the server stored it (to be copied onto a page).
export function fetchTemplateNode(
  api: ApiClient,
  projectId: string,
  pageId: string,
  id: string,
): Promise<RawNode> {
  return api
    .get<{ node: RawNode }>(`/projects/${projectId}/templates/${pageId}/${encodeURIComponent(id)}`)
    .then((r) => r.node);
}

export function useRenameComponent(projectId: string) {
  const api = useApi();
  return useApiMutation(
    ({ id, name }: { id: string; name: string }) =>
      api.patch<Component>(`/projects/${projectId}/components/${id}`, { name }),
    () => [keys.components(projectId)],
  );
}

// Soft delete: instances keep showing their cached copies.
export function useDeleteComponent(projectId: string) {
  const api = useApi();
  return useApiMutation(
    (id: string) => api.delete(`/projects/${projectId}/components/${id}`),
    () => [keys.components(projectId)],
  );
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

// --- project colours (colour picker) ---

export function useProjectColors(projectId: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.colors(projectId),
    queryFn: () => api.get<ProjectColorRecord[]>(`/projects/${projectId}/colors`),
  });
}

export function useCreateProjectColor(projectId: string) {
  const api = useApi();
  return useApiMutation(
    (color: string) => api.post<ProjectColorRecord>(`/projects/${projectId}/colors`, { color }),
    () => [keys.colors(projectId)],
  );
}

export function useDeleteProjectColor(projectId: string) {
  const api = useApi();
  return useApiMutation(
    (colorId: string) => api.delete(`/projects/${projectId}/colors/${colorId}`),
    () => [keys.colors(projectId)],
  );
}

// --- image library (icons in shapes) ---

export function useAssets(projectId: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.assets(projectId),
    queryFn: () => api.get<AssetRecord[]>(`/projects/${projectId}/assets`),
  });
}

// Uploads files one by one; resolves with the new records (in order).
export function useUploadAssets(projectId: string) {
  const api = useApi();
  return useApiMutation(
    async (files: readonly File[]) => {
      const records: AssetRecord[] = [];
      for (const file of files) {
        const name = encodeURIComponent(file.name.slice(0, 120) || "image");
        records.push(
          await api.upload<AssetRecord>(`/projects/${projectId}/assets?name=${name}`, file),
        );
      }
      return records;
    },
    () => [keys.assets(projectId)],
  );
}

export function useDeleteAsset(projectId: string) {
  const api = useApi();
  return useApiMutation(
    (assetId: string) => api.delete(`/projects/${projectId}/assets/${assetId}`),
    () => [keys.assets(projectId)],
  );
}

// An object URL for a library image (for <img>); asset bytes never change, so
// they are fetched once per session.
export function useAssetUrl(projectId: string, assetId: string): string | undefined {
  const api = useApi();
  const file = useQuery({
    queryKey: keys.assetFile(projectId, assetId),
    // A picture too big to decode safely (shared/image-size.ts) gets no URL:
    // the <img> showing it would decode it whole.
    queryFn: async () => {
      const blob = await api.getBlob(`/projects/${projectId}/assets/${assetId}`);
      const problem = decodeProblem(new Uint8Array(await blob.arrayBuffer()));
      if (problem) throw new Error(problem);
      return blob;
    },
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!file.data) {
      setUrl(undefined);
      return;
    }
    const next = URL.createObjectURL(file.data);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file.data]);
  return url;
}
