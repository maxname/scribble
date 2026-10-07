-- Style presets saved by project members (stroke/fill/... of a canvas node),
-- shared by everyone in the project. `style` is validated by the API
-- (nodeStyleSchema) and parsed defensively by the client.
create table style_presets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  style jsonb not null check (jsonb_typeof(style) = 'object'),
  created_by text not null references users (id),
  created_at timestamptz not null default now()
);

create index style_presets_project_idx on style_presets (project_id, created_at);
