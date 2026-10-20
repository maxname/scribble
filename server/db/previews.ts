import type { Pool } from "pg";
import { PREVIEW_VERSION } from "../../shared/preview.ts";
import { statePreview } from "../preview.ts";

// Pages whose stored thumbnail is missing or older than PREVIEW_VERSION
// (computed before previews existed, before they listed frames or carried a
// version, or before the latest page schema step), by a condition on
// `p.preview` (the version as a number; anything else counts as none).
const STALE = `(p.preview is null or p.preview -> 'frames' is null
  or case when jsonb_typeof(p.preview -> 'version') = 'number'
     then (p.preview ->> 'version')::numeric else 0 end < $1)`;

// Computes those thumbnails again from their saved documents, read converted
// (statePreview), a batch of ids at a time and one document at a time, in
// id order (each page is visited once). Run in the background when the
// server starts (index.ts): open pages store theirs as they go anyway, and a
// thumbnail stored meanwhile at the current version is not overwritten.
export async function backfillPreviews(pool: Pool, batch = 200): Promise<number> {
  let total = 0;
  let after = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const { rows } = await pool.query<{ id: string }>(
      `select p.id from pages p
       where ${STALE} and p.id > $2
         and exists (select 1 from documents d where d.name = 'page:' || p.id)
       order by p.id
       limit $3`,
      [PREVIEW_VERSION, after, batch],
    );
    for (const { id } of rows) {
      const stored = await pool.query<{ data: Buffer }>(
        "select data from documents where name = $1",
        [`page:${id}`],
      );
      const data = stored.rows[0]?.data;
      if (!data) continue;
      let preview: unknown = { aspect: 1, shapes: [], frames: [], version: PREVIEW_VERSION };
      try {
        preview = statePreview(data);
      } catch {
        // An undecodable document gets an empty thumbnail.
      }
      const updated = await pool.query(
        `update pages p set preview = $2::jsonb where p.id = $3 and ${STALE}`,
        [PREVIEW_VERSION, JSON.stringify(preview), id],
      );
      total += updated.rowCount ?? 0;
    }
    const last = rows.at(-1);
    if (!last || rows.length < batch) return total;
    after = last.id;
  }
}
