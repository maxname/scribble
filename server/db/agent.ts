import type { Pool } from "pg";
import type { ConversationOutcome } from "../../shared/agent-history.ts";
import { type Db, withTransaction } from "./tx.ts";

// Conversations with the agent: the project's, seen by every member; the
// author (user_id) started it and alone deletes it.

export type { ConversationOutcome };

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
  // Bumped by every save; a save names the one it is based on.
  revision: number;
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
  const { rows } = await db.query<SummaryRow & { content: unknown[]; revision: number }>(
    `select ${SUMMARY}, c.messages as content, c.revision from ${FROM}
      where c.id = $1 and c.project_id = $2`,
    [id, projectId],
  );
  const row = rows[0];
  return row ? { ...toSummary(row), content: row.content, revision: row.revision } : null;
}

// A conversation as stored, for a save to merge into.
export interface StoredConversation {
  title: string;
  messages: unknown[];
  revision: number;
}

// What a save stores.
export interface ConversationChange {
  title: string;
  messages: unknown[];
  outcome: ConversationOutcome;
  edits: number;
}

export type SaveConversationResult =
  | { status: "saved"; revision: number }
  // Stored meanwhile at `revision` (another member, another tab).
  | { status: "conflict"; revision: number }
  // The id belongs to another project.
  | { status: "missing" };

// Creates a conversation (its author: `userId`, on `pageId`; revision 0
// expected) or changes one of the same project — any member continues it —
// when the save is based on its current revision: `change` gets what is
// stored (null for a new one) and says what to store, all under the row's
// lock. Keeps the project's newest MAX_CONVERSATIONS.
export async function saveConversation(
  pool: Pool,
  input: { id: string; projectId: string; pageId: string; userId: string; revision: number },
  change: (stored: StoredConversation | null) => ConversationChange,
): Promise<SaveConversationResult> {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query<StoredConversation & { project_id: string }>(
      `select project_id, title, messages, revision from agent_conversations
        where id = $1 for update`,
      [input.id],
    );
    const stored = rows[0];
    if (stored && stored.project_id !== input.projectId) return { status: "missing" } as const;
    const revision = stored?.revision ?? 0;
    if (input.revision !== revision) return { status: "conflict", revision } as const;
    const next = change(stored ? { ...stored } : null);
    const values = [input.id, next.title, JSON.stringify(next.messages), next.outcome, next.edits];
    if (stored) {
      await client.query(
        `update agent_conversations
            set title = $2, messages = $3::jsonb, outcome = $4, edit_count = $5,
                revision = revision + 1, updated_at = now()
          where id = $1`,
        values,
      );
    } else {
      const { rowCount } = await client.query(
        `insert into agent_conversations
           (id, title, messages, outcome, edit_count, project_id, page_id, user_id, revision)
         values ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, 1)
         on conflict (id) do nothing`,
        [...values, input.projectId, input.pageId, input.userId],
      );
      // Created by another save meanwhile.
      if (rowCount !== 1) {
        const { rows: raced } = await client.query<{ project_id: string; revision: number }>(
          "select project_id, revision from agent_conversations where id = $1",
          [input.id],
        );
        const other = raced[0];
        return other && other.project_id === input.projectId
          ? ({ status: "conflict", revision: other.revision } as const)
          : ({ status: "missing" } as const);
      }
    }
    await client.query(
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
    return { status: "saved", revision: revision + 1 } as const;
  });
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
