-- Yjs document states, one row per document name. `if not exists` adopts
-- databases that were created before migrations existed.
create table if not exists documents (
  name text primary key,
  data bytea not null,
  updated_at timestamptz not null default now()
);

-- The demo "shared note" is retired; documents are now `page:<uuid>` / `component:<uuid>`.
delete from documents where name = 'shared-note';
