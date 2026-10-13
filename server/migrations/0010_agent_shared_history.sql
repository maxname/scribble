-- The agent's conversations become the project's: every member sees them
-- (user_id stays the author, who alone deletes one). The list shows each
-- conversation's outcome without reading its messages.
alter table agent_conversations
  add column outcome text not null default 'answer'
    check (outcome in ('answer', 'edits', 'rolledback')),
  add column edit_count integer not null default 0 check (edit_count >= 0);

create index agent_conversations_project_idx
  on agent_conversations (project_id, updated_at desc);
