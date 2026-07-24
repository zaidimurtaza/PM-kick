import { dbOne, dbQuery } from "./query";
import type {
  Label, LabelColor, StoryStatus, TaskType, TaskLinkType, TaskLinkRef, TaskRef, TaskFileRef,
} from "../types";

const LABEL_COLORS: LabelColor[] = [
  "amber", "blue", "green", "red", "violet", "cyan", "pink", "orange", "teal", "slate",
];

function mapLabel(r: Record<string, unknown>): Label {
  return {
    id: r.id as string,
    tenantId: r.organization_id as string,
    name: r.name as string,
    color: r.color as LabelColor,
  };
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

/** All labels in the org, with how many tasks use each. */
export async function listLabels(orgId: string): Promise<(Label & { usageCount: number })[]> {
  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT l.*, COUNT(tl.task_id)::int AS usage_count
     FROM labels l LEFT JOIN task_labels tl ON tl.label_id = l.id
     WHERE l.organization_id = $1
     GROUP BY l.id ORDER BY LOWER(l.name)`,
    [orgId],
  );
  return rows.map(r => ({ ...mapLabel(r), usageCount: Number(r.usage_count ?? 0) }));
}

/** Creates a label; color defaults to a stable palette pick from the name. */
export async function createLabel(orgId: string, name: string, color?: LabelColor): Promise<Label> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Label name is required");
  const resolved: LabelColor = color && LABEL_COLORS.includes(color)
    ? color
    : LABEL_COLORS[[...trimmed.toLowerCase()].reduce((a, c) => a + c.charCodeAt(0), 0) % LABEL_COLORS.length]!;
  const row = await dbOne(
    `INSERT INTO labels (organization_id, name, color) VALUES ($1, $2, $3)
     ON CONFLICT (organization_id, LOWER(name)) DO UPDATE SET color = EXCLUDED.color
     RETURNING *`,
    [orgId, trimmed, resolved],
  );
  if (!row) throw new Error("Failed to create label");
  return mapLabel(row);
}

/** Renames / recolours a label. */
export async function updateLabel(id: string, orgId: string, updates: { name?: string; color?: LabelColor }): Promise<Label | null> {
  const color = updates.color && LABEL_COLORS.includes(updates.color) ? updates.color : null;
  const row = await dbOne(
    `UPDATE labels SET name = COALESCE($3, name), color = COALESCE($4, color)
     WHERE id = $1 AND organization_id = $2 RETURNING *`,
    [id, orgId, updates.name?.trim() || null, color],
  );
  return row ? mapLabel(row) : null;
}

/** Deletes a label (task_labels rows cascade). */
export async function deleteLabel(id: string, orgId: string): Promise<boolean> {
  const rows = await dbQuery("DELETE FROM labels WHERE id = $1 AND organization_id = $2 RETURNING id", [id, orgId]);
  return rows.length > 0;
}

/** Finds or creates a label by name, for quick "type to add" chips. */
export async function ensureLabel(orgId: string, name: string): Promise<Label> {
  const existing = await dbOne(
    "SELECT * FROM labels WHERE organization_id = $1 AND LOWER(name) = LOWER($2)", [orgId, name.trim()],
  );
  return existing ? mapLabel(existing) : createLabel(orgId, name);
}

// ---------------------------------------------------------------------------
// Task ↔ task links
// ---------------------------------------------------------------------------

const TASK_REF_SELECT = `
  SELECT t.id, t.task_key, t.title, t.status, t.type, tm.slug AS team_slug
  FROM tasks t JOIN teams tm ON tm.id = t.team_id`;

function mapTaskRef(r: Record<string, unknown>): TaskRef {
  return {
    id: r.id as string,
    taskKey: (r.task_key as string) ?? "",
    title: r.title as string,
    status: r.status as StoryStatus,
    type: (r.type as TaskType) ?? "feature",
    teamSlug: (r.team_slug as string) ?? "",
  };
}

/** Resolves task keys (ENG-1, …) to reference descriptors for badges. Case-insensitive. */
export async function resolveTaskRefs(orgId: string, keys: string[]): Promise<TaskRef[]> {
  const unique = [...new Set(keys.map(k => k.trim().toUpperCase()).filter(Boolean))];
  if (!unique.length) return [];
  const rows = await dbQuery<Record<string, unknown>>(
    `${TASK_REF_SELECT} WHERE t.organization_id = $1 AND UPPER(t.task_key) = ANY($2::text[])`,
    [orgId, unique],
  );
  return rows.map(mapTaskRef);
}

/** Resolves task ids (from pasted task URLs) to reference descriptors. */
export async function resolveTaskRefsByIds(orgId: string, ids: string[]): Promise<TaskRef[]> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return [];
  const rows = await dbQuery<Record<string, unknown>>(
    `${TASK_REF_SELECT} WHERE t.organization_id = $1 AND t.id = ANY($2::uuid[])`,
    [orgId, unique],
  );
  return rows.map(mapTaskRef);
}

/**
 * Links for a task, resolved to the "other" task with direction. `blocks` from
 * A→B appears as an outward "blocks" on A and an inward "blocked by" on B.
 */
export async function getTaskLinks(taskId: string, orgId: string): Promise<TaskLinkRef[]> {
  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT tl.id AS link_id, tl.link_type,
            CASE WHEN tl.source_task_id = $1 THEN 'outward' ELSE 'inward' END AS direction,
            t.id, t.task_key, t.title, t.status, t.type, tm.slug AS team_slug
     FROM task_links tl
     JOIN tasks t ON t.id = CASE WHEN tl.source_task_id = $1 THEN tl.target_task_id ELSE tl.source_task_id END
     JOIN teams tm ON tm.id = t.team_id
     WHERE tl.organization_id = $2 AND (tl.source_task_id = $1 OR tl.target_task_id = $1)
     ORDER BY tl.created_at`,
    [taskId, orgId],
  );
  return rows.map(r => ({
    linkId: r.link_id as string,
    type: r.link_type as TaskLinkType,
    direction: r.direction as "outward" | "inward",
    task: mapTaskRef(r),
  }));
}

/** Creates a link between two tasks in the same org. */
export async function createTaskLink(
  orgId: string, sourceTaskId: string, targetTaskId: string, type: TaskLinkType, userId: string,
): Promise<TaskLinkRef> {
  if (sourceTaskId === targetTaskId) throw new Error("A task cannot link to itself");
  const both = await dbQuery<{ id: string }>(
    "SELECT id FROM tasks WHERE organization_id = $1 AND id = ANY($2::uuid[])",
    [orgId, [sourceTaskId, targetTaskId]],
  );
  if (both.length !== 2) throw new Error("Both tasks must be in this organization");
  const row = await dbOne<{ id: string }>(
    `INSERT INTO task_links (organization_id, source_task_id, target_task_id, link_type, created_by)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (source_task_id, target_task_id, link_type) DO NOTHING
     RETURNING id`,
    [orgId, sourceTaskId, targetTaskId, type, userId],
  );
  if (!row) throw new Error("That link already exists");
  const links = await getTaskLinks(sourceTaskId, orgId);
  const created = links.find(l => l.linkId === row.id);
  if (!created) throw new Error("Failed to create link");
  return created;
}

/** Removes a link, org-scoped. */
export async function deleteTaskLink(linkId: string, orgId: string): Promise<boolean> {
  const rows = await dbQuery(
    "DELETE FROM task_links WHERE id = $1 AND organization_id = $2 RETURNING id", [linkId, orgId],
  );
  return rows.length > 0;
}

// ---------------------------------------------------------------------------
// Task ↔ file attachments
// ---------------------------------------------------------------------------

/** Files attached to a task. */
export async function getTaskFiles(taskId: string, orgId: string): Promise<TaskFileRef[]> {
  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT tf.id, f.id AS file_node_id, f.name, f.mime_type, f.size_bytes, f.project_id
     FROM task_files tf JOIN file_nodes f ON f.id = tf.file_node_id
     WHERE tf.task_id = $1 AND tf.organization_id = $2
     ORDER BY tf.created_at DESC`,
    [taskId, orgId],
  );
  return rows.map(r => ({
    id: r.id as string,
    fileNodeId: r.file_node_id as string,
    name: r.name as string,
    mimeType: (r.mime_type as string) ?? "application/octet-stream",
    sizeBytes: Number(r.size_bytes ?? 0),
    projectId: (r.project_id as string) ?? null,
  }));
}

/** Attaches an existing file node to a task; both must be in the org. */
export async function linkTaskFile(orgId: string, taskId: string, fileNodeId: string, userId: string): Promise<TaskFileRef> {
  const task = await dbOne("SELECT 1 FROM tasks WHERE id = $1 AND organization_id = $2", [taskId, orgId]);
  if (!task) throw new Error("Task not found in this organization");
  const file = await dbOne("SELECT 1 FROM file_nodes WHERE id = $1 AND organization_id = $2 AND kind = 'file'", [fileNodeId, orgId]);
  if (!file) throw new Error("File not found in this organization");
  await dbQuery(
    `INSERT INTO task_files (organization_id, task_id, file_node_id, created_by)
     VALUES ($1, $2, $3, $4) ON CONFLICT (task_id, file_node_id) DO NOTHING`,
    [orgId, taskId, fileNodeId, userId],
  );
  const files = await getTaskFiles(taskId, orgId);
  const ref = files.find(f => f.fileNodeId === fileNodeId);
  if (!ref) throw new Error("Failed to attach file");
  return ref;
}

/** Detaches a file from a task (does not delete the file itself). */
export async function unlinkTaskFile(linkId: string, orgId: string): Promise<boolean> {
  const rows = await dbQuery(
    "DELETE FROM task_files WHERE id = $1 AND organization_id = $2 RETURNING id", [linkId, orgId],
  );
  return rows.length > 0;
}

/** Tasks an existing file is attached to (for the file browser / preview). */
export async function getTasksForFile(fileNodeId: string, orgId: string): Promise<TaskRef[]> {
  const rows = await dbQuery<Record<string, unknown>>(
    `${TASK_REF_SELECT}
     JOIN task_files tf ON tf.task_id = t.id
     WHERE tf.file_node_id = $1 AND tf.organization_id = $2
     ORDER BY t.task_number`,
    [fileNodeId, orgId],
  );
  return rows.map(mapTaskRef);
}

/**
 * Activity feed for a task from the status-event log, newest first, with the
 * actor's name resolved.
 */
export async function getTaskActivity(orgId: string, taskId: string) {
  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT e.id, e.from_status, e.to_status, e.created_at, p.full_name AS actor_name
     FROM task_status_events e
     LEFT JOIN profiles p ON p.id = e.changed_by
     WHERE e.organization_id = $1 AND e.task_id = $2
     ORDER BY e.created_at DESC LIMIT 100`,
    [orgId, taskId],
  );
  return rows.map(r => ({
    id: r.id as string,
    fromStatus: (r.from_status as string) ?? null,
    toStatus: r.to_status as string,
    actorName: (r.actor_name as string) ?? "Someone",
    createdAt: String(r.created_at),
  }));
}

/**
 * Batch label lookup for a set of tasks — used where a query didn't already
 * aggregate labels. Returns a map of taskId → labels.
 */
export async function getLabelsForTasks(orgId: string, taskIds: string[]): Promise<Map<string, Label[]>> {
  const map = new Map<string, Label[]>();
  if (!taskIds.length) return map;
  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT tl.task_id, l.*
     FROM task_labels tl JOIN labels l ON l.id = tl.label_id
     WHERE l.organization_id = $1 AND tl.task_id = ANY($2::uuid[])
     ORDER BY LOWER(l.name)`,
    [orgId, taskIds],
  );
  for (const r of rows) {
    const key = r.task_id as string;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(mapLabel(r));
  }
  return map;
}
