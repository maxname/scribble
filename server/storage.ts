import type { Pool } from "pg";
import type { StoredPageBlocks } from "../shared/page-blocks.ts";
import type { StoredPageDiagrams } from "../shared/page-diagrams.ts";
import type { PagePreview, RawNode } from "../shared/preview.ts";
import { saveComponentMaster } from "./db/components.ts";
import { parseDocumentName } from "./documents.ts";

export interface DocumentStore {
  fetch(name: string): Promise<Uint8Array | null>;
  // `preview`: a page's thumbnail, saved with it (pages only); `derived`: a
  // page's referable blocks (shared/page-blocks.ts) and diagrams
  // (shared/page-diagrams.ts), or a component's master block
  // (component-master.ts), likewise.
  store(
    name: string,
    state: Uint8Array,
    preview?: PagePreview | null,
    derived?: {
      blocks?: StoredPageBlocks;
      diagrams?: StoredPageDiagrams;
      master?: RawNode | null;
    },
  ): Promise<void>;
}

// One row per Yjs document; `data` holds the full encoded document state.
// The table is created by migrations (server/migrations).
export function createDocumentStore(pool: Pick<Pool, "query">): DocumentStore {
  return {
    async fetch(name) {
      if (parseDocumentName(name)?.kind === "project") {
        return null; // presence only
      }
      const { rows } = await pool.query<{ data: Buffer }>(
        "select data from documents where name = $1",
        [name],
      );
      return rows[0]?.data ?? null;
    },

    // Persists only documents whose page/component still exists: Hocuspocus
    // stores debounced, so a write can arrive after the page was deleted and
    // must not resurrect its row.
    async store(name, state, preview, derived) {
      const ref = parseDocumentName(name);
      if (!ref || ref.kind === "project") {
        return;
      }
      const parent = ref.kind === "page" ? "pages" : "components";
      await pool.query(
        `insert into documents (name, data)
         select $1, $2 where exists (select 1 from ${parent} where id = $3)
         on conflict (name) do update set data = excluded.data, updated_at = now()`,
        [name, state, ref.id],
      );
      if (ref.kind === "page" && preview !== undefined) {
        // JSON null (not SQL null) marks "computed, nothing to show".
        await pool.query("update pages set preview = $2::jsonb where id = $1", [
          ref.id,
          JSON.stringify(preview),
        ]);
      }
      if (ref.kind === "page" && derived?.blocks !== undefined) {
        await pool.query("update pages set blocks = $2::jsonb where id = $1", [
          ref.id,
          JSON.stringify(derived.blocks),
        ]);
      }
      if (ref.kind === "page" && derived?.diagrams !== undefined) {
        await pool.query("update pages set diagrams = $2::jsonb where id = $1", [
          ref.id,
          JSON.stringify(derived.diagrams),
        ]);
      }
      if (ref.kind === "component" && derived?.master !== undefined) {
        await saveComponentMaster(pool, ref.id, derived.master);
      }
    },
  };
}
