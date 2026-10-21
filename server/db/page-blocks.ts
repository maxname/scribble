import type { Pool } from "pg";
import {
  PAGE_BLOCKS_VERSION,
  type PageBlock,
  type ProjectPageBlocks,
} from "../../shared/page-blocks.ts";
import { stateBlocks } from "../preview.ts";
import type { Db } from "./tx.ts";

// Pages whose stored block index is missing or older than PAGE_BLOCKS_VERSION,
// by a condition on `p.blocks` (the version as a number; anything else
// counts as none).
const STALE = `(p.blocks is null
  or case when jsonb_typeof(p.blocks -> 'version') = 'number'
     then (p.blocks ->> 'version')::numeric else 0 end < $1)`;

// Computes those indexes again from the saved documents, read converted
// (stateBlocks), a batch of ids at a time and one document at a time, in id
// order (each page visited once). Run in the background when the server
// starts (index.ts), as `backfillPreviews` is: open pages store theirs as
// they go, and an index stored meanwhile at the current version stays.
export async function backfillPageBlocks(pool: Pool, batch = 200): Promise<number> {
  let total = 0;
  let after = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const { rows } = await pool.query<{ id: string }>(
      `select p.id from pages p
       where ${STALE} and p.id > $2
         and exists (select 1 from documents d where d.name = 'page:' || p.id)
       order by p.id
       limit $3`,
      [PAGE_BLOCKS_VERSION, after, batch],
    );
    for (const { id } of rows) {
      const stored = await pool.query<{ data: Buffer }>(
        "select data from documents where name = $1",
        [`page:${id}`],
      );
      const data = stored.rows[0]?.data;
      if (!data) continue;
      let blocks: unknown = { version: PAGE_BLOCKS_VERSION, blocks: [] };
      try {
        blocks = stateBlocks(data);
      } catch {
        // An undecodable document indexes nothing.
      }
      const updated = await pool.query(
        `update pages p set blocks = $2::jsonb where p.id = $3 and ${STALE}`,
        [PAGE_BLOCKS_VERSION, JSON.stringify(blocks), id],
      );
      total += updated.rowCount ?? 0;
    }
    const last = rows.at(-1);
    if (!last || rows.length < batch) return total;
    after = last.id;
  }
}

// Every page of a project with its indexed blocks, in the pages' order (a
// page not indexed yet has none).
export async function listProjectBlocks(db: Db, projectId: string): Promise<ProjectPageBlocks[]> {
  const { rows } = await db.query<{ id: string; name: string; blocks: unknown }>(
    `select id, name, blocks -> 'blocks' as blocks from pages
     where project_id = $1 order by position`,
    [projectId],
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    blocks: Array.isArray(row.blocks) ? (row.blocks as PageBlock[]) : [],
  }));
}
