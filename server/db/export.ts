import type { StoredExport } from "../export.ts";
import type { Db } from "./tx.ts";

export interface ExportOptions {
  // One page only (else all, in order).
  pageId?: string;
  icons: boolean;
  styles: boolean;
}

export interface ExportSummary {
  // With the stored size of each page document.
  pages: { id: string; name: string; bytes: number; frames: SummaryFrame[] }[];
  icons: { count: number; bytes: number };
  presets: number;
  colors: number;
  // The stored page documents, as a rough size of the file.
  documentBytes: number;
}

// A page's top-level frame, from its stored thumbnail.
export interface SummaryFrame {
  id: string;
  name: string;
  type?: string;
  width?: number;
  height?: number;
}

const summaryFrames = (value: unknown): SummaryFrame[] =>
  Array.isArray(value)
    ? value.flatMap((frame) => {
        if (typeof frame !== "object" || frame === null) return [];
        const { id, name, type, width, height } = frame as Record<string, unknown>;
        if (typeof id !== "string") return [];
        return [
          {
            id,
            name: typeof name === "string" ? name : "",
            ...(typeof type === "string" && { type }),
            ...(typeof width === "number" && { width }),
            ...(typeof height === "number" && { height }),
          },
        ];
      })
    : [];

// What the export dialog shows before exporting.
export async function getExportSummary(db: Db, projectId: string): Promise<ExportSummary> {
  const pages = await db.query<{
    id: string;
    name: string;
    bytes: number | null;
    frames: unknown;
  }>(
    `select p.id, p.name, octet_length(d.data) as bytes, p.preview -> 'frames' as frames
     from pages p left join documents d on d.name = 'page:' || p.id
     where p.project_id = $1 order by p.position`,
    [projectId],
  );
  const counts = await db.query<{
    icons: number;
    icon_bytes: number;
    presets: number;
    colors: number;
  }>(
    `select
       (select count(*)::int from assets where project_id = $1) as icons,
       (select coalesce(sum(size), 0)::int from assets where project_id = $1) as icon_bytes,
       (select count(*)::int from style_presets where project_id = $1) as presets,
       (select count(*)::int from project_colors where project_id = $1) as colors`,
    [projectId],
  );
  const row = counts.rows[0] ?? { icons: 0, icon_bytes: 0, presets: 0, colors: 0 };
  return {
    pages: pages.rows.map(({ id, name, bytes, frames }) => ({
      id,
      name,
      bytes: bytes ?? 0,
      frames: summaryFrames(frames),
    })),
    icons: { count: row.icons, bytes: row.icon_bytes },
    presets: row.presets,
    colors: row.colors,
    documentBytes: pages.rows.reduce((sum, page) => sum + (page.bytes ?? 0), 0),
  };
}

// Everything the .scribble file holds, pages as their stored documents
// (decoded with the file off the main thread: export.ts); null when the page
// asked for is not in the project.
export async function loadExport(
  db: Db,
  projectId: string,
  { pageId, icons, styles }: ExportOptions,
): Promise<StoredExport | null> {
  const project = await db.query<{ name: string }>("select name from projects where id = $1", [
    projectId,
  ]);
  const name = project.rows[0]?.name;
  if (name === undefined) {
    return null;
  }
  const pages = await db.query<{ name: string; data: Buffer | null }>(
    `select p.name, d.data
     from pages p left join documents d on d.name = 'page:' || p.id
     where p.project_id = $1 and ($2::uuid is null or p.id = $2)
     order by p.position`,
    [projectId, pageId ?? null],
  );
  if (pages.rows.length === 0) {
    return null;
  }
  const assets = icons
    ? await db.query<{
        id: string;
        name: string;
        mime: "image/png" | "image/svg+xml";
        data: Buffer;
      }>("select id, name, mime, data from assets where project_id = $1 order by created_at, id", [
        projectId,
      ])
    : { rows: [] };
  const presets = styles
    ? await db.query<{ name: string; style: Record<string, unknown> }>(
        "select name, style from style_presets where project_id = $1 order by created_at, id",
        [projectId],
      )
    : { rows: [] };
  const colors = styles
    ? await db.query<{ color: string }>(
        "select color from project_colors where project_id = $1 order by created_at, id",
        [projectId],
      )
    : { rows: [] };
  return {
    name,
    pages: pages.rows.map((page) => ({ name: page.name, state: page.data })),
    assets: assets.rows.map((asset) => ({ ...asset, data: new Uint8Array(asset.data) })),
    presets: presets.rows,
    colors: colors.rows.map((row) => row.color),
  };
}
