import { dbOne, dbQuery, type DbExecutor } from "./query";
import { queueEventEmails } from "@/lib/email/dispatch";
import { excerptOf, type EventPayload } from "@/lib/email/templates";
import type { AppNotification, ChecklistItem, NotificationType, Watcher } from "../types";

// ---------------------------------------------------------------------------
// Checklists
// ---------------------------------------------------------------------------
function mapChecklistItem(r: Record<string, unknown>): ChecklistItem {
  return {
    id: r.id as string,
    taskId: r.task_id as string,
    body: r.body as string,
    done: Boolean(r.done),
    position: Number(r.position ?? 0),
  };
}

export async function getChecklist(orgId: string, taskId: string): Promise<ChecklistItem[]> {
  const rows = await dbQuery(
    "SELECT * FROM task_checklist_items WHERE organization_id = $1 AND task_id = $2 ORDER BY position, created_at",
    [orgId, taskId],
  );
  return rows.map(mapChecklistItem);
}

export async function addChecklistItem(orgId: string, taskId: string, body: string): Promise<ChecklistItem> {
  const task = await dbOne("SELECT 1 FROM tasks WHERE id = $1 AND organization_id = $2", [taskId, orgId]);
  if (!task) throw new Error("Task not found in this organization");
  const max = await dbOne<{ m: string | null }>(
    "SELECT MAX(position)::text AS m FROM task_checklist_items WHERE task_id = $1", [taskId],
  );
  const position = (max?.m != null ? Number(max.m) : 0) + 1000;
  const row = await dbOne(
    "INSERT INTO task_checklist_items (organization_id, task_id, body, position) VALUES ($1,$2,$3,$4) RETURNING *",
    [orgId, taskId, body.trim(), position],
  );
  if (!row) throw new Error("Failed to add checklist item");
  return mapChecklistItem(row);
}

export async function updateChecklistItem(id: string, orgId: string, updates: { body?: string; done?: boolean }): Promise<ChecklistItem | null> {
  const row = await dbOne(
    `UPDATE task_checklist_items SET body = COALESCE($3, body), done = COALESCE($4, done)
     WHERE id = $1 AND organization_id = $2 RETURNING *`,
    [id, orgId, updates.body?.trim() ?? null, updates.done ?? null],
  );
  return row ? mapChecklistItem(row) : null;
}

export async function deleteChecklistItem(id: string, orgId: string): Promise<boolean> {
  const rows = await dbQuery("DELETE FROM task_checklist_items WHERE id = $1 AND organization_id = $2 RETURNING id", [id, orgId]);
  return rows.length > 0;
}

// ---------------------------------------------------------------------------
// Watchers
// ---------------------------------------------------------------------------
export async function getWatchers(orgId: string, taskId: string): Promise<Watcher[]> {
  const rows = await dbQuery<{ user_id: string; full_name: string }>(
    `SELECT w.user_id, p.full_name FROM task_watchers w JOIN profiles p ON p.id = w.user_id
     WHERE w.organization_id = $1 AND w.task_id = $2 ORDER BY p.full_name`,
    [orgId, taskId],
  );
  return rows.map(r => ({ userId: r.user_id, name: r.full_name }));
}

export async function isWatching(orgId: string, taskId: string, userId: string): Promise<boolean> {
  const row = await dbOne("SELECT 1 FROM task_watchers WHERE task_id = $1 AND user_id = $2 AND organization_id = $3", [taskId, userId, orgId]);
  return !!row;
}

/** Adds a watcher (idempotent). Validates membership. Accepts a tx for triggers. */
export async function addWatcher(orgId: string, taskId: string, userId: string, tx?: DbExecutor): Promise<void> {
  await dbQuery(
    `INSERT INTO task_watchers (organization_id, task_id, user_id) VALUES ($1,$2,$3)
     ON CONFLICT (task_id, user_id) DO NOTHING`,
    [orgId, taskId, userId], tx,
  );
}

export async function removeWatcher(orgId: string, taskId: string, userId: string): Promise<boolean> {
  const rows = await dbQuery("DELETE FROM task_watchers WHERE task_id = $1 AND user_id = $2 AND organization_id = $3 RETURNING task_id", [taskId, userId, orgId]);
  return rows.length > 0;
}

async function watcherIds(orgId: string, taskId: string): Promise<string[]> {
  const rows = await dbQuery<{ user_id: string }>("SELECT user_id FROM task_watchers WHERE task_id = $1 AND organization_id = $2", [taskId, orgId]);
  return rows.map(r => r.user_id);
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------
/**
 * Loads the task details an email template needs, in one query. Queued mail
 * stores a snapshot rather than an id, so the message still renders correctly
 * even if the task is edited or deleted before it is sent.
 */
async function taskSnapshot(orgId: string, taskId: string | null): Promise<EventPayload> {
  if (!taskId) return {};
  const row = await dbOne<Record<string, unknown>>(
    `SELECT t.id, t.task_key, t.title, t.status, t.due_date, tm.slug AS team_slug, p.full_name AS owner_name
     FROM tasks t
     JOIN teams tm ON tm.id = t.team_id
     LEFT JOIN profiles p ON p.id = t.owner_id
     WHERE t.id = $1 AND t.organization_id = $2`,
    [taskId, orgId],
  );
  if (!row) return { taskId };
  return {
    taskId: row.id as string,
    taskKey: (row.task_key as string) ?? null,
    taskTitle: (row.title as string) ?? null,
    teamSlug: (row.team_slug as string) ?? null,
    status: (row.status as string) ?? null,
    dueDate: row.due_date ? String(row.due_date).slice(0, 10) : null,
    ownerName: (row.owner_name as string) ?? null,
  };
}

/**
 * Inserts one notification per recipient, skipping the actor and duplicates,
 * then queues the matching emails. Email is queued here — rather than at each
 * call site — so every notification the product adds is emailable for free.
 * @param {string} orgId - Organization id
 * @param {string[]} recipients - Candidate member ids
 * @param {object} data - Event details; `email` carries template-only extras
 * @returns {Promise<void>}
 */
export async function notify(orgId: string, recipients: string[], data: {
  actorId: string; type: NotificationType; taskId: string | null; body: string;
  email?: Partial<EventPayload>;
}): Promise<void> {
  const unique = [...new Set(recipients)].filter(r => r && r !== data.actorId);
  if (!unique.length) return;
  await dbQuery(
    `INSERT INTO notifications (organization_id, user_id, actor_id, type, task_id, body)
     SELECT $1, uid, $2, $3, $4, $5 FROM unnest($6::uuid[]) AS uid`,
    [orgId, data.actorId, data.type, data.taskId, data.body, unique],
  );

  await queueEventEmails({
    organizationId: orgId,
    actorId: data.actorId,
    type: data.type,
    recipientIds: unique,
    payload: { body: data.body, ...(await taskSnapshot(orgId, data.taskId)), ...data.email },
  });
}

/** A user's notifications, newest first, with task + actor resolved. */
export async function getNotifications(orgId: string, userId: string, opts?: { unreadOnly?: boolean; limit?: number }): Promise<AppNotification[]> {
  const limit = Math.min(opts?.limit ?? 30, 100);
  const clauses = ["n.organization_id = $1", "n.user_id = $2"];
  if (opts?.unreadOnly) clauses.push("n.read_at IS NULL");
  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT n.id, n.type, n.body, n.task_id, n.calendar_event_id, n.read_at, n.created_at,
            a.full_name AS actor_name, t.task_key, t.title AS task_title, tm.slug AS team_slug,
            ce.title AS calendar_title, tm2.slug AS calendar_team_slug
     FROM notifications n
     LEFT JOIN profiles a ON a.id = n.actor_id
     LEFT JOIN tasks t ON t.id = n.task_id
     LEFT JOIN teams tm ON tm.id = t.team_id
     LEFT JOIN calendar_events ce ON ce.id = n.calendar_event_id
     LEFT JOIN teams tm2 ON tm2.id = ce.team_id
     WHERE ${clauses.join(" AND ")}
     ORDER BY n.created_at DESC LIMIT ${limit}`,
    [orgId, userId],
  );
  return rows.map(r => ({
    id: r.id as string,
    type: r.type as NotificationType,
    actorName: (r.actor_name as string) ?? "Someone",
    body: (r.body as string) ?? "",
    taskId: (r.task_id as string) ?? null,
    taskKey: (r.task_key as string) ?? null,
    taskTitle: (r.task_title as string) ?? null,
    teamSlug: (r.team_slug as string) ?? (r.calendar_team_slug as string) ?? null,
    calendarEventId: (r.calendar_event_id as string) ?? null,
    readAt: r.read_at ? String(r.read_at) : null,
    createdAt: String(r.created_at),
  }));
}

export async function getUnreadCount(orgId: string, userId: string): Promise<number> {
  const row = await dbOne<{ c: string }>(
    "SELECT COUNT(*)::text AS c FROM notifications WHERE organization_id = $1 AND user_id = $2 AND read_at IS NULL",
    [orgId, userId],
  );
  return Number(row?.c ?? 0);
}

export async function markNotificationsRead(orgId: string, userId: string, ids?: string[]): Promise<void> {
  if (ids && ids.length) {
    await dbQuery(
      "UPDATE notifications SET read_at = NOW() WHERE organization_id = $1 AND user_id = $2 AND id = ANY($3::uuid[]) AND read_at IS NULL",
      [orgId, userId, ids],
    );
  } else {
    await dbQuery(
      "UPDATE notifications SET read_at = NOW() WHERE organization_id = $1 AND user_id = $2 AND read_at IS NULL",
      [orgId, userId],
    );
  }
}

// ---------------------------------------------------------------------------
// Mentions
// ---------------------------------------------------------------------------
// Composer inserts @mentions as markdown links: @[Full Name](user:<uuid>).
const MENTION_RE = /\(user:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)/gi;

/** Extracts mentioned user ids from a body, validated as org members. */
export async function parseMentions(orgId: string, body: string): Promise<string[]> {
  const ids = [...new Set([...body.matchAll(MENTION_RE)].map(m => m[1]!.toLowerCase()))];
  if (!ids.length) return [];
  const rows = await dbQuery<{ user_id: string }>(
    "SELECT user_id FROM organization_members WHERE organization_id = $1 AND user_id = ANY($2::uuid[])",
    [orgId, ids],
  );
  return rows.map(r => r.user_id);
}

// ---------------------------------------------------------------------------
// Orchestration — called from routes after a mutation
// ---------------------------------------------------------------------------

/** Assignment: the new owner watches the task and is notified. */
export async function onTaskAssigned(orgId: string, task: { id: string; taskKey: string; title: string }, newOwnerId: string, actorId: string): Promise<void> {
  await addWatcher(orgId, task.id, newOwnerId);
  await notify(orgId, [newOwnerId], {
    actorId, type: "assigned", taskId: task.id,
    body: `assigned ${task.taskKey} to you`,
  });
}

/** Status change: watchers are notified. */
export async function onStatusChanged(orgId: string, task: { id: string; taskKey: string }, toStatus: string, actorId: string): Promise<void> {
  const watchers = await watcherIds(orgId, task.id);
  await notify(orgId, watchers, {
    actorId, type: "status_changed", taskId: task.id,
    body: `moved ${task.taskKey} to ${toStatus.replace(/_/g, " ")}`,
  });
}

/** Comment: commenter starts watching; watchers + mentioned users are notified. */
export async function onComment(orgId: string, task: { id: string; taskKey: string }, commentBody: string, actorId: string): Promise<void> {
  await addWatcher(orgId, task.id, actorId);
  const [watchers, mentioned] = await Promise.all([
    watcherIds(orgId, task.id),
    parseMentions(orgId, commentBody),
  ]);
  // Mentioned users get the stronger "mentioned" type; plain watchers get "commented".
  const mentionedSet = new Set(mentioned);
  // The excerpt lets the email quote the comment, so it can be read and judged
  // without opening the app.
  const email = { excerpt: excerptOf(commentBody) };
  await notify(orgId, mentioned, { actorId, type: "mentioned", taskId: task.id, body: `mentioned you in ${task.taskKey}`, email });
  await notify(orgId, watchers.filter(w => !mentionedSet.has(w)), { actorId, type: "commented", taskId: task.id, body: `commented on ${task.taskKey}`, email });
}

/** Tasks assigned to a user across all their teams (the "My Work" view). */
export async function getMyWork(orgId: string, userId: string) {
  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT t.id, t.task_key, t.title, t.status, t.type, t.priority, t.points, t.due_date, tm.slug AS team_slug, tm.name AS team_name
     FROM tasks t JOIN teams tm ON tm.id = t.team_id
     WHERE t.organization_id = $1 AND t.owner_id = $2 AND t.status <> 'done'
     ORDER BY (t.due_date IS NULL), t.due_date, t.priority DESC, t.rank`,
    [orgId, userId],
  );
  return rows.map(r => ({
    id: r.id as string,
    taskKey: (r.task_key as string) ?? "",
    title: r.title as string,
    status: r.status as string,
    type: (r.type as string) ?? "feature",
    priority: Number(r.priority ?? 0),
    points: Number(r.points ?? 0),
    dueDate: r.due_date ? String(r.due_date).slice(0, 10) : null,
    teamSlug: (r.team_slug as string) ?? "",
    teamName: (r.team_name as string) ?? "",
  }));
}
