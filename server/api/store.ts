import type { Pool } from "pg";
import type { ProjectPageBlocks } from "../../shared/page-blocks.ts";
import type { ProjectTemplate } from "../../shared/page-diagrams.ts";
import type { RawNode } from "../../shared/preview.ts";
import type { NodeStyleInput } from "../../shared/schemas.ts";
import type { AssetMime } from "../assets.ts";
import type { AuthUser } from "../auth.ts";
import { listProjectDocumentNames } from "../db/access.ts";
import {
  type ConversationChange,
  type ConversationFilter,
  type ConversationRecord,
  type ConversationSummary,
  deleteConversation,
  getConversation,
  listConversations,
  type SaveConversationResult,
  type StoredConversation,
  saveConversation,
} from "../db/agent.ts";
import {
  type AssetFile,
  type AssetRecord,
  createAsset,
  deleteAsset,
  getAssetFile,
  listAssets,
} from "../db/assets.ts";
import { type ColorRecord, createColor, deleteColor, listColors } from "../db/colors.ts";
import {
  type ComponentRecord,
  createComponent,
  deleteComponent,
  listComponents,
  renameComponent,
} from "../db/components.ts";
import {
  type ExportOptions,
  type ExportSummary,
  getExportSummary,
  planExport,
  readAssets,
  readPageDocument,
} from "../db/export.ts";
import { type ImportEvent, type ImportResult, importProject } from "../db/import.ts";
import { changeMember, getProjectRole, listMembers, type MemberRecord } from "../db/members.ts";
import { listProjectBlocks } from "../db/page-blocks.ts";
import { getProjectTemplate, listProjectTemplates } from "../db/page-diagrams.ts";
import {
  createPage,
  deletePage,
  getPage,
  listPages,
  type PageRecord,
  renamePage,
  reorderPages,
} from "../db/pages.ts";
import { createPreset, deletePreset, listPresets, type PresetRecord } from "../db/presets.ts";
import {
  createProject,
  deleteProject,
  getProject,
  listProjects,
  type ProjectLimits,
  type ProjectRecord,
  renameProject,
  setProjectCover,
} from "../db/projects.ts";
import { findUserByEmail, type UserRecord, upsertUser } from "../db/users.ts";
import type { ExportPlan, ExportSource } from "../export.ts";
import type { ProjectFile } from "../import.ts";
import type { MemberChange, Role } from "../permissions.ts";

// Everything the REST API needs from persistence. Routes depend on this
// interface so they can be tested with an in-memory fake.
export interface ApiStore {
  upsertUser(user: AuthUser): Promise<void>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  getProjectRole(projectId: string, userId: string): Promise<Role | null>;
  listProjectDocumentNames(projectId: string): Promise<string[]>;

  listProjects(userId: string): Promise<ProjectRecord[]>;
  getProject(projectId: string, userId: string): Promise<ProjectRecord | null>;
  createProject(userId: string, name: string): Promise<{ project: ProjectRecord }>;
  renameProject(projectId: string, name: string): Promise<boolean>;
  setProjectCover(projectId: string, frameId: string | null): Promise<boolean>;
  getExportSummary(projectId: string): Promise<ExportSummary>;
  // What an export holds and how big it is, nothing big read yet…
  planExport(projectId: string, options: ExportOptions): Promise<ExportPlan | null>;
  // …and where its pages and icons are read, a piece at a time.
  exportSource(projectId: string): ExportSource;
  importProject(
    userId: string,
    file: ProjectFile,
    name: string,
    onEvent: (event: ImportEvent) => void,
    cancelled: () => boolean,
  ): Promise<ImportResult>;
  deleteProject(projectId: string): Promise<string[]>;

  listMembers(projectId: string): Promise<MemberRecord[]>;
  changeMember(
    projectId: string,
    change: MemberChange,
    actorId: string,
  ): Promise<MemberRecord | null>;

  listPages(projectId: string): Promise<PageRecord[]>;
  getPage(projectId: string, pageId: string): Promise<PageRecord | null>;
  createPage(projectId: string, name: string, userId: string): Promise<PageRecord>;
  renamePage(projectId: string, pageId: string, name: string): Promise<PageRecord | null>;
  reorderPages(projectId: string, ids: readonly string[]): Promise<PageRecord[]>;
  deletePage(projectId: string, pageId: string): Promise<string>;
  // Every page's referable blocks (shared/page-blocks.ts), in page order.
  listProjectBlocks(projectId: string): Promise<ProjectPageBlocks[]>;
  // Every page's diagrams as templates (shared/page-diagrams.ts), summaries
  // in page order; one template's stored node (null: no such page or diagram).
  listProjectTemplates(projectId: string): Promise<ProjectTemplate[]>;
  getProjectTemplate(projectId: string, pageId: string, id: string): Promise<RawNode | null>;

  listComponents(projectId: string): Promise<ComponentRecord[]>;
  createComponent(projectId: string, name: string, userId: string): Promise<ComponentRecord>;
  renameComponent(
    projectId: string,
    componentId: string,
    name: string,
  ): Promise<ComponentRecord | null>;
  deleteComponent(projectId: string, componentId: string): Promise<boolean>;

  listPresets(projectId: string): Promise<PresetRecord[]>;
  createPreset(
    projectId: string,
    name: string,
    style: NodeStyleInput,
    userId: string,
  ): Promise<PresetRecord>;
  deletePreset(projectId: string, presetId: string): Promise<boolean>;

  listConversations(projectId: string, filter: ConversationFilter): Promise<ConversationSummary[]>;
  getConversation(projectId: string, id: string): Promise<ConversationRecord | null>;
  saveConversation(
    input: { id: string; projectId: string; pageId: string; userId: string; revision: number },
    change: (stored: StoredConversation | null) => ConversationChange,
  ): Promise<SaveConversationResult>;
  deleteConversation(projectId: string, userId: string, id: string): Promise<boolean>;

  listColors(projectId: string): Promise<ColorRecord[]>;
  createColor(projectId: string, color: string, userId: string): Promise<ColorRecord>;
  deleteColor(projectId: string, colorId: string): Promise<boolean>;

  listAssets(projectId: string): Promise<AssetRecord[]>;
  createAsset(
    projectId: string,
    name: string,
    mime: AssetMime,
    data: Uint8Array,
    userId: string,
  ): Promise<AssetRecord>;
  getAssetFile(projectId: string, assetId: string): Promise<AssetFile | null>;
  deleteAsset(projectId: string, assetId: string): Promise<boolean>;
}

// `limits.maxOwned`: projects a user may own (MAX_PROJECTS_PER_USER).
export function createPgStore(pool: Pool, limits: ProjectLimits = {}): ApiStore {
  return {
    upsertUser: (user) => upsertUser(pool, user),
    findUserByEmail: (email) => findUserByEmail(pool, email),
    getProjectRole: (projectId, userId) => getProjectRole(pool, projectId, userId),
    listProjectDocumentNames: (projectId) => listProjectDocumentNames(pool, projectId),

    listProjects: (userId) => listProjects(pool, userId),
    getProject: (projectId, userId) => getProject(pool, projectId, userId),
    createProject: (userId, name) => createProject(pool, userId, name, limits),
    renameProject: (projectId, name) => renameProject(pool, projectId, name),
    setProjectCover: (projectId, frameId) => setProjectCover(pool, projectId, frameId),
    getExportSummary: (projectId) => getExportSummary(pool, projectId),
    planExport: (projectId, options) => planExport(pool, projectId, options),
    exportSource: (projectId) => ({
      page: (pageId, room, each) => readPageDocument(pool, pageId, room, each),
      component: (componentId, room, each) =>
        readPageDocument(pool, componentId, room, each, undefined, "component"),
      assets: (ids, room) => readAssets(pool, projectId, ids, room),
    }),
    importProject: (userId, file, name, onEvent, cancelled) =>
      importProject(pool, userId, file, name, onEvent, cancelled, limits),
    deleteProject: (projectId) => deleteProject(pool, projectId),

    listMembers: (projectId) => listMembers(pool, projectId),
    changeMember: (projectId, change, actorId) => changeMember(pool, projectId, change, actorId),

    listPages: (projectId) => listPages(pool, projectId),
    getPage: (projectId, pageId) => getPage(pool, projectId, pageId),
    createPage: (projectId, name, userId) => createPage(pool, projectId, name, userId),
    renamePage: (projectId, pageId, name) => renamePage(pool, projectId, pageId, name),
    reorderPages: (projectId, ids) => reorderPages(pool, projectId, ids),
    deletePage: (projectId, pageId) => deletePage(pool, projectId, pageId),
    listProjectBlocks: (projectId) => listProjectBlocks(pool, projectId),
    listProjectTemplates: (projectId) => listProjectTemplates(pool, projectId),
    getProjectTemplate: (projectId, pageId, id) => getProjectTemplate(pool, projectId, pageId, id),

    listComponents: (projectId) => listComponents(pool, projectId),
    createComponent: (projectId, name, userId) => createComponent(pool, projectId, name, userId),
    renameComponent: (projectId, componentId, name) =>
      renameComponent(pool, projectId, componentId, name),
    deleteComponent: (projectId, componentId) => deleteComponent(pool, projectId, componentId),

    listPresets: (projectId) => listPresets(pool, projectId),
    createPreset: (projectId, name, style, userId) =>
      createPreset(pool, projectId, name, style, userId),
    deletePreset: (projectId, presetId) => deletePreset(pool, projectId, presetId),

    listConversations: (projectId, filter) => listConversations(pool, projectId, filter),
    getConversation: (projectId, id) => getConversation(pool, projectId, id),
    saveConversation: (input, change) => saveConversation(pool, input, change),
    deleteConversation: (projectId, userId, id) => deleteConversation(pool, projectId, userId, id),
    listColors: (projectId) => listColors(pool, projectId),
    createColor: (projectId, color, userId) => createColor(pool, projectId, color, userId),
    deleteColor: (projectId, colorId) => deleteColor(pool, projectId, colorId),

    listAssets: (projectId) => listAssets(pool, projectId),
    createAsset: (projectId, name, mime, data, userId) =>
      createAsset(pool, projectId, name, mime, data, userId),
    getAssetFile: (projectId, assetId) => getAssetFile(pool, projectId, assetId),
    deleteAsset: (projectId, assetId) => deleteAsset(pool, projectId, assetId),
  };
}
