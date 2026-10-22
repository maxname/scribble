import type { Pool } from "pg";
import type { AssetMime } from "../assets.ts";
import { EXPORT_SLICE_BYTES, type ExportPlan } from "../export.ts";
import { type Db, withTransaction } from "./tx.ts";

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

// A page's top-level frame, from its stored thumbnail (thumbnails stored
// while frames had types may still carry one: it is not read).
export interface SummaryFrame {
  id: string;
  name: string;
  // Its place (thumbnails stored before format 3 have none).
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  // The sheet's format and orientation (shared/preview.ts; absent: «Свой
  // размер»).
  format?: string;
  orientation?: string;
}

const summaryFrames = (value: unknown): SummaryFrame[] =>
  Array.isArray(value)
    ? value.flatMap((frame) => {
        if (typeof frame !== "object" || frame === null) return [];
        const { id, name, x, y, width, height, format, orientation } = frame as Record<
          string,
          unknown
        >;
        if (typeof id !== "string") return [];
        return [
          {
            id,
            name: typeof name === "string" ? name : "",
            ...(typeof x === "number" && { x }),
            ...(typeof y === "number" && { y }),
            ...(typeof width === "number" && { width }),
            ...(typeof height === "number" && { height }),
            ...(typeof format === "string" && { format }),
            ...(typeof orientation === "string" && { orientation }),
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

// What the .scribble file will hold, with the stored size of each page
// document and icon, nothing big read yet (export.ts reads them a piece at a
// time); null when the page asked for is not in the project.
export async function planExport(
  db: Db,
  projectId: string,
  { pageId, icons, styles }: ExportOptions,
): Promise<ExportPlan | null> {
  const project = await db.query<{ name: string }>("select name from projects where id = $1", [
    projectId,
  ]);
  const name = project.rows[0]?.name;
  if (name === undefined) {
    return null;
  }
  // octet_length reads a stored value's size without fetching it.
  const pages = await db.query<{ id: string; name: string; bytes: number }>(
    `select p.id, p.name, coalesce(octet_length(d.data), 0) as bytes
     from pages p left join documents d on d.name = 'page:' || p.id
     where p.project_id = $1 and ($2::uuid is null or p.id = $2)
     order by p.position`,
    [projectId, pageId ?? null],
  );
  if (pages.rows.length === 0) {
    return null;
  }
  const assets = icons
    ? await db.query<{ id: string; name: string; mime: AssetMime; bytes: number }>(
        `select id, name, mime, octet_length(data) as bytes from assets
         where project_id = $1 order by created_at, id`,
        [projectId],
      )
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
  const components = await db.query<{ id: string; name: string; bytes: number; deleted: boolean }>(
    `select c.id, c.name, coalesce(octet_length(d.data), 0) as bytes,
       c.deleted_at is not null as deleted
     from components c left join documents d on d.name = 'component:' || c.id
     where c.project_id = $1 order by c.created_at, c.id`,
    [projectId],
  );
  return {
    name,
    pages: pages.rows,
    assets: assets.rows,
    presets: presets.rows,
    colors: colors.rows.map((row) => row.color),
    ...(components.rows.length && { components: components.rows }),
  };
}

const asBytes = (data: Buffer): Uint8Array =>
  new Uint8Array(data.buffer, data.byteOffset, data.byteLength);

// ExportSource.page: a page's stored document, when it is at most `room`
// bytes, in slices of at most `sliceBytes`; resolves with its size (0: none)
// in the snapshot it is read from — over `room`, nothing of it is read. A
// small one (most are) comes whole with its size in one query; a bigger one
// is sized again and read slice by slice in a read-only repeatable-read
// transaction, so a store in between can neither mix two versions nor slip
// a bigger one past `room`.
export async function readPageDocument(
  pool: Pool,
  pageId: string,
  room: number,
  each: (slice: Uint8Array, size: number) => Promise<void>,
  sliceBytes = EXPORT_SLICE_BYTES,
  documentKind: "page" | "component" = "page",
): Promise<number> {
  const name = `${documentKind}:${pageId}`;
  const whole = await pool.query<{ size: number | null; data: Buffer | null }>(
    `select octet_length(data) as size,
       case when octet_length(data) <= least($2::bigint, $3::bigint) then data end as data
     from documents where name = $1`,
    [name, sliceBytes, room],
  );
  const first = whole.rows[0];
  const firstSize = first?.size ?? 0;
  if (firstSize === 0 || firstSize > room) {
    return firstSize;
  }
  if (first?.data) {
    await each(asBytes(first.data), firstSize);
    return firstSize;
  }
  return withTransaction(pool, async (client) => {
    await client.query("set transaction isolation level repeatable read, read only");
    const sized = await client.query<{ size: number | null }>(
      "select octet_length(data) as size from documents where name = $1",
      [name],
    );
    const size = sized.rows[0]?.size ?? 0;
    if (size > room) {
      return size;
    }
    for (let at = 0; at < size; at += sliceBytes) {
      const slice = await client.query<{ data: Buffer | null }>(
        "select substring(data from $2 for $3) as data from documents where name = $1",
        [name, at + 1, sliceBytes],
      );
      const data = slice.rows[0]?.data;
      if (!data) throw new Error(`${name} vanished while it was read`);
      await each(asBytes(data), size);
    }
    return size;
  });
}

// ExportSource.assets: these icons' files (those still in the project) and
// their stored size together, in one query (one snapshot); when that is
// over `room`, none of the files is fetched.
export async function readAssets(
  db: Db,
  projectId: string,
  ids: readonly string[],
  room: number,
): Promise<{ bytes: number; files: Map<string, Uint8Array> }> {
  const { rows } = await db.query<{ id: string; size: number; data: Buffer | null }>(
    `select id, size, case when sum(size) over () <= $3::bigint then data end as data
     from (select id, octet_length(data) as size, data from assets
           where project_id = $1 and id = any($2::uuid[])) batch`,
    [projectId, ids, room],
  );
  const bytes = rows.reduce((sum, row) => sum + row.size, 0);
  const files = new Map<string, Uint8Array>();
  if (bytes <= room) {
    for (const row of rows) {
      if (row.data) files.set(row.id, asBytes(row.data));
    }
  }
  return { bytes, files };
}
