import { dbOne, dbQuery, withTransaction, type DbExecutor } from "./query";
import type {
  Epic, EpicStatus, HealthColor, Lane, Project, ProjectStatus,
  Sprint, SprintItem, SprintStatus, Story, StoryStatus, TaskType, Team, TeamRole,
} from "../types";
import { slugify } from "./org.db.service";

function mapTeam(r: { id: string; organization_id: string; name: string; slug: string }): Team {
  return { id: r.id, organizationId: r.organization_id, name: r.name, slug: r.slug };
}

function mapProject(r: Record<string, unknown>): Project {
  return {
    id: r.id as string,
    tenantId: r.organization_id as string,
    teamId: r.team_id as string,
    name: r.name as string,
    status: r.status as ProjectStatus,
    healthColor: r.health_color as HealthColor,
    ownerId: (r.owner_id as string) ?? "",
    startDate: String(r.start_date).slice(0, 10),
    targetDate: r.target_date ? String(r.target_date).slice(0, 10) : null,
    budgetTotal: Number(r.budget_total),
    budgetSpent: Number(r.budget_spent),
    description: (r.description as string) ?? "",
    dependencies: (r.dependencies as string[]) ?? [],
  };
}

function mapEpic(r: Record<string, unknown>): Epic {
  return {
    id: r.id as string,
    tenantId: r.organization_id as string,
    teamId: r.team_id as string,
    projectId: (r.project_id as string) ?? null,
    title: r.title as string,
    description: (r.description as string) ?? "",
    status: r.status as EpicStatus,
    lane: r.lane as Lane,
    budgetAllocated: r.budget_allocated != null ? Number(r.budget_allocated) : null,
    budgetApprovedById: (r.budget_approved_by as string) ?? null,
    budgetApprovedAt: r.budget_approved_at ? String(r.budget_approved_at) : null,
  };
}

/**
 * Correlated subquery yielding a task's colour labels as JSON. Appended to task
 * SELECTs so a list load doesn't N+1 for labels. Assumes the tasks table is
 * aliased `t`.
 */
const LABELS_JSON = `COALESCE((
  SELECT json_agg(json_build_object('id', l.id, 'tenantId', l.organization_id, 'name', l.name, 'color', l.color) ORDER BY l.name)
  FROM task_labels tl JOIN labels l ON l.id = tl.label_id
  WHERE tl.task_id = t.id
), '[]'::json) AS labels_json`;

/** Full task read with labels. Use in place of `SELECT * FROM tasks`. */
const TASK_SELECT = `SELECT t.*, ${LABELS_JSON} FROM tasks t`;

function mapTask(r: Record<string, unknown>): Story {
  return {
    id: r.id as string,
    tenantId: r.organization_id as string,
    teamId: r.team_id as string,
    epicId: r.epic_id as string,
    sprintId: (r.sprint_id as string) ?? null,
    taskKey: (r.task_key as string) ?? "",
    taskNumber: Number(r.task_number ?? 0),
    type: (r.type as Story["type"]) ?? "feature",
    title: r.title as string,
    description: (r.description as string) ?? "",
    points: Number(r.points),
    priority: Number(r.priority),
    rank: Number(r.rank ?? 0),
    // labels_json is present on TASK_SELECT reads; RETURNING * rows omit it, so
    // mutations re-read via getStory to hydrate labels.
    labels: (r.labels_json as Story["labels"]) ?? [],
    status: r.status as StoryStatus,
    ownerId: (r.owner_id as string) ?? "",
    createdById: (r.created_by as string) ?? "",
    updatedById: (r.updated_by as string) ?? "",
    updatedAt: r.updated_at ? String(r.updated_at) : "",
    dueDate: r.due_date ? String(r.due_date).slice(0, 10) : null,
    externalTicketId: (r.external_ticket_id as string) ?? "",
    actualHours: Number(r.actual_hours),
    actualCost: Number(r.actual_cost),
  };
}

function mapSprint(r: Record<string, unknown>, teamName: string): Sprint {
  return {
    id: r.id as string,
    tenantId: r.organization_id as string,
    teamId: r.team_id as string,
    team: teamName,
    name: r.name as string,
    goal: (r.goal as string) ?? "",
    startDate: String(r.start_date).slice(0, 10),
    endDate: String(r.end_date).slice(0, 10),
    status: r.status as SprintStatus,
  };
}

/** Lists teams in org. */
export async function getTeams(orgId: string): Promise<Team[]> {
  const rows = await dbQuery<{ id: string; organization_id: string; name: string; slug: string }>(
    "SELECT id, organization_id, name, slug FROM teams WHERE organization_id = $1 ORDER BY name",
    [orgId],
  );
  return rows.map(mapTeam);
}

/** Gets team by slug. */
export async function getTeamBySlug(orgId: string, slug: string): Promise<Team | null> {
  const row = await dbOne<{ id: string; organization_id: string; name: string; slug: string }>(
    "SELECT id, organization_id, name, slug FROM teams WHERE organization_id = $1 AND slug = $2",
    [orgId, slug],
  );
  return row ? mapTeam(row) : null;
}

/** Gets team by id. */
export async function getTeam(id: string): Promise<Team | null> {
  const row = await dbOne<{ id: string; organization_id: string; name: string; slug: string }>(
    "SELECT id, organization_id, name, slug FROM teams WHERE id = $1",
    [id],
  );
  return row ? mapTeam(row) : null;
}

/**
 * Derives a 3-character task-key prefix from a team name or slug.
 * Mirrors migration 008: strip non-alphanumerics, take first three, upper-case.
 * @param {string} name - Team display name
 * @param {string} slug - Team slug fallback
 * @returns {string} Prefix base such as "DES" or "TSK"
 */
function deriveTaskPrefixBase(name: string, slug: string): string {
  const raw = (name.trim() || slug).replace(/[^A-Za-z0-9]/g, "");
  const base = raw.slice(0, 3).toUpperCase();
  return base || "TSK";
}

/**
 * Picks a task-key prefix unique within the org (DES, DES2, …).
 * @param {string} orgId - Tenant id
 * @param {string} name - Team display name
 * @param {string} slug - Team slug fallback
 * @param {DbExecutor} [tx] - Optional transaction executor
 * @returns {Promise<string>} Assigned prefix
 */
async function allocateTaskPrefix(orgId: string, name: string, slug: string, tx?: DbExecutor): Promise<string> {
  const base = deriveTaskPrefixBase(name, slug);
  let candidate = base;
  let n = 1;
  while (await dbOne(
    "SELECT 1 FROM teams WHERE organization_id = $1 AND task_prefix = $2",
    [orgId, candidate],
    tx,
  )) {
    n += 1;
    candidate = `${base}${n}`;
  }
  return candidate;
}

/**
 * Ensures a team has a task prefix before allocating keys. Repairs legacy rows
 * created before createTeam stamped task_prefix.
 * @param {string} orgId - Tenant id
 * @param {string} teamId - Team id
 * @param {DbExecutor} tx - Transaction executor (must hold row lock)
 * @returns {Promise<string>} The team's task prefix
 */
async function ensureTeamTaskPrefix(orgId: string, teamId: string, tx: DbExecutor): Promise<string> {
  const row = await dbOne<{ task_prefix: string | null; name: string; slug: string }>(
    "SELECT task_prefix, name, slug FROM teams WHERE id = $1 AND organization_id = $2",
    [teamId, orgId],
    tx,
  );
  if (!row) throw new Error("Team not found");
  if (row.task_prefix) return row.task_prefix;
  const prefix = await allocateTaskPrefix(orgId, row.name, row.slug, tx);
  await dbQuery("UPDATE teams SET task_prefix = $2 WHERE id = $1", [teamId, prefix], tx);
  return prefix;
}

/** Team row returned from createTeam, including the assigned task-key prefix. */
export type CreatedTeam = Team & { taskPrefix: string };

/** Creates team and adds creator as lead. */
export async function createTeam(orgId: string, name: string, creatorId: string): Promise<CreatedTeam> {
  const trimmed = name.trim();
  const base = slugify(trimmed);
  let slug = base;
  let i = 0;
  while (await dbOne("SELECT 1 FROM teams WHERE organization_id = $1 AND slug = $2", [orgId, slug])) {
    i += 1;
    slug = `${base}-${i}`;
  }
  return withTransaction(async (tx) => {
    const taskPrefix = await allocateTaskPrefix(orgId, trimmed, slug, tx);
    const row = await dbOne<{ id: string; organization_id: string; name: string; slug: string }>(
      `INSERT INTO teams (organization_id, name, slug, task_prefix, task_counter)
       VALUES ($1, $2, $3, $4, 0)
       RETURNING id, organization_id, name, slug`,
      [orgId, trimmed, slug, taskPrefix],
      tx,
    );
    if (!row) throw new Error("Failed to create team");
    await dbQuery(
      "INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, 'lead') ON CONFLICT DO NOTHING",
      [row.id, creatorId],
      tx,
    );
    return Object.assign(mapTeam(row), { taskPrefix });
  });
}

/** Team ids user belongs to. */
export async function getUserTeamIds(userId: string, orgId: string): Promise<string[]> {
  const rows = await dbQuery<{ team_id: string }>(
    `SELECT tm.team_id FROM team_members tm
     JOIN teams t ON t.id = tm.team_id
     WHERE tm.user_id = $1 AND t.organization_id = $2`,
    [userId, orgId],
  );
  return rows.map(r => r.team_id);
}

/** Team roles for user in org. */
export async function getUserTeamRoles(userId: string, orgId: string) {
  return dbQuery<{ team_id: string; role: TeamRole; team_name: string; team_slug: string }>(
    `SELECT tm.team_id, tm.role, t.name AS team_name, t.slug AS team_slug
     FROM team_members tm JOIN teams t ON t.id = tm.team_id
     WHERE tm.user_id = $1 AND t.organization_id = $2`,
    [userId, orgId],
  );
}

/** Adds user to team. */
export async function addTeamMember(teamId: string, userId: string, role: TeamRole) {
  await dbQuery(
    `INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, $3)
     ON CONFLICT (team_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
    [teamId, userId, role],
  );
}

/** Lists team members. */
export async function listTeamMembers(teamId: string) {
  return dbQuery<{ user_id: string; role: TeamRole; full_name: string; email: string }>(
    `SELECT tm.user_id, tm.role, p.full_name, p.email
     FROM team_members tm JOIN profiles p ON p.id = tm.user_id
     WHERE tm.team_id = $1 ORDER BY p.full_name`,
    [teamId],
  );
}

/**
 * Removes a member from a team. Refuses to strip the team's last lead so a team
 * can never be left unmanageable.
 * @returns {Promise<boolean>} Whether a membership was removed
 */
export async function removeTeamMember(teamId: string, userId: string): Promise<boolean> {
  return withTransaction(async (tx) => {
    const target = await dbOne<{ role: TeamRole }>(
      "SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2", [teamId, userId], tx,
    );
    if (!target) return false;
    if (target.role === "lead") {
      const otherLeads = await dbOne<{ c: string }>(
        "SELECT COUNT(*)::text AS c FROM team_members WHERE team_id = $1 AND role = 'lead' AND user_id <> $2",
        [teamId, userId], tx,
      );
      if (Number(otherLeads?.c ?? 0) === 0) throw new Error("Assign another lead before removing the last one");
    }
    await dbQuery("DELETE FROM team_members WHERE team_id = $1 AND user_id = $2", [teamId, userId], tx);
    return true;
  });
}

/** All projects in org. */
export async function getAllProjects(orgId: string): Promise<Project[]> {
  const rows = await dbQuery("SELECT * FROM projects WHERE organization_id = $1", [orgId]);
  return rows.map(r => mapProject(r));
}

/** Projects for team. */
export async function getProjectsByTeam(orgId: string, teamId: string): Promise<Project[]> {
  const rows = await dbQuery(
    "SELECT * FROM projects WHERE organization_id = $1 AND team_id = $2 ORDER BY name",
    [orgId, teamId],
  );
  return rows.map(r => mapProject(r));
}

/** Gets project by id. */
export async function getProject(id: string): Promise<Project | null> {
  const row = await dbOne("SELECT * FROM projects WHERE id = $1", [id]);
  return row ? mapProject(row) : null;
}

/**
 * Asserts a team belongs to the org before we attach child rows to it.
 * @throws {Error} When the team is missing or in another org
 */
async function assertTeamInOrg(orgId: string, teamId: string): Promise<void> {
  const row = await dbOne("SELECT 1 FROM teams WHERE id = $1 AND organization_id = $2", [teamId, orgId]);
  if (!row) throw new Error("Team not found in this organization");
}

/** Creates project with starter epic. Budget/target default to unset, not fabricated. */
export async function createProject(orgId: string, data: {
  name: string; teamId: string; ownerId: string;
  targetDate?: string | null; description?: string; budgetTotal?: number;
}) {
  await assertTeamInOrg(orgId, data.teamId);
  const target = data.targetDate?.trim() ? data.targetDate.trim() : null;
  const budget = Number.isFinite(data.budgetTotal) ? Number(data.budgetTotal) : 0;
  return withTransaction(async (tx) => {
    const row = await dbOne(
      `INSERT INTO projects (organization_id, team_id, name, owner_id, target_date, budget_total, description)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [orgId, data.teamId, data.name, data.ownerId, target, budget, data.description?.trim() ?? ""],
      tx,
    );
    if (!row) throw new Error("Failed to create project");
    const project = mapProject(row);
    await dbQuery(
      `INSERT INTO epics (organization_id, team_id, project_id, title, status, lane)
       VALUES ($1, $2, $3, 'Backlog', 'planned', 'now')`,
      [orgId, data.teamId, project.id],
      tx,
    );
    return project;
  });
}

/** Updates project fields. */
export async function updateProject(id: string, orgId: string, updates: Partial<{
  name: string; status: ProjectStatus; healthColor: HealthColor;
  targetDate: string | null; description: string; budgetTotal: number; ownerId: string;
}>) {
  // target_date is the one nullable field: only touch it when the caller
  // actually supplied the key, so passing null clears it (COALESCE can't).
  const setTarget = "targetDate" in updates;
  const row = await dbOne(
    `UPDATE projects SET
       name = COALESCE($3, name),
       status = COALESCE($4, status),
       health_color = COALESCE($5, health_color),
       target_date = CASE WHEN $10 THEN $6 ELSE target_date END,
       description = COALESCE($7, description),
       budget_total = COALESCE($8, budget_total),
       owner_id = COALESCE($9, owner_id),
       updated_at = NOW()
     WHERE id = $1 AND organization_id = $2 RETURNING *`,
    [
      id, orgId,
      updates.name ?? null, updates.status ?? null, updates.healthColor ?? null,
      updates.targetDate ?? null, updates.description ?? null,
      updates.budgetTotal ?? null, updates.ownerId ?? null, setTarget,
    ],
  );
  return row ? mapProject(row) : null;
}

/** Team meta for project. */
export async function getProjectTeamMeta(project: Project) {
  const team = await getTeam(project.teamId);
  return { teamId: project.teamId, teamName: team?.name ?? "Unassigned", teamSlug: team?.slug ?? "" };
}

/** Epics by team. */
export async function getEpicsByTeam(teamId: string): Promise<Epic[]> {
  const rows = await dbQuery("SELECT * FROM epics WHERE team_id = $1 ORDER BY title", [teamId]);
  return rows.map(r => mapEpic(r));
}

/** Epics by project. */
export async function getEpicsByProject(projectId: string): Promise<Epic[]> {
  const rows = await dbQuery("SELECT * FROM epics WHERE project_id = $1", [projectId]);
  return rows.map(r => mapEpic(r));
}

/** Epics in org. */
export async function getEpicsByTenant(orgId: string): Promise<Epic[]> {
  const rows = await dbQuery("SELECT * FROM epics WHERE organization_id = $1", [orgId]);
  return rows.map(r => mapEpic(r));
}

/** Gets epic. */
export async function getEpic(id: string): Promise<Epic | null> {
  const row = await dbOne("SELECT * FROM epics WHERE id = $1", [id]);
  return row ? mapEpic(row) : null;
}

/** Creates epic. */
export async function createEpic(orgId: string, data: {
  teamId: string; title: string; description?: string; projectId?: string | null;
  lane?: Lane; status?: EpicStatus;
}) {
  await assertTeamInOrg(orgId, data.teamId);
  if (data.projectId) {
    const project = await dbOne(
      "SELECT 1 FROM projects WHERE id = $1 AND organization_id = $2",
      [data.projectId, orgId],
    );
    if (!project) throw new Error("Project not found in this organization");
  }
  const row = await dbOne(
    `INSERT INTO epics (organization_id, team_id, project_id, title, description, lane, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [orgId, data.teamId, data.projectId ?? null, data.title, data.description ?? "",
      data.lane ?? "now", data.status ?? "planned"],
  );
  return row ? mapEpic(row) : null;
}

/** Updates epic. */
export async function updateEpic(id: string, orgId: string, updates: Partial<{
  title: string; description: string; status: EpicStatus; lane: Lane;
  projectId: string | null; budgetAllocated: number | null;
}>) {
  if (updates.projectId) {
    const project = await dbOne(
      "SELECT 1 FROM projects WHERE id = $1 AND organization_id = $2",
      [updates.projectId, orgId],
    );
    if (!project) throw new Error("Project not found in this organization");
  }
  const row = await dbOne(
    `UPDATE epics SET
       title = COALESCE($3, title),
       description = COALESCE($4, description),
       status = COALESCE($5, status),
       lane = COALESCE($6, lane),
       project_id = COALESCE($7, project_id),
       budget_allocated = COALESCE($8, budget_allocated),
       updated_at = NOW()
     WHERE id = $1 AND organization_id = $2 RETURNING *`,
    [id, orgId, updates.title ?? null, updates.description ?? null,
      updates.status ?? null, updates.lane ?? null, updates.projectId ?? null,
      updates.budgetAllocated ?? null],
  );
  return row ? mapEpic(row) : null;
}

/** Approves epic budget (org-scoped). */
export async function approveEpicBudget(id: string, orgId: string, approverId: string, amount: number) {
  const row = await dbOne(
    `UPDATE epics SET budget_allocated = $3, budget_approved_by = $4, budget_approved_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND organization_id = $2 RETURNING *`,
    [id, orgId, amount, approverId],
  );
  return row ? mapEpic(row) : null;
}

/** Epic actual spend from tasks. */
export async function getEpicActualSpend(epicId: string): Promise<number> {
  const row = await dbOne<{ total: string }>(
    "SELECT COALESCE(SUM(actual_cost), 0) AS total FROM tasks WHERE epic_id = $1",
    [epicId],
  );
  return Number(row?.total ?? 0);
}

/**
 * Tasks by team with filters. Ordered by the manual backlog rank — `priority`
 * is a bucket, not a position, so it can never express "this one first".
 * @param {string} teamId - Team id
 * @param {object} [opts] - epicId/sprintId/status filters; sprintId "none" means unassigned
 */
export async function getTasksByTeam(teamId: string, opts?: {
  epicId?: string; sprintId?: string; status?: StoryStatus;
}): Promise<Story[]> {
  const clauses = ["team_id = $1"];
  const params: unknown[] = [teamId];
  if (opts?.epicId) { params.push(opts.epicId); clauses.push(`epic_id = $${params.length}`); }
  if (opts?.sprintId === "none") {
    clauses.push("sprint_id IS NULL");
  } else if (opts?.sprintId) {
    params.push(opts.sprintId);
    clauses.push(`sprint_id = $${params.length}`);
  }
  if (opts?.status) { params.push(opts.status); clauses.push(`status = $${params.length}`); }
  const rows = await dbQuery(
    `${TASK_SELECT} WHERE ${clauses.join(" AND ")} ORDER BY rank ASC, created_at ASC`,
    params,
  );
  return rows.map(r => mapTask(r));
}

/** Tasks in org. */
export async function getStoriesByTenant(orgId: string): Promise<Story[]> {
  const rows = await dbQuery(`${TASK_SELECT} WHERE organization_id = $1`, [orgId]);
  return rows.map(r => mapTask(r));
}

/** Tasks by epic. */
export async function getStoriesByEpic(epicId: string): Promise<Story[]> {
  const rows = await dbQuery(`${TASK_SELECT} WHERE epic_id = $1`, [epicId]);
  return rows.map(r => mapTask(r));
}

/** Gets task/story. */
export async function getStory(id: string): Promise<Story | null> {
  const row = await dbOne(`${TASK_SELECT} WHERE t.id = $1`, [id]);
  return row ? mapTask(row) : null;
}

/** Gets a task by its human key (ENG-142), org-scoped. */
export async function getStoryByKey(orgId: string, key: string): Promise<Story | null> {
  const row = await dbOne(
    `${TASK_SELECT} WHERE t.organization_id = $1 AND UPPER(t.task_key) = UPPER($2)`,
    [orgId, key],
  );
  return row ? mapTask(row) : null;
}

/**
 * Asserts a user is a member of the org before we store them as an owner.
 * Without this a client could set ownerId to any UUID on the internet and read
 * that profile's display name back out of the response.
 * @throws {Error} When not an org member
 */
async function assertOwnerInOrg(orgId: string, ownerId: string | null | undefined): Promise<void> {
  if (!ownerId) return;
  const member = await dbOne(
    "SELECT 1 FROM organization_members WHERE organization_id = $1 AND user_id = $2",
    [orgId, ownerId],
  );
  if (!member) throw new Error("Owner is not a member of this organization");
}

/**
 * Replaces a task's labels with the given set, validating every label belongs to
 * the org. Runs inside the caller's transaction.
 * @param {string[]} labelIds - Full desired set (empty clears all)
 */
async function setTaskLabelsTx(tx: DbExecutor, orgId: string, taskId: string, labelIds: string[]): Promise<void> {
  const unique = [...new Set(labelIds)];
  if (unique.length) {
    const valid = await dbQuery<{ id: string }>(
      "SELECT id FROM labels WHERE organization_id = $1 AND id = ANY($2::uuid[])",
      [orgId, unique], tx,
    );
    if (valid.length !== unique.length) throw new Error("One or more labels are not in this organization");
  }
  await dbQuery("DELETE FROM task_labels WHERE task_id = $1", [taskId], tx);
  if (unique.length) {
    await dbQuery(
      `INSERT INTO task_labels (task_id, label_id)
       SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
      [taskId, unique], tx,
    );
  }
}

/**
 * Appends to the status history that burndown, cumulative flow and cycle time
 * read from. Every status transition must go through here — a chart is only as
 * honest as its event log.
 */
async function recordStatusEvent(
  tx: DbExecutor,
  task: { id: string; tenantId: string; teamId: string; sprintId: string | null; points: number },
  fromStatus: StoryStatus | null,
  toStatus: StoryStatus,
  changedBy: string | null,
): Promise<void> {
  await dbQuery(
    `INSERT INTO task_status_events (organization_id, team_id, task_id, sprint_id, from_status, to_status, points, changed_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [task.tenantId, task.teamId, task.id, task.sprintId, fromStatus, toStatus, task.points, changedBy],
    tx,
  );
}

/** Keeps sprint_items in step with tasks.sprint_id inside the caller's transaction. */
async function syncSprintItem(
  tx: DbExecutor,
  taskId: string,
  sprintId: string | null,
  status: StoryStatus,
): Promise<void> {
  await dbQuery("DELETE FROM sprint_items WHERE task_id = $1 AND ($2::uuid IS NULL OR sprint_id <> $2)", [taskId, sprintId], tx);
  if (sprintId) {
    await dbQuery(
      `INSERT INTO sprint_items (sprint_id, task_id, status) VALUES ($1, $2, $3)
       ON CONFLICT (sprint_id, task_id) DO UPDATE SET status = EXCLUDED.status`,
      [sprintId, taskId, status],
      tx,
    );
  }
}

/** Creates task at the top of the team's backlog. */
export async function createTask(orgId: string, data: {
  title: string; teamId: string; epicId: string; ownerId: string;
  sprintId?: string | null; points?: number; priority?: number;
  description?: string; status?: StoryStatus; type?: TaskType;
  labelIds?: string[]; createdById?: string; dueDate?: string | null;
}) {
  const epic = await getEpic(data.epicId);
  if (!epic || epic.tenantId !== orgId || epic.teamId !== data.teamId) {
    throw new Error("Epic not found on this team");
  }
  if (data.sprintId) {
    const sprint = await dbOne(
      "SELECT 1 FROM sprints WHERE id = $1 AND organization_id = $2 AND team_id = $3",
      [data.sprintId, orgId, data.teamId],
    );
    if (!sprint) throw new Error("Sprint not found on this team");
  }
  await assertOwnerInOrg(orgId, data.ownerId);
  const status = data.status ?? "todo";
  const type = data.type ?? "feature";
  const newId = await withTransaction(async (tx) => {
    // New work lands at the top of the backlog where it will actually be seen.
    const top = await dbOne<{ min_rank: string | null }>(
      "SELECT MIN(rank)::text AS min_rank FROM tasks WHERE team_id = $1",
      [data.teamId],
      tx,
    );
    const rank = (top?.min_rank != null ? Number(top.min_rank) : 0) - 1000;

    await ensureTeamTaskPrefix(orgId, data.teamId, tx);

    // Allocate the next human key by advancing the team's counter under the row
    // lock the UPDATE...RETURNING takes — concurrent creates can't collide.
    const seqRow = await dbOne<{ task_counter: number; task_prefix: string }>(
      "UPDATE teams SET task_counter = task_counter + 1 WHERE id = $1 RETURNING task_counter, task_prefix",
      [data.teamId],
      tx,
    );
    if (!seqRow?.task_prefix) throw new Error("Team task prefix missing after allocation");
    const taskNumber = seqRow.task_counter;
    const taskKey = `${seqRow.task_prefix}-${taskNumber}`;

    const creator = data.createdById ?? data.ownerId ?? null;
    const row = await dbOne(
      `INSERT INTO tasks (organization_id, team_id, epic_id, sprint_id, title, description, owner_id, points, priority, status, rank, type, created_by, updated_by, task_number, task_key, due_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING *`,
      [orgId, data.teamId, data.epicId, data.sprintId ?? null, data.title, data.description?.trim() ?? "",
        data.ownerId, data.points ?? 0, data.priority ?? 0, status, rank, type,
        creator, creator, taskNumber, taskKey, data.dueDate ?? null],
      tx,
    );
    if (!row) throw new Error("Failed to create task");
    const task = mapTask(row);
    await syncSprintItem(tx, task.id, task.sprintId, status);
    await recordStatusEvent(tx, task, null, status, data.createdById ?? data.ownerId ?? null);
    if (data.labelIds?.length) {
      await setTaskLabelsTx(tx, orgId, task.id, data.labelIds);
    }
    return task.id;
  });
  // Re-read so labels/key are fully hydrated on the returned object.
  return (await getStory(newId))!;
}

/**
 * Updates task (org-scoped; reparent targets must live in the same org+team).
 *
 * `sprintId` is deliberately NOT COALESCEd: an explicit null has to mean "send
 * this back to the backlog". Treating null as "no change" made de-scoping and
 * sprint carry-over impossible at any layer.
 *
 * @param {string} id - Task id
 * @param {string} orgId - Tenant
 * @param {object} updates - Only supplied keys are written
 * @param {string} [actorId] - Who made the change, for the status history
 * @returns {Promise<Story|null>} Updated task, or null when not found in org
 */
export async function updateStory(id: string, orgId: string, updates: Partial<{
  title: string; description: string; status: StoryStatus; ownerId: string; sprintId: string | null;
  points: number; priority: number; epicId: string; type: TaskType; labelIds: string[]; dueDate: string | null;
}>, actorId?: string) {
  const existing = await dbOne<{ team_id: string; status: StoryStatus; sprint_id: string | null; points: number }>(
    "SELECT team_id, status, sprint_id, points FROM tasks WHERE id = $1 AND organization_id = $2", [id, orgId],
  );
  if (!existing) return null;
  if (updates.epicId) {
    const epic = await dbOne(
      "SELECT 1 FROM epics WHERE id = $1 AND organization_id = $2 AND team_id = $3",
      [updates.epicId, orgId, existing.team_id],
    );
    if (!epic) throw new Error("Epic not found on this team");
  }
  if (updates.sprintId) {
    const sprint = await dbOne(
      "SELECT 1 FROM sprints WHERE id = $1 AND organization_id = $2 AND team_id = $3",
      [updates.sprintId, orgId, existing.team_id],
    );
    if (!sprint) throw new Error("Sprint not found on this team");
  }
  await assertOwnerInOrg(orgId, updates.ownerId);

  const setSprint = "sprintId" in updates;
  const setDue = "dueDate" in updates;
  const found = await withTransaction(async (tx) => {
    const row = await dbOne(
      `UPDATE tasks SET
         title = COALESCE($3, title),
         status = COALESCE($4, status),
         owner_id = COALESCE($5, owner_id),
         sprint_id = CASE WHEN $11 THEN $6 ELSE sprint_id END,
         points = COALESCE($7, points),
         priority = COALESCE($8, priority),
         epic_id = COALESCE($9, epic_id),
         description = COALESCE($10, description),
         type = COALESCE($12, type),
         due_date = CASE WHEN $13 THEN $14 ELSE due_date END,
         updated_by = COALESCE($15, updated_by),
         updated_at = NOW()
       WHERE id = $1 AND organization_id = $2 RETURNING *`,
      [id, orgId, updates.title ?? null, updates.status ?? null, updates.ownerId ?? null,
        updates.sprintId ?? null, updates.points ?? null, updates.priority ?? null, updates.epicId ?? null,
        updates.description ?? null, setSprint, updates.type ?? null, setDue, updates.dueDate ?? null,
        actorId ?? null],
      tx,
    );
    if (!row) return false;
    const task = mapTask(row);

    if (updates.labelIds) {
      await setTaskLabelsTx(tx, orgId, task.id, updates.labelIds);
    }
    // sprint_items was previously only ever written at creation, so velocity
    // silently ignored anything moved into a sprint afterwards.
    if (setSprint || updates.status) {
      await syncSprintItem(tx, task.id, task.sprintId, task.status);
    }
    if (updates.status && updates.status !== existing.status) {
      await recordStatusEvent(tx, task, existing.status, updates.status, actorId ?? null);
    }
    return true;
  });
  if (!found) return null;
  // Re-read so labels/key are fully hydrated (RETURNING * omits the labels join).
  return getStory(id);
}

/**
 * Moves a task to a new backlog position by writing a single fractional rank
 * between its new neighbours.
 * @param {string} id - Task being moved
 * @param {string} orgId - Tenant
 * @param {string|null} beforeId - Task it should sit after (null = top)
 * @param {string|null} afterId - Task it should sit before (null = bottom)
 * @returns {Promise<Story|null>} Repositioned task
 */
export async function reorderTask(id: string, orgId: string, beforeId: string | null, afterId: string | null) {
  const task = await dbOne<{ team_id: string }>(
    "SELECT team_id FROM tasks WHERE id = $1 AND organization_id = $2", [id, orgId],
  );
  if (!task) return null;

  const neighbourRank = async (neighbourId: string | null): Promise<number | null> => {
    if (!neighbourId) return null;
    const row = await dbOne<{ rank: string }>(
      "SELECT rank::text AS rank FROM tasks WHERE id = $1 AND organization_id = $2 AND team_id = $3",
      [neighbourId, orgId, task.team_id],
    );
    if (!row) throw new Error("Neighbouring task not found on this team");
    return Number(row.rank);
  };

  const [before, after] = await Promise.all([neighbourRank(beforeId), neighbourRank(afterId)]);
  if (before != null && after != null && before >= after) {
    throw new Error("Invalid drop position");
  }

  let rank: number;
  if (before == null && after == null) {
    rank = 0;
  } else if (before == null) {
    rank = after! - 1000;
  } else if (after == null) {
    rank = before + 1000;
  } else {
    rank = (before + after) / 2;
  }

  const row = await dbOne(
    "UPDATE tasks SET rank = $3, updated_at = NOW() WHERE id = $1 AND organization_id = $2 RETURNING id",
    [id, orgId, rank],
  );
  return row ? getStory(id) : null;
}

/**
 * Deletes a task. sprint_items and status events cascade via FK.
 * @returns {Promise<boolean>} Whether a row was removed
 */
export async function deleteTask(id: string, orgId: string): Promise<boolean> {
  const rows = await dbQuery(
    "DELETE FROM tasks WHERE id = $1 AND organization_id = $2 RETURNING id", [id, orgId],
  );
  return rows.length > 0;
}

/**
 * Deletes an epic and everything under it. Refuses when it still holds tasks
 * unless the caller opts into the cascade.
 * @param {boolean} [cascade] - Delete child tasks too
 */
export async function deleteEpic(id: string, orgId: string, cascade = false): Promise<boolean> {
  return withTransaction(async (tx) => {
    const count = await dbOne<{ c: string }>(
      "SELECT COUNT(*)::text AS c FROM tasks WHERE epic_id = $1 AND organization_id = $2", [id, orgId], tx,
    );
    if (Number(count?.c ?? 0) > 0 && !cascade) {
      throw new Error(`Epic still has ${count?.c} task(s). Move or delete them first.`);
    }
    const rows = await dbQuery(
      "DELETE FROM epics WHERE id = $1 AND organization_id = $2 RETURNING id", [id, orgId], tx,
    );
    return rows.length > 0;
  });
}

/**
 * Deletes a sprint. Tasks survive and fall back to the backlog rather than
 * being destroyed alongside the container.
 */
export async function deleteSprint(id: string, orgId: string): Promise<boolean> {
  return withTransaction(async (tx) => {
    await dbQuery(
      "UPDATE tasks SET sprint_id = NULL, updated_at = NOW() WHERE sprint_id = $1 AND organization_id = $2",
      [id, orgId], tx,
    );
    const rows = await dbQuery(
      "DELETE FROM sprints WHERE id = $1 AND organization_id = $2 RETURNING id", [id, orgId], tx,
    );
    return rows.length > 0;
  });
}

/**
 * Deletes a project. Epics and their tasks cascade at the FK level, so this is
 * destructive by design — callers must confirm with the user first.
 */
export async function deleteProject(id: string, orgId: string): Promise<boolean> {
  const rows = await dbQuery(
    "DELETE FROM projects WHERE id = $1 AND organization_id = $2 RETURNING id", [id, orgId],
  );
  return rows.length > 0;
}

/**
 * Moves every unfinished task out of a completed sprint. Returns the tasks that
 * were carried over so the UI can report what moved.
 * @param {string} sprintId - Sprint being closed
 * @param {string} orgId - Tenant
 * @param {string|null} targetSprintId - Sprint to carry into, or null for the backlog
 */
export async function carryOverSprint(sprintId: string, orgId: string, targetSprintId: string | null) {
  return withTransaction(async (tx) => {
    if (targetSprintId) {
      const target = await dbOne(
        `SELECT 1 FROM sprints s JOIN sprints src ON src.team_id = s.team_id
         WHERE s.id = $1 AND src.id = $2 AND s.organization_id = $3`,
        [targetSprintId, sprintId, orgId], tx,
      );
      if (!target) throw new Error("Target sprint not found on this team");
    }
    const moved = await dbQuery(
      `UPDATE tasks SET sprint_id = $3, updated_at = NOW()
       WHERE sprint_id = $1 AND organization_id = $2 AND status <> 'done'
       RETURNING *`,
      [sprintId, orgId, targetSprintId], tx,
    );
    for (const row of moved) {
      const task = mapTask(row);
      await syncSprintItem(tx, task.id, targetSprintId, task.status);
    }
    await dbQuery(
      "UPDATE sprints SET status = 'completed', updated_at = NOW() WHERE id = $1 AND organization_id = $2",
      [sprintId, orgId], tx,
    );
    return moved.map(r => mapTask(r));
  });
}

/** Sprints in org. */
export async function getSprints(orgId: string): Promise<Sprint[]> {
  const rows = await dbQuery(
    `SELECT s.*, t.name AS team_name FROM sprints s JOIN teams t ON t.id = s.team_id
     WHERE s.organization_id = $1 ORDER BY s.start_date DESC`,
    [orgId],
  );
  return rows.map(r => mapSprint(r, r.team_name as string));
}

/** Sprints by team. */
export async function getSprintsByTeam(teamId: string): Promise<Sprint[]> {
  const team = await getTeam(teamId);
  const rows = await dbQuery("SELECT * FROM sprints WHERE team_id = $1 ORDER BY start_date DESC", [teamId]);
  return rows.map(r => mapSprint(r, team?.name ?? ""));
}

/** Gets sprint. */
export async function getSprint(id: string): Promise<Sprint | null> {
  const row = await dbOne("SELECT s.*, t.name AS team_name FROM sprints s JOIN teams t ON t.id = s.team_id WHERE s.id = $1", [id]);
  if (!row) return null;
  return mapSprint(row, row.team_name as string);
}

/** Creates sprint. */
export async function createSprint(orgId: string, data: {
  teamId: string; name: string; startDate: string; endDate: string;
  goal?: string; status?: SprintStatus;
}) {
  await assertTeamInOrg(orgId, data.teamId);
  const team = await getTeam(data.teamId);
  const row = await dbOne(
    `INSERT INTO sprints (organization_id, team_id, name, goal, start_date, end_date, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [orgId, data.teamId, data.name, data.goal?.trim() ?? "", data.startDate, data.endDate, data.status ?? "planned"],
  );
  return row ? mapSprint(row, team?.name ?? "") : null;
}

/** Updates sprint. */
export async function updateSprint(id: string, orgId: string, updates: Partial<{
  name: string; goal: string; status: SprintStatus; startDate: string; endDate: string;
}>) {
  const sprint = await getSprint(id);
  if (!sprint) return null;
  const row = await dbOne(
    `UPDATE sprints SET name = COALESCE($3, name), goal = COALESCE($4, goal), status = COALESCE($5, status),
       start_date = COALESCE($6, start_date), end_date = COALESCE($7, end_date), updated_at = NOW()
     WHERE id = $1 AND organization_id = $2 RETURNING *`,
    [id, orgId, updates.name ?? null, updates.goal ?? null, updates.status ?? null, updates.startDate ?? null, updates.endDate ?? null],
  );
  return row ? mapSprint(row, sprint.team) : null;
}

/** Sprint board items. */
export async function getSprintItems(sprintId: string): Promise<SprintItem[]> {
  const rows = await dbQuery<{ id: string; sprint_id: string; task_id: string; status: StoryStatus }>(
    "SELECT id, sprint_id, task_id, status FROM sprint_items WHERE sprint_id = $1",
    [sprintId],
  );
  return rows.map(r => ({ id: r.id, sprintId: r.sprint_id, storyId: r.task_id, status: r.status }));
}

/** Updates sprint item status, bound to its sprint so a foreign item id is a no-op. */
export async function updateSprintItem(id: string, sprintId: string, updates: { status: StoryStatus }) {
  const row = await dbOne<{ id: string; sprint_id: string; task_id: string; status: StoryStatus }>(
    "UPDATE sprint_items SET status = $3 WHERE id = $1 AND sprint_id = $2 RETURNING id, sprint_id, task_id, status",
    [id, sprintId, updates.status],
  );
  if (!row) return null;
  return { id: row.id, sprintId: row.sprint_id, storyId: row.task_id, status: row.status };
}

/** Portfolio health summary. */
export async function getPortfolioHealthSummary(orgId: string) {
  const rows = await dbQuery<{ health_color: string; c: string }>(
    "SELECT health_color, COUNT(*)::text AS c FROM projects WHERE organization_id = $1 GROUP BY health_color",
    [orgId],
  );
  const map: Record<string, number> = { green: 0, amber: 0, red: 0 };
  for (const r of rows) map[r.health_color] = Number(r.c);
  const total = Object.values(map).reduce((a, b) => a + b, 0);
  return { onTrack: map.green, atRisk: map.amber, blocked: map.red, total };
}

/**
 * Returns the id of a team's root folder, creating it on first access.
 *
 * This replaces the synthetic `team-root-<uuid>` string ids: file_nodes.id is a
 * uuid column, so those were rejected by Postgres on every single file request.
 * The unique partial index added in 007 makes the upsert safe under concurrency.
 * @param {string} orgId - Tenant
 * @param {string} teamId - Team
 * @param {string} userId - Creator recorded on the folder
 * @returns {Promise<string>} Root folder id
 */
export async function ensureTeamRoot(orgId: string, teamId: string, userId: string): Promise<string> {
  const existing = await dbOne<{ id: string }>(
    "SELECT id FROM file_nodes WHERE organization_id = $1 AND team_id = $2 AND is_root AND project_id IS NULL",
    [orgId, teamId],
  );
  if (existing) return existing.id;
  const row = await dbOne<{ id: string }>(
    `INSERT INTO file_nodes (organization_id, team_id, parent_id, kind, name, uploaded_by, is_root)
     VALUES ($1, $2, NULL, 'folder', 'Files', $3, true)
     ON CONFLICT (organization_id, team_id) WHERE is_root AND project_id IS NULL
     DO UPDATE SET updated_at = NOW()
     RETURNING id`,
    [orgId, teamId, userId],
  );
  if (!row) throw new Error("Failed to create team file root");
  return row.id;
}

/**
 * Returns the id of a project's root folder, creating it on first access.
 * @returns {Promise<string>} Root folder id
 */
export async function ensureProjectRoot(orgId: string, projectId: string, userId: string): Promise<string> {
  const existing = await dbOne<{ id: string }>(
    "SELECT id FROM file_nodes WHERE organization_id = $1 AND project_id = $2 AND is_root",
    [orgId, projectId],
  );
  if (existing) return existing.id;
  const project = await dbOne<{ team_id: string }>(
    "SELECT team_id FROM projects WHERE id = $1 AND organization_id = $2", [projectId, orgId],
  );
  if (!project) throw new Error("Project not found in this organization");
  const row = await dbOne<{ id: string }>(
    `INSERT INTO file_nodes (organization_id, team_id, project_id, parent_id, kind, name, uploaded_by, is_root)
     VALUES ($1, $2, $3, NULL, 'folder', 'Files', $4, true)
     ON CONFLICT (organization_id, project_id) WHERE is_root AND project_id IS NOT NULL
     DO UPDATE SET updated_at = NOW()
     RETURNING id`,
    [orgId, project.team_id, projectId, userId],
  );
  if (!row) throw new Error("Failed to create project file root");
  return row.id;
}

/**
 * Display info for a profile. Deliberately returns no tenantId/role — this is
 * a global lookup and must never feed an authorization decision.
 */
export async function getUser(id: string): Promise<{ id: string; name: string; email: string } | undefined> {
  const p = await dbOne<{ id: string; email: string; full_name: string }>(
    "SELECT id, email, full_name FROM profiles WHERE id = $1", [id],
  );
  if (!p) return undefined;
  return { id: p.id, name: p.full_name, email: p.email };
}

/**
 * SQL fragment returning each member's team names and their highest team role.
 * Previously the app reported every non-admin as an "engineer" on team "" —
 * which meant the People and Resourcing pages showed a blank team for everyone
 * and the Portfolio owner filter could never list a PM.
 */
const MEMBER_SELECT = `
  SELECT p.id, p.email, p.full_name, om.role AS org_role,
         om.cost_rate, om.bill_rate, om.weekly_hours,
         COALESCE(ARRAY_AGG(t.name ORDER BY t.name) FILTER (WHERE t.name IS NOT NULL), '{}') AS team_names,
         BOOL_OR(tm.role = 'lead') AS is_lead,
         BOOL_OR(tm.role = 'contributor') AS is_contributor
  FROM organization_members om
  JOIN profiles p ON p.id = om.user_id
  LEFT JOIN team_members tm ON tm.user_id = om.user_id
  LEFT JOIN teams t ON t.id = tm.team_id AND t.organization_id = om.organization_id
  WHERE om.organization_id = $1`;

type MemberRow = {
  id: string; email: string; full_name: string; org_role: string;
  cost_rate: string | null; bill_rate: string | null; weekly_hours: string;
  team_names: string[]; is_lead: boolean | null; is_contributor: boolean | null;
};

function mapMember(r: MemberRow, orgId: string) {
  const role = r.org_role === "org_admin"
    ? "admin" as const
    : r.is_lead ? "pm" as const
      : r.is_contributor ? "engineer" as const
        : "viewer" as const;
  return {
    id: r.id,
    tenantId: orgId,
    name: r.full_name,
    email: r.email,
    role,
    orgRole: r.org_role as "org_admin" | "member",
    team: r.team_names.join(", "),
    teams: r.team_names,
    costRate: r.cost_rate != null ? Number(r.cost_rate) : null,
    billRate: r.bill_rate != null ? Number(r.bill_rate) : null,
    weeklyHours: Number(r.weekly_hours ?? 40),
  };
}

export type OrgMember = ReturnType<typeof mapMember>;

/** Org users with membership, real team names and effective role. */
export async function getUsers(orgId: string): Promise<OrgMember[]> {
  const rows = await dbQuery<MemberRow>(
    `${MEMBER_SELECT}
     GROUP BY p.id, p.email, p.full_name, om.role, om.cost_rate, om.bill_rate, om.weekly_hours
     ORDER BY p.full_name`,
    [orgId],
  );
  return rows.map(r => mapMember(r, orgId));
}

/** Finds user by name fragment. */
export async function getUserByName(orgId: string, name: string): Promise<OrgMember | undefined> {
  const row = await dbOne<MemberRow>(
    `${MEMBER_SELECT} AND LOWER(p.full_name) LIKE $2
     GROUP BY p.id, p.email, p.full_name, om.role, om.cost_rate, om.bill_rate, om.weekly_hours
     LIMIT 1`,
    [orgId, `%${name.toLowerCase()}%`],
  );
  return row ? mapMember(row, orgId) : undefined;
}

/**
 * Sets a member's cost/bill rate and weekly hours. Rates are what turn logged
 * hours into money — without them the whole financials surface is structurally
 * zero.
 * @param {number|null} costRate - null inherits the org default
 */
export async function updateMemberRates(orgId: string, userId: string, updates: {
  costRate?: number | null; billRate?: number | null; weeklyHours?: number;
}) {
  const setCost = "costRate" in updates;
  const setBill = "billRate" in updates;
  await dbQuery(
    `UPDATE organization_members SET
       cost_rate = CASE WHEN $3 THEN $4 ELSE cost_rate END,
       bill_rate = CASE WHEN $5 THEN $6 ELSE bill_rate END,
       weekly_hours = COALESCE($7, weekly_hours)
     WHERE organization_id = $1 AND user_id = $2`,
    [orgId, userId, setCost, updates.costRate ?? null, setBill, updates.billRate ?? null,
      updates.weeklyHours ?? null],
  );
}

/**
 * Effective rates for a member, falling back to the org defaults. A member row
 * with NULL rate inherits; 0 is a real value meaning unpaid/internal.
 * @returns {Promise<{costRate:number, billRate:number, currency:string}>} Rates
 */
export async function getEffectiveRates(orgId: string, userId: string) {
  const row = await dbOne<{ cost_rate: string | null; bill_rate: string | null; default_cost_rate: string; default_bill_rate: string; currency: string }>(
    `SELECT om.cost_rate, om.bill_rate, o.default_cost_rate, o.default_bill_rate, o.currency
     FROM organizations o
     LEFT JOIN organization_members om ON om.organization_id = o.id AND om.user_id = $2
     WHERE o.id = $1`,
    [orgId, userId],
  );
  return {
    costRate: Number(row?.cost_rate ?? row?.default_cost_rate ?? 0),
    billRate: Number(row?.bill_rate ?? row?.default_bill_rate ?? 0),
    currency: row?.currency ?? "USD",
  };
}

/** External ticket lookup. */
export async function getStoryByExternalTicketId(orgId: string, ticketId: string) {
  const row = await dbOne(
    `${TASK_SELECT} WHERE t.organization_id = $1 AND t.external_ticket_id = $2`,
    [orgId, ticketId],
  );
  return row ? mapTask(row) : undefined;
}
