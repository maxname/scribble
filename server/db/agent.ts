import type { Db } from "./tx.ts";

// Conversations with the agent: the project's, seen by every member; the
// author (user_id) started it and alone deletes it.

export type ConversationOutcome = "answer" | "edits" | "rolledback";

export interface ConversationSummary {
  id: string;
  title: string;
  author: { id: string; name: string };
  pageId: string;
  pageName: string;
  messages: number;
  outcome: ConversationOutcome;
  edits: number;
  updatedAt: string;
}

export interface ConversationRecord extends ConversationSummary {
  content: unknown[];
}

// Older conversations beyond this many (per project) are dropped.
export const MAX_CONVERSATIONS = 500;
// One list holds at most this many.
const LIST_LIMIT = 200;

interface SummaryRow {
  id: string;
  title: string;
  user_id: string;
  user_name: string;
  page_id: string;
  page_name: string;
  messages: number;
  outcome: ConversationOutcome;
  edit_count: number;
  updated_at: Date;
}

const toSummary = (row: SummaryRow): ConversationSummary => ({
  id: row.id,
  title: row.title,
  author: { id: row.user_id, name: row.user_name },
  pageId: row.page_id,
  pageName: row.page_name,
  messages: row.messages,
  outcome: row.outcome,
  edits: row.edit_count,
  updatedAt: row.updated_at.toISOString(),
});

const SUMMARY = `c.id, c.title, c.user_id, u.name as user_name, c.page_id, p.name as page_name,
  jsonb_array_length(c.messages) as messages, c.outcome, c.edit_count, c.updated_at`;
const FROM = `agent_conversations c
  join users u on u.id = c.user_id
  join pages p on p.id = c.page_id`;

export interface ConversationFilter {
  pageId?: string;
  userId?: string;
  // Words in the title or the messages.
  query?: string;
}

export async function listConversations(
  db: Db,
  projectId: string,
  filter: ConversationFilter = {},
): Promise<ConversationSummary[]> {
  const where = ["c.project_id = $1"];
  const params: unknown[] = [projectId];
  if (filter.pageId) {
    params.push(filter.pageId);
    where.push(`c.page_id = $${params.length}`);
  }
  if (filter.userId) {
    params.push(filter.userId);
    where.push(`c.user_id = $${params.length}`);
  }
  if (filter.query?.trim()) {
    params.push(`%${filter.query.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    where.push(`(c.title ilike $${params.length} or c.messages::text ilike $${params.length})`);
  }
  params.push(LIST_LIMIT);
  const { rows } = await db.query<SummaryRow>(
    `select ${SUMMARY} from ${FROM}
      where ${where.join(" and ")}
      order by c.updated_at desc, c.id
      limit $${params.length}`,
    params,
  );
  return rows.map(toSummary);
}

export async function getConversation(
  db: Db,
  projectId: string,
  id: string,
): Promise<ConversationRecord | null> {
  const { rows } = await db.query<SummaryRow & { content: unknown[] }>(
    `select ${SUMMARY}, c.messages as content from ${FROM}
      where c.id = $1 and c.project_id = $2`,
    [id, projectId],
  );
  const row = rows[0];
  return row ? { ...toSummary(row), content: row.content } : null;
}

// Creates a conversation (its author: `userId`, on `pageId`) or replaces the
// messages of one in the same project — any member continues it; false when
// the id belongs to another project. Keeps the newest MAX_CONVERSATIONS.
export async function saveConversation(
  db: Db,
  input: {
    id: string;
    projectId: string;
    pageId: string;
    userId: string;
    title: string;
    messages: unknown[];
    outcome: ConversationOutcome;
    edits: number;
  },
): Promise<boolean> {
  const { rowCount } = await db.query(
    `insert into agent_conversations
       (id, project_id, page_id, user_id, title, messages, outcome, edit_count)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
     on conflict (id) do update
       set title = excluded.title, messages = excluded.messages, outcome = excluded.outcome,
           edit_count = excluded.edit_count, updated_at = now()
       where agent_conversations.project_id = excluded.project_id`,
    [
      input.id,
      input.projectId,
      input.pageId,
      input.userId,
      input.title,
      JSON.stringify(input.messages),
      input.outcome,
      input.edits,
    ],
  );
  if (rowCount !== 1) return false;
  await db.query(
    `delete from agent_conversations
      where project_id = $1
        and id not in (
          select id from agent_conversations
           where project_id = $1
           order by updated_at desc, id
           limit $2
        )`,
    [input.projectId, MAX_CONVERSATIONS],
  );
  return true;
}

// Only its author deletes a conversation.
export async function deleteConversation(
  db: Db,
  projectId: string,
  userId: string,
  id: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    "delete from agent_conversations where id = $1 and project_id = $2 and user_id = $3",
    [id, projectId, userId],
  );
  return rowCount === 1;
}
