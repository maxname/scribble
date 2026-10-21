import type { Pool } from "pg";
import {
  PAGE_DIAGRAMS_VERSION,
  type PageDiagram,
  type ProjectTemplate,
} from "../../shared/page-diagrams.ts";
import type { RawNode } from "../../shared/preview.ts";
import { stateDiagrams } from "../preview.ts";
import type { Db } from "./tx.ts";

// Pages whose stored diagram index is missing or older than
// PAGE_DIAGRAMS_VERSION (the version as a number; anything else counts as none).
const STALE = `(p.diagrams is null
  or case when jsonb_typeof(p.diagrams -> 'version') = 'number'
     then (p.diagrams ->> 'version')::numeric else 0 end < $1)`;

// Computes those indexes again from the saved documents, read converted, a
// batch of ids at a time and one document at a time, in id order. Run in the
// background when the server starts (index.ts), as `backfillPageBlocks` is:
// an index stored meanwhile at the current version stays.
export async function backfillPageDiagrams(pool: Pool, batch = 200): Promise<number> {
  let total = 0;
  let after = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const { rows } = await pool.query<{ id: string }>(
      `select p.id from pages p
       where ${STALE} and p.id > $2
         and exists (select 1 from documents d where d.name = 'page:' || p.id)
       order by p.id
       limit $3`,
      [PAGE_DIAGRAMS_VERSION, after, batch],
    );
    for (const { id } of rows) {
      const stored = await pool.query<{ data: Buffer }>(
        "select data from documents where name = $1",
        [`page:${id}`],
      );
      const data = stored.rows[0]?.data;
      if (!data) continue;
      let diagrams: unknown = { version: PAGE_DIAGRAMS_VERSION, diagrams: [] };
      try {
        diagrams = stateDiagrams(data);
      } catch {
        // An undecodable document indexes nothing.
      }
      const updated = await pool.query(
        `update pages p set diagrams = $2::jsonb where p.id = $3 and ${STALE}`,
        [PAGE_DIAGRAMS_VERSION, JSON.stringify(diagrams), id],
      );
      total += updated.rowCount ?? 0;
    }
    const last = rows.at(-1);
    if (!last || rows.length < batch) return total;
    after = last.id;
  }
}

// A page's stored entries (an index not computed yet, or malformed: none).
const ENTRIES = `(case when jsonb_typeof(p.diagrams -> 'diagrams') = 'array'
  then p.diagrams -> 'diagrams' else '[]'::jsonb end)`;

const isSummary = (value: unknown): value is PageDiagram =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as PageDiagram).id === "string" &&
  typeof (value as PageDiagram).kind === "string";

// Every page's diagrams as templates: pages in their order, each page's in
// stored (z-) order; summaries only (the nodes stay in the database).
export async function listProjectTemplates(db: Db, projectId: string): Promise<ProjectTemplate[]> {
  const { rows } = await db.query<{ page: string; page_name: string; entry: unknown }>(
    `select p.id as page, p.name as page_name, e.d - 'node' as entry
     from pages p, jsonb_array_elements(${ENTRIES}) with ordinality as e(d, o)
     where p.project_id = $1
     order by p.position, p.id, e.o`,
    [projectId],
  );
  return rows.flatMap(({ page, page_name, entry }) =>
    isSummary(entry)
      ? [
          {
            id: entry.id,
            kind: entry.kind,
            name: entry.name,
            count: entry.count,
            frame: entry.frame,
            page,
            pageName: page_name,
          },
        ]
      : [],
  );
}

// One template's node: diagram `id` of page `pageId` of that project; null
// when the project has no such page or the page no such diagram.
export async function getProjectTemplate(
  db: Db,
  projectId: string,
  pageId: string,
  id: string,
): Promise<RawNode | null> {
  const { rows } = await db.query<{ node: unknown }>(
    `select e.d -> 'node' as node
     from pages p, jsonb_array_elements(${ENTRIES}) as e(d)
     where p.id = $1 and p.project_id = $2 and e.d ->> 'id' = $3
     limit 1`,
    [pageId, projectId, id],
  );
  const node = rows[0]?.node;
  return typeof node === "object" && node !== null && !Array.isArray(node)
    ? (node as RawNode)
    : null;
}
