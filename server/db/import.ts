import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import * as Y from "yjs";
import { MAX_DOCUMENT_BYTES } from "../../shared/collab-limits.ts";
import { componentMaster } from "../../shared/component-master.ts";
import { storedPageBlocks } from "../../shared/page-blocks.ts";
import { storedPageDiagrams } from "../../shared/page-diagrams.ts";
import { pageDoc, pageNodes } from "../../shared/page-doc.ts";
import { migratePage } from "../../shared/page-schema.ts";
import { buildPagePreview, type RawNode } from "../../shared/preview.ts";
import { remapProjectNode } from "../../shared/project-remap.ts";
import { nodeStyleSchema } from "../../shared/schemas.ts";
import { checkImage } from "../assets.ts";
import type { ProjectFile } from "../import.ts";
import { StoreError } from "./errors.ts";
import { claimOwnedProject, type ProjectLimits } from "./projects.ts";
import { withTransaction } from "./tx.ts";

export type ImportEvent =
  | { stage: "icons"; done: number; total: number }
  | { stage: "pages"; done: number; total: number }
  | { stage: "styles" };

export interface ImportResult {
  projectId: string;
  pages: number;
  frames: number;
  icons: number;
  // Icons blocks use that the file lacks or that were refused (unsafe SVG,
  // too big…): the blocks keep a placeholder.
  iconsReplaced: number;
}

export class ImportCancelled extends Error {}

// A page's document from its file's nodes (which follow `schema`), converted
// to the current one: encoded, and its nodes as it holds them then.
function convertedPage(
  nodes: readonly RawNode[],
  schema: number,
): { state: Uint8Array; nodes: RawNode[] } {
  const doc = pageDoc(nodes, schema);
  try {
    migratePage(doc, { scratch: true });
    return { state: Y.encodeStateAsUpdate(doc), nodes: pageNodes(doc) };
  } finally {
    doc.destroy();
  }
}

// Creates a project from a checked .scribble file, all or nothing: the user
// becomes its owner; icons are checked like uploads and get new ids (blocks
// follow them); pages get their documents and thumbnails; project styles
// that no longer validate are skipped. `cancelled` is polled first and
// between steps (the client went away) and rolls everything back. A page
// whose document would be over the limit of a stored document
// (shared/collab-limits.ts: nothing could be added to it) fails it as
// "unpacked_too_large"; a user who owns as many projects as they may, as
// "project_limit".
export function importProject(
  pool: Pool,
  userId: string,
  file: ProjectFile,
  name: string,
  onEvent: (event: ImportEvent) => void,
  cancelled: () => boolean,
  {
    maxDocumentBytes = MAX_DOCUMENT_BYTES,
    maxOwned,
  }: { maxDocumentBytes?: number } & ProjectLimits = {},
): Promise<ImportResult> {
  const check = () => {
    if (cancelled()) throw new ImportCancelled("import cancelled");
  };
  return withTransaction(pool, async (client) => {
    check();
    await claimOwnedProject(client, userId, { maxOwned });
    const project = await client.query<{ id: string }>(
      "insert into projects (name, created_by) values ($1, $2) returning id",
      [name, userId],
    );
    const projectId = project.rows[0]?.id as string;
    await client.query(
      `insert into project_members (project_id, user_id, role, added_by)
       values ($1, $2, 'owner', $2)`,
      [projectId, userId],
    );

    // Icons: new ids for those that pass the upload checks. One transaction
    // has one now(): each is a millisecond after the one before, so the
    // library keeps the file's order (it lists them by creation).
    const assetIds = new Map<string, string>();
    const assets = file.manifest.assets;
    for (const [index, asset] of assets.entries()) {
      check();
      const bytes = file.assets.get(asset.id);
      const image = bytes ? checkImage(bytes) : null;
      if (bytes && image?.ok) {
        const inserted = await client.query<{ id: string }>(
          `insert into assets (project_id, name, mime, data, size, created_by, created_at)
           values ($1, $2, $3, $4, $5, $6, now() + $7 * interval '1 millisecond') returning id`,
          [projectId, asset.name, image.mime, Buffer.from(bytes), bytes.length, userId, index],
        );
        assetIds.set(asset.id, inserted.rows[0]?.id as string);
      }
      onEvent({ stage: "icons", done: index + 1, total: assets.length });
    }

    // Pages, in order, with their documents and thumbnails: converted to
    // the current schema (a page's file says which it follows: version 1
    // files none, schema 0).
    let frames = 0;
    const replaced = new Set<string>();
    const pageIds = file.pages.map(() => randomUUID());
    const pageMap = new Map(
      file.manifest.pages.flatMap((page, index) =>
        page.id ? [[page.id, pageIds[index] as string]] : [],
      ),
    );
    const componentMap = new Map(
      (file.manifest.components ?? []).map((component) => [component.id, randomUUID()]),
    );
    const nodePages = new Map<string, string>();
    const pageNodes = new Map(
      file.pages.map((page, index) => [
        pageIds[index] as string,
        new Set(page.nodes.map((node) => node.id)),
      ]),
    );
    const duplicateNodes = new Set<string>();
    for (const [index, page] of file.pages.entries())
      for (const node of page.nodes) {
        if (nodePages.has(node.id)) duplicateNodes.add(node.id);
        else nodePages.set(node.id, pageIds[index] as string);
      }
    for (const id of duplicateNodes) nodePages.delete(id);
    const remap = (node: RawNode) =>
      remapProjectNode(node, {
        assets: assetIds,
        pages: pageMap,
        components: componentMap,
        nodePages,
        pageNodes,
        missingIcons: replaced,
      });
    for (const [index, page] of file.pages.entries()) {
      check();
      const nodes = page.nodes.map(remap);
      const { state, nodes: converted } = convertedPage(nodes, page.schema);
      for (const node of converted) if (node.type === "frame") frames++;
      if (state.byteLength > maxDocumentBytes) {
        const megabytes = Math.round(maxDocumentBytes / 1024 / 1024);
        throw new StoreError(
          "unpacked_too_large",
          `page ${index + 1} is larger than ${megabytes} MB as a document`,
        );
      }
      const inserted = await client.query<{ id: string }>(
        `insert into pages (project_id, name, position, created_by, preview, id, blocks, diagrams)
         values ($1, $2, $3, $4, $5::jsonb, $6, $7::jsonb, $8::jsonb) returning id`,
        [
          projectId,
          file.manifest.pages[index]?.name ?? `Страница ${index + 1}`,
          index,
          userId,
          JSON.stringify(buildPagePreview(converted)),
          pageIds[index],
          // Its referable blocks, so participants linked across the imported
          // pages show their blocks before any page is opened.
          JSON.stringify(storedPageBlocks(converted)),
          // Its diagrams: the project's templates.
          JSON.stringify(storedPageDiagrams(converted)),
        ],
      );
      const pageId = inserted.rows[0]?.id as string;
      await client.query("insert into documents (name, data) values ($1, $2)", [
        `page:${pageId}`,
        Buffer.from(state),
      ]);
      onEvent({ stage: "pages", done: index + 1, total: file.pages.length });
    }

    for (const [index, component] of (file.manifest.components ?? []).entries()) {
      check();
      const source = file.components?.[index];
      if (!source) throw new StoreError("bad_file", "component document is missing");
      const { state, nodes: master } = convertedPage(source.nodes.map(remap), source.schema);
      if (state.byteLength > maxDocumentBytes)
        throw new StoreError("unpacked_too_large", "component document is too large");
      const id = componentMap.get(component.id);
      // Its master, as the collab store derives it (component-master.ts).
      await client.query(
        `insert into components (id, project_id, name, created_by, deleted_at, master)
        values ($1, $2, $3, $4, case when $5 then now() else null end, $6::jsonb)`,
        [
          id,
          projectId,
          component.name,
          userId,
          component.deleted === true,
          JSON.stringify(componentMaster(master)),
        ],
      );
      await client.query("insert into documents (name, data) values ($1, $2)", [
        `component:${id}`,
        Buffer.from(state),
      ]);
    }

    // Project styles and colours.
    check();
    onEvent({ stage: "styles" });
    for (const preset of file.manifest.presets) {
      const style = nodeStyleSchema.safeParse(preset.style);
      if (style.success) {
        await client.query(
          `insert into style_presets (project_id, name, style, created_by)
           values ($1, $2, $3, $4)`,
          [projectId, preset.name, JSON.stringify(style.data), userId],
        );
      }
    }
    for (const color of file.manifest.colors) {
      await client.query(
        `insert into project_colors (project_id, color, created_by) values ($1, $2, $3)
         on conflict (project_id, color) do nothing`,
        [projectId, color.toLowerCase(), userId],
      );
    }
    check();
    return {
      projectId,
      pages: file.pages.length,
      frames,
      icons: assetIds.size,
      iconsReplaced: replaced.size,
    };
  });
}
