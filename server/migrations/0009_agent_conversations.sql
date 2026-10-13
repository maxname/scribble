-- Conversations with the editor's agent: each user's own, per page. The
-- messages (with attached files' text and the agent's proposals) are kept as
-- the client sends them; the API validates their shape and size.
create table agent_conversations (
  id uuid primary key,
  project_id uuid not null references projects (id) on delete cascade,
  page_id uuid not null references pages (id) on delete cascade,
  user_id text not null references users (id) on delete cascade,
  title text not null default '',
  messages jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index agent_conversations_owner_idx
  on agent_conversations (page_id, user_id, updated_at desc);
