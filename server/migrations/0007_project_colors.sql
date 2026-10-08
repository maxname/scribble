-- Colours saved in a project («Цвета проекта» in the colour picker), shared
-- by its members: #rrggbb, or #rrggbbaa with transparency.
create table project_colors (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  color text not null check (color ~ '^#[0-9a-f]{6}([0-9a-f]{2})?$'),
  created_by text not null references users (id),
  created_at timestamptz not null default now(),
  unique (project_id, color)
);

create index project_colors_project_idx on project_colors (project_id, created_at);
