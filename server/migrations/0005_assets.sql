-- Images (PNG / SVG icons) uploaded to a project's library, shown inside
-- canvas shapes. Shapes reference them by id; the bytes live here (icons are
-- small: the API caps them). Validated by the API (server/assets.ts).
create table assets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  mime text not null check (mime in ('image/png', 'image/svg+xml')),
  data bytea not null,
  size integer not null check (size > 0),
  created_by text not null references users (id),
  created_at timestamptz not null default now()
);

create index assets_project_idx on assets (project_id, created_at);
