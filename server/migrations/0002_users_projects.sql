-- Users are keyed by the Keycloak `sub` and filled on the first authenticated request.
create table users (
  id text primary key,
  name text not null,
  email text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

-- Invites look users up by email, case-insensitively.
create unique index users_email_lower_key on users (lower(email));

create type project_role as enum ('owner', 'editor', 'viewer');

create table projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  created_by text not null references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Permissions are per project. "A project always has at least one owner" is
-- enforced by the application inside a transaction (see checkMemberChange).
create table project_members (
  project_id uuid not null references projects (id) on delete cascade,
  user_id text not null references users (id),
  role project_role not null,
  added_by text references users (id),
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

create index project_members_user_idx on project_members (user_id);
create index project_members_owner_idx on project_members (project_id) where role = 'owner';
