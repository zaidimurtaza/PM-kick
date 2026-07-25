import { dbOne, dbQuery } from "./query";

/**
 * Agent chat persistence. Conversations are private to the user who had them —
 * every query is scoped by BOTH organization and user id, so a workspace admin
 * cannot read someone else's threads through this service.
 */

/** Row shape returned to the history sidebar. */
export interface AgentConversation {
  id: string;
  title: string;
  model: string | null;
  totalTokens: number;
  createdAt: string;
  updatedAt: string;
}

/** One persisted turn. `parts` is the AI SDK UIMessage parts array. */
export interface AgentStoredMessage {
  id: string;
  role: "user" | "assistant" | "system";
  parts: unknown[];
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

function mapConversation(r: Record<string, unknown>): AgentConversation {
  return {
    id: r.id as string,
    title: r.title as string,
    model: (r.model as string | null) ?? null,
    totalTokens: Number(r.total_tokens ?? 0),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

/**
 * Lists a user's conversations, newest first.
 * @param {string} orgId - Tenant
 * @param {string} userId - Owner
 * @param {number} [limit] - Row ceiling
 * @returns {Promise<AgentConversation[]>} Threads
 */
export async function listConversations(orgId: string, userId: string, limit = 60): Promise<AgentConversation[]> {
  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT id, title, model, total_tokens, created_at, updated_at
     FROM agent_conversations
     WHERE organization_id = $1 AND user_id = $2
     ORDER BY updated_at DESC
     LIMIT ${Math.min(Math.max(limit, 1), 200)}`,
    [orgId, userId],
  );
  return rows.map(mapConversation);
}

/**
 * Fetches one conversation, or null when it does not belong to this user.
 */
export async function getConversation(id: string, orgId: string, userId: string): Promise<AgentConversation | null> {
  const row = await dbOne<Record<string, unknown>>(
    `SELECT id, title, model, total_tokens, created_at, updated_at
     FROM agent_conversations WHERE id = $1 AND organization_id = $2 AND user_id = $3`,
    [id, orgId, userId],
  );
  return row ? mapConversation(row) : null;
}

/**
 * Creates a thread.
 * @param {string} orgId - Tenant
 * @param {string} userId - Owner
 * @param {string} title - Initial title
 * @param {string|null} [model] - Model in use
 * @returns {Promise<AgentConversation>} Created thread
 */
export async function createConversation(orgId: string, userId: string, title: string, model?: string | null): Promise<AgentConversation> {
  const row = await dbOne<Record<string, unknown>>(
    `INSERT INTO agent_conversations (organization_id, user_id, title, model)
     VALUES ($1, $2, $3, $4)
     RETURNING id, title, model, total_tokens, created_at, updated_at`,
    [orgId, userId, title.slice(0, 200), model ?? null],
  );
  if (!row) throw new Error("Failed to create conversation");
  return mapConversation(row);
}

/**
 * Renames a thread and/or records the model and token spend. Ownership is part
 * of the WHERE clause, so a mismatched user silently updates nothing.
 * @returns {Promise<boolean>} Whether a row was updated
 */
export async function updateConversation(id: string, orgId: string, userId: string, updates: {
  title?: string; model?: string | null; addTokens?: number;
}): Promise<boolean> {
  const rows = await dbQuery(
    `UPDATE agent_conversations SET
       title = COALESCE($4, title),
       model = COALESCE($5, model),
       total_tokens = total_tokens + $6,
       updated_at = NOW()
     WHERE id = $1 AND organization_id = $2 AND user_id = $3
     RETURNING id`,
    [id, orgId, userId, updates.title?.slice(0, 200) ?? null, updates.model ?? null, updates.addTokens ?? 0],
  );
  return rows.length > 0;
}

/**
 * Deletes a thread and its messages (cascade).
 * @returns {Promise<boolean>} Whether a row was deleted
 */
export async function deleteConversation(id: string, orgId: string, userId: string): Promise<boolean> {
  const rows = await dbQuery(
    "DELETE FROM agent_conversations WHERE id = $1 AND organization_id = $2 AND user_id = $3 RETURNING id",
    [id, orgId, userId],
  );
  return rows.length > 0;
}

/**
 * Loads a thread's messages in order. Returns [] for a thread the user does not
 * own, so callers cannot distinguish "empty" from "not yours".
 */
export async function listMessages(conversationId: string, orgId: string, userId: string): Promise<AgentStoredMessage[]> {
  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT m.id, m.role, m.parts, m.metadata, m.created_at
     FROM agent_messages m
     JOIN agent_conversations c ON c.id = m.conversation_id
     WHERE m.conversation_id = $1 AND m.organization_id = $2 AND c.user_id = $3
     ORDER BY m.created_at, m.id`,
    [conversationId, orgId, userId],
  );
  return rows.map(r => ({
    id: r.id as string,
    role: r.role as AgentStoredMessage["role"],
    parts: (r.parts as unknown[]) ?? [],
    metadata: (r.metadata as Record<string, unknown> | null) ?? null,
    createdAt: String(r.created_at),
  }));
}

/**
 * Appends a message. `id` is supplied by the caller so the persisted row keeps
 * the same identity the client already rendered.
 */
export async function appendMessage(input: {
  id?: string;
  conversationId: string;
  orgId: string;
  role: AgentStoredMessage["role"];
  parts: unknown;
  metadata?: unknown;
}): Promise<void> {
  await dbQuery(
    `INSERT INTO agent_messages (id, conversation_id, organization_id, role, parts, metadata)
     VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, $3, $4, $5::jsonb, $6::jsonb)
     ON CONFLICT (id) DO UPDATE SET parts = EXCLUDED.parts, metadata = EXCLUDED.metadata`,
    [
      input.id && /^[0-9a-f-]{36}$/i.test(input.id) ? input.id : null,
      input.conversationId, input.orgId, input.role,
      JSON.stringify(input.parts ?? []),
      input.metadata ? JSON.stringify(input.metadata) : null,
    ],
  );
}

/**
 * Derives a thread title from the first user message. Titles are cosmetic, so
 * this trims rather than truncating mid-word where it can.
 * @param {string} text - First message text
 * @returns {string} Title
 */
export function deriveTitle(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "New chat";
  if (clean.length <= 48) return clean;
  const cut = clean.slice(0, 48);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 24 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}
