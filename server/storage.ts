import type { Pool } from "pg";

export interface DocumentStore {
  init(): Promise<void>;
  fetch(name: string): Promise<Uint8Array | null>;
  store(name: string, state: Uint8Array): Promise<void>;
}

// One row per Yjs document; `data` holds the full encoded document state.
export function createDocumentStore(pool: Pick<Pool, "query">): DocumentStore {
  return {
    async init() {
      await pool.query(
        `create table if not exists documents (
           name text primary key,
           data bytea not null,
           updated_at timestamptz not null default now()
         )`,
      );
    },

    async fetch(name) {
      const { rows } = await pool.query<{ data: Buffer }>(
        "select data from documents where name = $1",
        [name],
      );
      return rows[0]?.data ?? null;
    },

    async store(name, state) {
      await pool.query(
        `insert into documents (name, data) values ($1, $2)
         on conflict (name) do update set data = excluded.data, updated_at = now()`,
        [name, state],
      );
    },
  };
}
