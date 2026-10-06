-- A page is an infinite canvas. Its content lives in the Yjs document `page:<id>`
-- (table `documents`), which has no foreign key: the store deletes it together
-- with the page.
create table pages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  position integer not null check (position >= 0),
  created_by text not null references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Deferred so a reorder can rewrite all positions in one transaction.
  constraint pages_project_position_key unique (project_id, position) deferrable initially deferred
);

-- Component registry: metadata only. The master content lives in the Yjs
-- document `component:<id>`. Soft-deleted so existing instances keep resolving.
create table components (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  created_by text not null references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index components_project_idx on components (project_id);
