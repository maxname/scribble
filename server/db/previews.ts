import type { Pool } from "pg";
import { statePreview } from "../preview.ts";

// Thumbnails for pages stored before previews existed or before they listed
// frames (or by an older server): computed from their saved documents, a
// batch at a time.
export async function backfillPreviews(pool: Pool, batch = 200): Promise<number> {
  let total = 0;
  for (;;) {
    const { rows } = await pool.query<{ id: string; data: Buffer }>(
      `select p.id, d.data from pages p
       join documents d on d.name = 'page:' || p.id
       where p.preview is null or p.preview -> 'frames' is null
       limit $1`,
      [batch],
    );
    for (const row of rows) {
      let preview: unknown = { aspect: 1, shapes: [], frames: [] };
      try {
        preview = statePreview(row.data);
      } catch {
        // An undecodable document gets an empty thumbnail.
      }
      await pool.query("update pages set preview = $2::jsonb where id = $1", [
        row.id,
        JSON.stringify(preview),
      ]);
    }
    total += rows.length;
    if (rows.length < batch) {
      return total;
    }
  }
}
