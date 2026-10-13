import type { Db } from "./tx.ts";

// Conversations with the agent (each user's own, per page).

export interface ConversationSummary {
  id: string;
  title: string;
  messages: number;
  updatedAt: string;
}

export interface ConversationRecord extends ConversationSummary {
  content: unknown[];
}

// Older conversations beyond this many (per user and page) are dropped.
export const MAX_CONVERSATIONS = 50;

interface SummaryRow {
  id: string;
  title: string;
  messages: number;
  updated_at: Date;
}

const toSummary = (row: SummaryRow): ConversationSummary => ({
  id: row.id,
  title: row.title,
  messages: row.messages,
  updatedAt: row.updated_at.toISOString(),
});

export async function listConversations(
  db: Db,
  pageId: string,
  userId: string,
): Promise<ConversationSummary[]> {
  const { rows } = await db.query<SummaryRow>(
    `select id, title, jsonb_array_length(messages) as messages, updated_at
       from agent_conversations
      where page_id = $1 and user_id = $2
      order by updated_at desc, id
      limit $3`,
    [pageId, userId, MAX_CONVERSATIONS],
  );
  return rows.map(toSummary);
}

export async function getConversation(
  db: Db,
  pageId: string,
  userId: string,
  id: string,
): Promise<ConversationRecord | null> {
  const { rows } = await db.query<SummaryRow & { content: unknown[] }>(
    `select id, title, jsonb_array_length(messages) as messages, updated_at, messages as content
       from agent_conversations
      where id = $1 and page_id = $2 and user_id = $3`,
    [id, pageId, userId],
  );
  const row = rows[0];
  return row ? { ...toSummary(row), content: row.content } : null;
}

// Creates or replaces a conversation; false when the id belongs to someone
// else's conversation (or another page). Keeps the newest MAX_CONVERSATIONS.
export async function saveConversation(
  db: Db,
  input: {
    id: string;
    projectId: string;
    pageId: string;
    userId: string;
    title: string;
    messages: unknown[];
  },
): Promise<boolean> {
  const { rowCount } = await db.query(
    `insert into agent_conversations (id, project_id, page_id, user_id, title, messages)
     values ($1, $2, $3, $4, $5, $6::jsonb)
     on conflict (id) do update
       set title = excluded.title, messages = excluded.messages, updated_at = now()
       where agent_conversations.user_id = excluded.user_id
         and agent_conversations.page_id = excluded.page_id`,
    [
      input.id,
      input.projectId,
      input.pageId,
      input.userId,
      input.title,
      JSON.stringify(input.messages),
    ],
  );
  if (rowCount !== 1) return false;
  await db.query(
    `delete from agent_conversations
      where page_id = $1 and user_id = $2
        and id not in (
          select id from agent_conversations
           where page_id = $1 and user_id = $2
           order by updated_at desc, id
           limit $3
        )`,
    [input.pageId, input.userId, MAX_CONVERSATIONS],
  );
  return true;
}

export async function deleteConversation(
  db: Db,
  pageId: string,
  userId: string,
  id: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    "delete from agent_conversations where id = $1 and page_id = $2 and user_id = $3",
    [id, pageId, userId],
  );
  return rowCount === 1;
}
