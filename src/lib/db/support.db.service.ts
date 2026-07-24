import { dbOne, dbQuery, withTransaction, type DbExecutor } from "./query";
import { getEffectiveRates } from "./work.db.service";
import type {
  Capacity, Comment, FileKind, FileNode, Integration, Issue,
  IssueSeverity, IssueStatus, IssueType, TimeEntry,
} from "../types";

function mapIssue(r: Record<string, unknown>): Issue {
  return {
    id: r.id as string,
    tenantId: r.organization_id as string,
    type: r.type as IssueType,
    title: r.title as string,
    severity: r.severity as IssueSeverity,
    status: r.status as IssueStatus,
    reporterId: (r.reporter_id as string) ?? "",
    ownerId: (r.owner_id as string) ?? "",
    linkedProjectId: (r.linked_project_id as string) ?? null,
    linkedStoryId: (r.linked_task_id as string) ?? null,
    createdAt: String(r.created_at),
    stepsToReproduce: r.steps_to_reproduce as string | undefined,
    customerName: r.customer_name as string | undefined,
    category: r.category as string | undefined,
  };
}

function mapFile(r: Record<string, unknown>): FileNode {
  return {
    id: r.id as string,
    tenantId: r.organization_id as string,
    teamId: (r.team_id as string) ?? undefined,
    projectId: (r.project_id as string) ?? null,
    parentId: (r.parent_id as string) ?? null,
    kind: r.kind as FileKind,
    name: r.name as string,
    mimeType: (r.mime_type as string) ?? undefined,
    sizeBytes: r.size_bytes != null ? Number(r.size_bytes) : undefined,
    storageKey: (r.storage_key as string) ?? undefined,
    uploadedById: (r.uploaded_by as string) ?? undefined,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

/** Lists issues with optional filters. */
export async function getIssues(orgId: string, opts?: {
  type?: IssueType; severity?: IssueSeverity; status?: IssueStatus; ownerId?: string;
}) {
  const clauses = ["organization_id = $1"];
  const params: unknown[] = [orgId];
  if (opts?.type) { params.push(opts.type); clauses.push(`type = $${params.length}`); }
  if (opts?.severity) { params.push(opts.severity); clauses.push(`severity = $${params.length}`); }
  if (opts?.status) { params.push(opts.status); clauses.push(`status = $${params.length}`); }
  if (opts?.ownerId) { params.push(opts.ownerId); clauses.push(`owner_id = $${params.length}`); }
  const rows = await dbQuery(`SELECT * FROM issues WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC`, params);
  return rows.map(r => mapIssue(r));
}

/** Gets issue. */
export async function getIssue(id: string) {
  const row = await dbOne("SELECT * FROM issues WHERE id = $1", [id]);
  return row ? mapIssue(row) : null;
}

/**
 * Asserts issue reference fields (owner, linked project/task) are in-org.
 * @throws {Error} When a referenced entity belongs to another org
 */
async function assertIssueRefsInOrg(orgId: string, refs: {
  ownerId?: string | null; linkedProjectId?: string | null; linkedStoryId?: string | null;
}): Promise<void> {
  if (refs.ownerId) {
    const member = await dbOne(
      "SELECT 1 FROM organization_members WHERE organization_id = $1 AND user_id = $2",
      [orgId, refs.ownerId],
    );
    if (!member) throw new Error("Owner is not a member of this organization");
  }
  if (refs.linkedProjectId) {
    const project = await dbOne(
      "SELECT 1 FROM projects WHERE id = $1 AND organization_id = $2",
      [refs.linkedProjectId, orgId],
    );
    if (!project) throw new Error("Linked project not found in this organization");
  }
  if (refs.linkedStoryId) {
    const task = await dbOne(
      "SELECT 1 FROM tasks WHERE id = $1 AND organization_id = $2",
      [refs.linkedStoryId, orgId],
    );
    if (!task) throw new Error("Linked task not found in this organization");
  }
}

/** Creates issue. */
export async function createIssue(orgId: string, data: {
  type: IssueType; title: string; severity: IssueSeverity; reporterId: string;
  ownerId?: string; linkedProjectId?: string | null; linkedStoryId?: string | null;
  stepsToReproduce?: string; customerName?: string; category?: string;
}) {
  await assertIssueRefsInOrg(orgId, data);
  const row = await dbOne(
    `INSERT INTO issues (organization_id, type, title, severity, reporter_id, owner_id,
       linked_project_id, linked_task_id, steps_to_reproduce, customer_name, category)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [orgId, data.type, data.title, data.severity, data.reporterId, data.ownerId ?? data.reporterId,
      data.linkedProjectId ?? null, data.linkedStoryId ?? null,
      data.stepsToReproduce ?? null, data.customerName ?? null, data.category ?? null],
  );
  return row ? mapIssue(row) : null;
}

/** Updates issue. */
export async function updateIssue(id: string, orgId: string, updates: Partial<{
  title: string; status: IssueStatus; severity: IssueSeverity; ownerId: string;
  type: IssueType; linkedProjectId: string | null; linkedStoryId: string | null;
}>) {
  await assertIssueRefsInOrg(orgId, updates);
  const row = await dbOne(
    `UPDATE issues SET
       title = COALESCE($3, title), status = COALESCE($4, status),
       severity = COALESCE($5, severity), owner_id = COALESCE($6, owner_id),
       type = COALESCE($7, type), linked_project_id = COALESCE($8, linked_project_id),
       linked_task_id = COALESCE($9, linked_task_id), updated_at = NOW()
     WHERE id = $1 AND organization_id = $2 RETURNING *`,
    [id, orgId, updates.title ?? null, updates.status ?? null, updates.severity ?? null,
      updates.ownerId ?? null, updates.type ?? null, updates.linkedProjectId ?? null, updates.linkedStoryId ?? null],
  );
  return row ? mapIssue(row) : null;
}

/** Comments for object. */
export async function getComments(orgId: string, objectType: string, objectId: string): Promise<Comment[]> {
  const rows = await dbQuery<{ id: string; organization_id: string; object_type: string; object_id: string; author_id: string; body: string; created_at: string }>(
    "SELECT * FROM comments WHERE organization_id = $1 AND object_type = $2 AND object_id = $3 ORDER BY created_at",
    [orgId, objectType, objectId],
  );
  return rows.map(r => ({
    id: r.id, tenantId: r.organization_id, objectType: r.object_type, objectId: r.object_id,
    authorId: r.author_id, body: r.body, createdAt: String(r.created_at),
  }));
}

/** Comment count. */
export async function getCommentCount(orgId: string, objectType: string, objectId: string) {
  const row = await dbOne<{ c: string }>(
    "SELECT COUNT(*)::text AS c FROM comments WHERE organization_id = $1 AND object_type = $2 AND object_id = $3",
    [orgId, objectType, objectId],
  );
  return Number(row?.c ?? 0);
}

/** Creates comment. */
export async function createComment(orgId: string, data: {
  objectType: string; objectId: string; authorId: string; body: string;
}) {
  const row = await dbOne<{ id: string; organization_id: string; object_type: string; object_id: string; author_id: string; body: string; created_at: string }>(
    `INSERT INTO comments (organization_id, object_type, object_id, author_id, body)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [orgId, data.objectType, data.objectId, data.authorId, data.body],
  );
  if (!row) throw new Error("Failed to create comment");
  return {
    id: row.id, tenantId: row.organization_id, objectType: row.object_type, objectId: row.object_id,
    authorId: row.author_id, body: row.body, createdAt: String(row.created_at),
  };
}

function mapTimeEntry(r: Record<string, unknown>): TimeEntry {
  return {
    id: r.id as string,
    tenantId: r.organization_id as string,
    userId: r.user_id as string,
    projectId: r.project_id as string,
    taskId: (r.task_id as string) ?? null,
    hours: Number(r.hours),
    date: String(r.entry_date).slice(0, 10),
    billable: Boolean(r.billable),
    note: (r.note as string) ?? "",
    costRate: Number(r.cost_rate ?? 0),
    billRate: Number(r.bill_rate ?? 0),
  };
}

/** Time entries paginated, with optional project/user/task/date filters. */
export async function getTimeEntries(orgId: string, opts?: {
  projectId?: string; taskId?: string; userId?: string; billable?: boolean;
  from?: string; to?: string; page?: number; pageSize?: number;
}) {
  const page = opts?.page ?? 1;
  const pageSize = opts?.pageSize ?? 25;
  const clauses = ["organization_id = $1"];
  const params: unknown[] = [orgId];
  if (opts?.projectId) { params.push(opts.projectId); clauses.push(`project_id = $${params.length}`); }
  if (opts?.taskId) { params.push(opts.taskId); clauses.push(`task_id = $${params.length}`); }
  if (opts?.userId) { params.push(opts.userId); clauses.push(`user_id = $${params.length}`); }
  if (opts?.billable != null) { params.push(opts.billable); clauses.push(`billable = $${params.length}`); }
  if (opts?.from) { params.push(opts.from); clauses.push(`entry_date >= $${params.length}`); }
  if (opts?.to) { params.push(opts.to); clauses.push(`entry_date <= $${params.length}`); }
  const where = clauses.join(" AND ");

  const summaryRow = await dbOne<{ c: string; hours: string; cost: string; billed: string }>(
    `SELECT COUNT(*)::text AS c,
            COALESCE(SUM(hours), 0)::text AS hours,
            COALESCE(SUM(hours * cost_rate), 0)::text AS cost,
            COALESCE(SUM(hours * bill_rate) FILTER (WHERE billable), 0)::text AS billed
     FROM time_entries WHERE ${where}`,
    params,
  );
  const total = Number(summaryRow?.c ?? 0);

  params.push(pageSize, (page - 1) * pageSize);
  const rows = await dbQuery(
    `SELECT * FROM time_entries WHERE ${where}
     ORDER BY entry_date DESC, created_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    rows: rows.map(mapTimeEntry),
    total,
    page,
    pageSize,
    totals: {
      hours: Number(summaryRow?.hours ?? 0),
      cost: Number(summaryRow?.cost ?? 0),
      billed: Number(summaryRow?.billed ?? 0),
    },
  };
}

/** Gets one time entry, org-scoped. */
export async function getTimeEntry(id: string, orgId: string): Promise<TimeEntry | null> {
  const row = await dbOne("SELECT * FROM time_entries WHERE id = $1 AND organization_id = $2", [id, orgId]);
  return row ? mapTimeEntry(row) : null;
}

/**
 * Recomputes the denormalised spend columns from the time_entries ledger.
 *
 * Deliberately a full recompute rather than an incremental delta: it is cheap at
 * this scale and it cannot drift, which matters because `projects.budget_spent`
 * and `tasks.actual_cost` are what every budget number on the product reads.
 * Must run inside the caller's transaction.
 * @param {DbExecutor} tx - Transaction client
 * @param {string} projectId - Project to recompute
 * @param {string[]} taskIds - Tasks touched by the mutation
 */
async function recalcSpend(tx: DbExecutor, orgId: string, projectId: string, taskIds: string[]): Promise<void> {
  await dbQuery(
    `UPDATE projects p SET
       budget_spent = COALESCE((
         SELECT SUM(te.hours * te.cost_rate) FROM time_entries te WHERE te.project_id = p.id
       ), 0),
       updated_at = NOW()
     WHERE p.id = $1 AND p.organization_id = $2`,
    [projectId, orgId], tx,
  );

  const uniqueTasks = [...new Set(taskIds.filter(Boolean))];
  if (uniqueTasks.length === 0) return;
  await dbQuery(
    `UPDATE tasks t SET
       actual_hours = COALESCE((SELECT SUM(te.hours) FROM time_entries te WHERE te.task_id = t.id), 0),
       actual_cost  = COALESCE((SELECT SUM(te.hours * te.cost_rate) FROM time_entries te WHERE te.task_id = t.id), 0),
       updated_at = NOW()
     WHERE t.id = ANY($1::uuid[]) AND t.organization_id = $2`,
    [uniqueTasks, orgId], tx,
  );
}

/**
 * Asserts the project (and optional task) belong to the org, and that the task
 * belongs to the project's team.
 * @throws {Error} On any cross-tenant or mismatched reference
 */
async function assertTimeRefs(orgId: string, projectId: string, taskId: string | null): Promise<void> {
  const project = await dbOne<{ team_id: string }>(
    "SELECT team_id FROM projects WHERE id = $1 AND organization_id = $2", [projectId, orgId],
  );
  if (!project) throw new Error("Project not found in this organization");
  if (taskId) {
    const task = await dbOne(
      "SELECT 1 FROM tasks WHERE id = $1 AND organization_id = $2 AND team_id = $3",
      [taskId, orgId, project.team_id],
    );
    if (!task) throw new Error("Task not found on this project's team");
  }
}

/**
 * Logs time and rolls the cost into the task and project.
 *
 * Rates are snapshotted onto the row: if someone's rate changes next quarter,
 * the hours they logged this quarter must keep the cost they were booked at.
 * @param {string} orgId - Tenant
 * @param {object} data - Entry fields; rates resolved from the member when omitted
 * @returns {Promise<TimeEntry>} Created entry
 */
export async function createTimeEntry(orgId: string, data: {
  userId: string; projectId: string; taskId?: string | null; hours: number;
  date: string; billable?: boolean; note?: string;
}): Promise<TimeEntry> {
  await assertTimeRefs(orgId, data.projectId, data.taskId ?? null);
  const member = await dbOne(
    "SELECT 1 FROM organization_members WHERE organization_id = $1 AND user_id = $2",
    [orgId, data.userId],
  );
  if (!member) throw new Error("User is not a member of this organization");

  const rates = await getEffectiveRates(orgId, data.userId);

  return withTransaction(async (tx) => {
    const row = await dbOne(
      `INSERT INTO time_entries (organization_id, user_id, project_id, task_id, hours, entry_date, billable, note, cost_rate, bill_rate)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [orgId, data.userId, data.projectId, data.taskId ?? null, data.hours, data.date,
        data.billable ?? true, data.note?.trim() ?? "", rates.costRate, rates.billRate],
      tx,
    );
    if (!row) throw new Error("Failed to log time");
    const entry = mapTimeEntry(row);
    await recalcSpend(tx, orgId, entry.projectId, [entry.taskId ?? ""]);
    return entry;
  });
}

/** Updates a time entry and recomputes both the old and new project/task totals. */
export async function updateTimeEntry(id: string, orgId: string, updates: Partial<{
  hours: number; date: string; billable: boolean; note: string; taskId: string | null; projectId: string;
}>): Promise<TimeEntry | null> {
  const existing = await getTimeEntry(id, orgId);
  if (!existing) return null;
  const projectId = updates.projectId ?? existing.projectId;
  const setTask = "taskId" in updates;
  const taskId = setTask ? updates.taskId ?? null : existing.taskId;
  await assertTimeRefs(orgId, projectId, taskId);

  return withTransaction(async (tx) => {
    const row = await dbOne(
      `UPDATE time_entries SET
         hours = COALESCE($3, hours),
         entry_date = COALESCE($4, entry_date),
         billable = COALESCE($5, billable),
         note = COALESCE($6, note),
         project_id = COALESCE($7, project_id),
         task_id = CASE WHEN $8 THEN $9 ELSE task_id END,
         updated_at = NOW()
       WHERE id = $1 AND organization_id = $2 RETURNING *`,
      [id, orgId, updates.hours ?? null, updates.date ?? null, updates.billable ?? null,
        updates.note ?? null, updates.projectId ?? null, setTask, updates.taskId ?? null],
      tx,
    );
    if (!row) return null;
    const entry = mapTimeEntry(row);
    // Recompute both sides when the entry moved between projects/tasks.
    await recalcSpend(tx, orgId, existing.projectId, [existing.taskId ?? "", entry.taskId ?? ""]);
    if (entry.projectId !== existing.projectId) {
      await recalcSpend(tx, orgId, entry.projectId, [entry.taskId ?? ""]);
    }
    return entry;
  });
}

/** Deletes a time entry and rolls the spend back. */
export async function deleteTimeEntry(id: string, orgId: string): Promise<boolean> {
  const existing = await getTimeEntry(id, orgId);
  if (!existing) return false;
  return withTransaction(async (tx) => {
    await dbQuery("DELETE FROM time_entries WHERE id = $1 AND organization_id = $2", [id, orgId], tx);
    await recalcSpend(tx, orgId, existing.projectId, [existing.taskId ?? ""]);
    return true;
  });
}

/**
 * Per-project spend rolled up from the ledger, with billable split. This is the
 * source for margin: cost is what we paid, billed is what we can invoice.
 */
export async function getProjectSpendSummary(orgId: string) {
  return dbQuery<{ project_id: string; hours: string; cost: string; billed: string }>(
    `SELECT project_id,
            COALESCE(SUM(hours), 0)::text AS hours,
            COALESCE(SUM(hours * cost_rate), 0)::text AS cost,
            COALESCE(SUM(hours * bill_rate) FILTER (WHERE billable), 0)::text AS billed
     FROM time_entries WHERE organization_id = $1 GROUP BY project_id`,
    [orgId],
  );
}

/** Hours per person over a window, for utilization. */
export async function getLoggedHoursByUser(orgId: string, from: string, to: string) {
  return dbQuery<{ user_id: string; hours: string; billable_hours: string }>(
    `SELECT user_id,
            COALESCE(SUM(hours), 0)::text AS hours,
            COALESCE(SUM(hours) FILTER (WHERE billable), 0)::text AS billable_hours
     FROM time_entries
     WHERE organization_id = $1 AND entry_date BETWEEN $2 AND $3
     GROUP BY user_id`,
    [orgId, from, to],
  );
}

/** Capacity rows. */
export async function getCapacity(orgId: string, sprintId?: string): Promise<Capacity[]> {
  const rows = sprintId
    ? await dbQuery("SELECT * FROM capacities WHERE organization_id = $1 AND sprint_id = $2", [orgId, sprintId])
    : await dbQuery("SELECT * FROM capacities WHERE organization_id = $1", [orgId]);
  return rows.map(r => ({
    id: r.id as string, tenantId: r.organization_id as string, userId: r.user_id as string,
    sprintId: r.sprint_id as string, hoursAvailable: Number(r.hours_available),
    hoursAssigned: Number(r.hours_assigned),
  }));
}

/** User sprint assignments. */
export async function getUserSprintAssignments(userId: string, sprintId: string) {
  const row = await dbOne<{ hours_assigned: string }>(
    "SELECT hours_assigned FROM capacities WHERE user_id = $1 AND sprint_id = $2",
    [userId, sprintId],
  );
  return Number(row?.hours_assigned ?? 0);
}

/** Integrations list. */
export async function getIntegrations(orgId: string): Promise<Integration[]> {
  const rows = await dbQuery("SELECT * FROM integrations WHERE organization_id = $1", [orgId]);
  return rows.map(r => ({
    id: r.id as string, tenantId: r.organization_id as string, provider: r.provider as string,
    webhookUrl: r.webhook_url as string, syncStatus: r.sync_status as string,
  }));
}

/** Updates integration. */
export async function updateIntegration(id: string, orgId: string, updates: { webhookUrl?: string; syncStatus?: string }) {
  const row = await dbOne(
    `UPDATE integrations SET webhook_url = COALESCE($3, webhook_url), sync_status = COALESCE($4, sync_status), updated_at = NOW()
     WHERE id = $1 AND organization_id = $2 RETURNING *`,
    [id, orgId, updates.webhookUrl ?? null, updates.syncStatus ?? null],
  );
  if (!row) return null;
  return { id: row.id as string, tenantId: row.organization_id as string, provider: row.provider as string,
    webhookUrl: row.webhook_url as string, syncStatus: row.sync_status as string };
}

/** File node by id. */
export async function getFileNode(id: string): Promise<FileNode | null> {
  const row = await dbOne("SELECT * FROM file_nodes WHERE id = $1", [id]);
  return row ? mapFile(row) : null;
}

/** Lists children. */
export async function listFileChildren(orgId: string, projectId: string, parentId: string) {
  const rows = await dbQuery(
    "SELECT * FROM file_nodes WHERE organization_id = $1 AND project_id = $2 AND parent_id = $3 ORDER BY kind DESC, name",
    [orgId, projectId, parentId],
  );
  return rows.map(r => mapFile(r));
}

/** Team file children. */
export async function listTeamFileChildren(orgId: string, teamId: string, parentId: string) {
  const rows = await dbQuery(
    "SELECT * FROM file_nodes WHERE organization_id = $1 AND team_id = $2 AND parent_id = $3 ORDER BY kind DESC, name",
    [orgId, teamId, parentId],
  );
  return rows.map(r => mapFile(r));
}

/** Creates folder. */
export async function createFolder(input: {
  tenantId: string; projectId?: string | null; teamId?: string;
  parentId: string | null; name: string; uploadedById: string;
}) {
  const row = await dbOne(
    `INSERT INTO file_nodes (organization_id, project_id, team_id, parent_id, kind, name, uploaded_by)
     VALUES ($1,$2,$3,$4,'folder',$5,$6) RETURNING *`,
    [input.tenantId, input.projectId ?? null, input.teamId ?? null, input.parentId, input.name, input.uploadedById],
  );
  return row ? mapFile(row) : null;
}

/** Creates file record. */
export async function createFileRecord(input: {
  tenantId: string; projectId?: string | null; teamId?: string;
  parentId: string | null; name: string; mimeType: string; sizeBytes: number;
  uploadedById: string; storageKey: string;
}) {
  const row = await dbOne(
    `INSERT INTO file_nodes (organization_id, project_id, team_id, parent_id, kind, name, mime_type, size_bytes, storage_key, uploaded_by)
     VALUES ($1,$2,$3,$4,'file',$5,$6,$7,$8,$9) RETURNING *`,
    [input.tenantId, input.projectId ?? null, input.teamId ?? null, input.parentId,
      input.name, input.mimeType, input.sizeBytes, input.storageKey, input.uploadedById],
  );
  return row ? mapFile(row) : null;
}

/** Sets storage key. */
export async function setFileStorageKey(id: string, storageKey: string) {
  await dbQuery("UPDATE file_nodes SET storage_key = $2, updated_at = NOW() WHERE id = $1", [id, storageKey]);
}

/** Renames file node. */
export async function renameFileNode(id: string, name: string) {
  const row = await dbOne("UPDATE file_nodes SET name = $2, updated_at = NOW() WHERE id = $1 RETURNING *", [id, name]);
  return row ? mapFile(row) : null;
}

/** Deletes subtree. */
export async function deleteFileSubtree(id: string, orgId: string) {
  await dbQuery(
    `WITH RECURSIVE subtree AS (
       SELECT id FROM file_nodes WHERE id = $1 AND organization_id = $2
       UNION ALL
       SELECT f.id FROM file_nodes f JOIN subtree s ON f.parent_id = s.id
     ) DELETE FROM file_nodes WHERE id IN (SELECT id FROM subtree)`,
    [id, orgId],
  );
}

/** Breadcrumb path, scoped to org at every level of the walk. */
export async function getFileBreadcrumb(orgId: string, nodeId: string): Promise<FileNode[]> {
  const rows = await dbQuery(
    `WITH RECURSIVE chain AS (
       SELECT * FROM file_nodes WHERE id = $1 AND organization_id = $2
       UNION ALL
       SELECT f.* FROM file_nodes f JOIN chain c ON f.id = c.parent_id
       WHERE f.organization_id = $2
     ) SELECT * FROM chain ORDER BY created_at`,
    [nodeId, orgId],
  );
  return rows.map(r => mapFile(r));
}

/** Projects available in the file browser, with their team for access filtering. */
export async function getFileProjects(orgId: string) {
  return dbQuery<{ id: string; name: string; team_id: string }>(
    "SELECT id, name, team_id FROM projects WHERE organization_id = $1 ORDER BY name", [orgId],
  );
}

/** Agent snapshot stats. */
export async function getAgentSnapshot(orgId: string) {
  const [projects, issues, sprints] = await Promise.all([
    dbOne<{ c: string }>("SELECT COUNT(*)::text AS c FROM projects WHERE organization_id = $1", [orgId]),
    dbOne<{ c: string }>("SELECT COUNT(*)::text AS c FROM issues WHERE organization_id = $1 AND status IN ('open','in_progress')", [orgId]),
    dbOne<{ c: string }>("SELECT COUNT(*)::text AS c FROM sprints WHERE organization_id = $1 AND status = 'active'", [orgId]),
  ]);
  return {
    projectCount: Number(projects?.c ?? 0),
    openIssues: Number(issues?.c ?? 0),
    activeSprints: Number(sprints?.c ?? 0),
  };
}

/**
 * Updates user org role (settings). Refuses to demote the last org_admin so an
 * org can never be left without an administrator.
 */
export async function updateUserOrgRole(orgId: string, userId: string, role: "org_admin" | "member") {
  await withTransaction(async (tx) => {
    if (role !== "org_admin") {
      const admins = await dbOne<{ c: string }>(
        `SELECT COUNT(*)::text AS c FROM organization_members
         WHERE organization_id = $1 AND role = 'org_admin' AND user_id <> $2`,
        [orgId, userId],
        tx,
      );
      if (Number(admins?.c ?? 0) === 0) {
        throw new Error("Cannot demote the last organization admin");
      }
    }
    await dbQuery(
      "UPDATE organization_members SET role = $3 WHERE organization_id = $1 AND user_id = $2",
      [orgId, userId, role],
      tx,
    );
  });
}

/** Creates profile membership placeholder — profile created by trigger. */
export async function ensureOrgMember(orgId: string, userId: string, role: string) {
  await dbQuery(
    `INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
    [orgId, userId, role],
  );
}

/**
 * Sets a person's available hours for a sprint. `hours_assigned` is never
 * written by hand — it is derived from real sprint work in getCapacityBoard.
 */
export async function upsertCapacity(orgId: string, data: {
  userId: string; sprintId: string; hoursAvailable: number;
}) {
  const sprint = await dbOne(
    "SELECT 1 FROM sprints WHERE id = $1 AND organization_id = $2", [data.sprintId, orgId],
  );
  if (!sprint) throw new Error("Sprint not found in this organization");
  const member = await dbOne(
    "SELECT 1 FROM organization_members WHERE organization_id = $1 AND user_id = $2", [orgId, data.userId],
  );
  if (!member) throw new Error("User is not a member of this organization");

  const row = await dbOne(
    `INSERT INTO capacities (organization_id, user_id, sprint_id, hours_available)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (user_id, sprint_id)
     DO UPDATE SET hours_available = EXCLUDED.hours_available, updated_at = NOW()
     RETURNING *`,
    [orgId, data.userId, data.sprintId, data.hoursAvailable],
  );
  if (!row) throw new Error("Failed to save capacity");
  return {
    id: row.id as string, tenantId: row.organization_id as string, userId: row.user_id as string,
    sprintId: row.sprint_id as string, hoursAvailable: Number(row.hours_available),
    hoursAssigned: Number(row.hours_assigned),
  } satisfies Capacity;
}

/**
 * Real assigned load per person for a sprint, derived from the tasks they own
 * rather than from a column nothing ever wrote.
 *
 * Points are converted to hours with the org's hours-per-point setting; where a
 * task has logged time we count the actual hours instead, because that is a
 * better estimate than the original guess.
 * @param {number} [hoursPerPoint] - Conversion factor for unstarted work
 */
export async function getSprintAssignedHours(orgId: string, sprintId: string, hoursPerPoint = 6) {
  return dbQuery<{ user_id: string; assigned_hours: string; task_count: string; points: string }>(
    `SELECT t.owner_id AS user_id,
            COALESCE(SUM(GREATEST(t.actual_hours, t.points * $3)), 0)::text AS assigned_hours,
            COUNT(*)::text AS task_count,
            COALESCE(SUM(t.points), 0)::text AS points
     FROM tasks t
     WHERE t.organization_id = $1 AND t.sprint_id = $2 AND t.owner_id IS NOT NULL AND t.status <> 'done'
     GROUP BY t.owner_id`,
    [orgId, sprintId, hoursPerPoint],
  );
}

/** The tasks behind one person's sprint load, for the resourcing drill-down. */
export async function getUserSprintTasks(orgId: string, userId: string, sprintId: string) {
  return dbQuery<{ id: string; title: string; points: number; status: string }>(
    `SELECT id, title, points, status FROM tasks
     WHERE organization_id = $1 AND owner_id = $2 AND sprint_id = $3
     ORDER BY rank ASC`,
    [orgId, userId, sprintId],
  );
}

/**
 * Status-change history for a team over a window. Replaces the interpolated
 * burndown and back-projected cumulative-flow series with what actually happened.
 */
export async function getStatusEvents(orgId: string, opts: {
  teamId?: string; sprintId?: string; from?: string; to?: string;
}) {
  const clauses = ["organization_id = $1"];
  const params: unknown[] = [orgId];
  if (opts.teamId) { params.push(opts.teamId); clauses.push(`team_id = $${params.length}`); }
  if (opts.sprintId) { params.push(opts.sprintId); clauses.push(`sprint_id = $${params.length}`); }
  if (opts.from) { params.push(opts.from); clauses.push(`created_at >= $${params.length}`); }
  if (opts.to) { params.push(opts.to); clauses.push(`created_at < ($${params.length}::date + 1)`); }
  return dbQuery<{
    task_id: string; sprint_id: string | null; from_status: string | null;
    to_status: string; points: number; created_at: string;
  }>(
    `SELECT task_id, sprint_id, from_status, to_status, points, created_at
     FROM task_status_events WHERE ${clauses.join(" AND ")} ORDER BY created_at ASC`,
    params,
  );
}

/**
 * Cycle time per task measured from first in_progress to first done — the real
 * elapsed duration, not a formula over story points.
 */
export async function getCycleTimes(orgId: string, teamId?: string) {
  const params: unknown[] = [orgId];
  let teamClause = "";
  if (teamId) { params.push(teamId); teamClause = `AND e.team_id = $${params.length}`; }
  return dbQuery<{ task_id: string; title: string; points: number; started_at: string; done_at: string; cycle_days: string }>(
    `WITH bounds AS (
       SELECT task_id,
              MIN(created_at) FILTER (WHERE to_status = 'in_progress') AS started_at,
              MIN(created_at) FILTER (WHERE to_status = 'done') AS done_at
       FROM task_status_events e
       WHERE e.organization_id = $1 ${teamClause}
       GROUP BY task_id
     )
     SELECT b.task_id, t.title, t.points, b.started_at, b.done_at,
            (EXTRACT(EPOCH FROM (b.done_at - b.started_at)) / 86400.0)::numeric(10,2)::text AS cycle_days
     FROM bounds b JOIN tasks t ON t.id = b.task_id
     WHERE b.started_at IS NOT NULL AND b.done_at IS NOT NULL AND b.done_at >= b.started_at
     ORDER BY b.done_at DESC
     LIMIT 200`,
    params,
  );
}
