import type { Pool } from "pg";
import { parseDocumentName } from "./documents.ts";

export interface DocumentStore {
  fetch(name: string): Promise<Uint8Array | null>;
  store(name: string, state: Uint8Array): Promise<void>;
}

// One row per Yjs document; `data` holds the full encoded document state.
// The table is created by migrations (server/migrations).
export function createDocumentStore(pool: Pick<Pool, "query">): DocumentStore {
  return {
    async fetch(name) {
      const { rows } = await pool.query<{ data: Buffer }>(
        "select data from documents where name = $1",
        [name],
      );
      return rows[0]?.data ?? null;
    },

    // Persists only documents whose page/component still exists: Hocuspocus
    // stores debounced, so a write can arrive after the page was deleted and
    // must not resurrect its row.
    async store(name, state) {
      const ref = parseDocumentName(name);
      if (!ref) {
        return;
      }
      const parent = ref.kind === "page" ? "pages" : "components";
      await pool.query(
        `insert into documents (name, data)
         select $1, $2 where exists (select 1 from ${parent} where id = $3)
         on conflict (name) do update set data = excluded.data, updated_at = now()`,
        [name, state, ref.id],
      );
    },
  };
}
