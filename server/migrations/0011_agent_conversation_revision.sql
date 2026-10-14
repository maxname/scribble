-- Any member continues a conversation, so saves carry the revision they are
-- based on and another one stored meanwhile is a conflict (the client merges
-- and saves again). Conversations stored so far are revision 1: a save that
-- expects a new one (revision 0) conflicts with them.
alter table agent_conversations
  add column revision integer not null default 1 check (revision >= 1);
