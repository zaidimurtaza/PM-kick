import { tool } from "ai";
import { z } from "zod";
import {
  getTeams, getTeamBySlug, createTeam, addTeamMember, listTeamMembers,
  getUsers, getAllProjects, getProjectsByTeam, getProject, createProject, updateProject,
  getEpicsByTeam, getEpic, createEpic, updateEpic,
  getSprints, getSprintsByTeam, getSprint, createSprint, updateSprint,
  getTasksByTeam, getStory, getStoryByKey, createTask, updateStory, deleteTask,
  getTaskLinks, getChecklist, getMyWork, getNotifications,
  addChecklistItem, updateChecklistItem, addWatcher,
  createTaskLink, linkTaskFile, getTaskFiles,
  getIssues, createIssue, updateIssue, getCapacity, getProjectSpendSummary,
  createComment, listLabels, createLabel, ensureLabel,
  onStatusChanged, onTaskAssigned, onComment,
  getOrganization, updateOrganization, createInvitation,
} from "@/lib/store";
import { sendInviteEmail } from "@/lib/email/email.service";
import { dbOne } from "@/lib/db/query";
import {
  ApiError, assertTeamAccess, assertTeamLead, assertTeamWrite,
  badRequest, forbidden, notFound, rateLimit,
} from "@/lib/validate";
import { canAccess, canWriteWork, isOrgAdmin } from "@/lib/rbac";
import type {
  CurrentUser, EpicStatus, HealthColor, IssueSeverity, IssueStatus, IssueType,
  Lane, LabelColor, Project, ProjectStatus, SprintStatus, Story, StoryStatus,
  Team, TaskLinkType, TaskType, TeamRole,
} from "@/lib/types";
import { buildCalendarTools } from "@/lib/agent/calendar-tools";

/**
 * The agent's tool surface. Every tool receives the session user via closure
 * and re-asserts authorization with the same helpers the route handlers use
 * (`assertTeamWrite` / `assertTeamLead` / `isOrgAdmin`) — the model's claims
 * about scope are never trusted. RLS is bypassed by the pg pool, so these
 * app-layer checks ARE the security boundary.
 */

/** Row ceiling on list outputs so a big workspace cannot blow up the context. */
const LIST_CAP = 50;

const STORY_STATUSES = ["backlog", "todo", "in_progress", "done"] as const;
const TASK_TYPES = ["feature", "bug", "chore", "spike", "design", "research"] as const;
const LANES = ["now", "next", "later"] as const;
const LABEL_COLORS = ["amber", "blue", "green", "red", "violet", "cyan", "pink", "orange", "teal", "slate"] as const;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const dateField = (desc: string) => z.string().regex(DATE_RE, "YYYY-MM-DD").describe(desc);

/**
 * Tool schemas are compiled by the providers, and their JSON Schema validators
 * are stricter than JavaScript's. Groq compiles `pattern` with Go's RE2, which
 * has no lookahead — so zod's `.email()` (whose emitted pattern is full of
 * `(?!...)`) makes EVERY request 400, not just calls to the offending tool.
 * Keep tool patterns RE2-safe and do the precise checking here instead.
 */
const EMAIL_RE = /^[^\s@,;:<>()[\]\\"]+@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

/**
 * Validates an email in TypeScript rather than in the tool schema.
 * @param {string} value - Candidate address
 * @returns {string} Normalised address
 * @throws {ApiError} 400 when not a plausible address
 */
function requireEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) throw badRequest(`"${value}" is not a valid email address`);
  return email;
}

/**
 * Wraps a tool body so authorization/validation failures come back as a
 * `{ error }` payload the model can relay, instead of aborting the stream.
 */
function guarded<A>(fn: (args: A) => Promise<unknown>): (args: A) => Promise<unknown> {
  return async (args: A) => {
    try {
      return await fn(args);
    } catch (e) {
      if (e instanceof ApiError) return { error: e.message };
      if (e instanceof Error && e.message) return { error: e.message };
      const code = (e as { code?: string } | null)?.code;
      if (code === "23505") return { error: "That record already exists" };
      if (code === "23503") return { error: "A referenced record does not exist" };
      if (code === "22P02") return { error: "Malformed id" };
      console.error("[agent tool] unhandled:", e);
      return { error: "The operation failed unexpectedly." };
    }
  };
}

function capList<T>(rows: T[]): { rows: T[]; truncated: boolean; total: number } {
  return { rows: rows.slice(0, LIST_CAP), truncated: rows.length > LIST_CAP, total: rows.length };
}

/** Team by slug or (case-insensitive) name, always inside the caller's org. */
async function resolveTeam(user: CurrentUser, ref: string): Promise<Team> {
  const bySlug = await getTeamBySlug(user.tenantId, ref.trim().toLowerCase());
  if (bySlug) return bySlug;
  const teams = await getTeams(user.tenantId);
  const byName = teams.filter(t => t.name.toLowerCase() === ref.trim().toLowerCase());
  if (byName.length === 1) return byName[0];
  const known = teams.map(t => `${t.name} (${t.slug})`).join(", ");
  throw notFound(`Team "${ref}" not found. Teams in this workspace: ${known || "none"}`);
}

/** Member by exact id/email or fuzzy name; ambiguity is an error, not a guess. */
async function resolveMember(user: CurrentUser, ref: string) {
  const members = await getUsers(user.tenantId);
  const needle = ref.trim().toLowerCase();
  if (needle === "me" || needle === user.name.toLowerCase() || needle === user.email.toLowerCase()) {
    return members.find(m => m.id === user.id)
      ?? { id: user.id, name: user.name, email: user.email };
  }
  const exact = members.find(m => m.id === ref || m.email.toLowerCase() === needle || m.name.toLowerCase() === needle);
  if (exact) return exact;
  const partial = members.filter(m => m.name.toLowerCase().includes(needle));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    throw badRequest(`"${ref}" matches several people: ${partial.map(m => m.name).join(", ")}. Be more specific.`);
  }
  throw notFound(`No workspace member matches "${ref}".`);
}

/** Task by human key (ENG-142) or uuid, tenant-checked. */
async function resolveTask(user: CurrentUser, ref: string): Promise<Story> {
  const trimmed = ref.trim();
  const byKey = await getStoryByKey(user.tenantId, trimmed.toUpperCase());
  if (byKey) return byKey;
  if (/^[0-9a-f-]{36}$/i.test(trimmed)) {
    const byId = await getStory(trimmed);
    if (byId && byId.tenantId === user.tenantId) return byId;
  }
  throw notFound(`Task "${ref}" not found in this workspace.`);
}

function compactTask(s: Story, userNames: Map<string, string>) {
  return {
    key: s.taskKey, title: s.title, status: s.status, type: s.type,
    priority: s.priority, points: s.points,
    owner: userNames.get(s.ownerId) ?? null,
    sprintId: s.sprintId, epicId: s.epicId, dueDate: s.dueDate,
    labels: s.labels?.map(l => l.name) ?? [],
  };
}

function compactProject(p: Project, withBudget: boolean, userNames: Map<string, string>) {
  const base = {
    id: p.id, name: p.name, status: p.status, health: p.healthColor,
    owner: userNames.get(p.ownerId) ?? null, teamId: p.teamId,
    startDate: p.startDate, targetDate: p.targetDate, description: p.description,
  };
  return withBudget ? { ...base, budgetTotal: p.budgetTotal, budgetSpent: p.budgetSpent } : base;
}

async function userNameMap(orgId: string): Promise<Map<string, string>> {
  const users = await getUsers(orgId);
  return new Map(users.map(u => [u.id, u.name]));
}

async function readOrgSettings(orgId: string) {
  const org = await getOrganization(orgId);
  if (!org) throw notFound("Workspace not found");
  const row = await dbOne<{ currency: string; default_cost_rate: string; default_bill_rate: string }>(
    "SELECT currency, default_cost_rate, default_bill_rate FROM organizations WHERE id = $1",
    [orgId],
  );
  return {
    name: org.name, slug: org.slug, plan: org.plan,
    currency: row?.currency ?? "USD",
    defaultCostRate: Number(row?.default_cost_rate ?? 0),
    defaultBillRate: Number(row?.default_bill_rate ?? 0),
  };
}

/** Builds the tool set bound to one authenticated user. */
export function buildAgentTools(user: CurrentUser) {
  const orgId = user.tenantId;
  const financialsAllowed = canAccess(user.role, "financials");

  /**
   * Sprint by name/id within a team. "backlog"/"none" → null (unscheduled);
   * "current"/"active"/"this sprint" → the team's active sprint, which is what
   * a person means when they say "add this to the sprint" without naming one.
   */
  async function resolveSprintId(teamId: string, ref: string | undefined): Promise<string | null | undefined> {
    if (ref === undefined) return undefined;
    const needle = ref.trim().toLowerCase();
    if (needle === "" || needle === "backlog" || needle === "none") return null;
    const sprints = await getSprintsByTeam(teamId);
    if (["current", "active", "this sprint", "current sprint", "active sprint"].includes(needle)) {
      const active = sprints.find(s => s.status === "active");
      if (!active) throw notFound("That team has no active sprint. Name one, or use 'backlog'.");
      return active.id;
    }
    const match = sprints.find(s => s.id === ref || s.name.toLowerCase() === needle)
      ?? sprints.find(s => s.name.toLowerCase().includes(needle));
    if (!match) {
      throw notFound(`Sprint "${ref}" not found in that team. Sprints: ${sprints.map(s => `${s.name} (${s.status})`).join(", ") || "none"}`);
    }
    return match.id;
  }

  /**
   * Epic by title/id within a team. Falls back to the team's single epic when
   * there is only one; otherwise refuses and lists the options rather than
   * silently dumping work into whichever epic happened to sort first.
   */
  async function resolveEpicId(teamId: string, teamName: string, ref: string | undefined): Promise<string> {
    const epics = await getEpicsByTeam(teamId);
    if (epics.length === 0) {
      throw badRequest(`Team ${teamName} has no epics yet — create one first with create_epic.`);
    }
    if (!ref) {
      if (epics.length === 1) return epics[0].id;
      const active = epics.filter(e => e.status === "active");
      if (active.length === 1) return active[0].id;
      throw badRequest(
        `Which epic should this go under in ${teamName}? Options: ${epics.map(e => `"${e.title}" (${e.status}/${e.lane})`).join(", ")}`,
      );
    }
    const needle = ref.trim().toLowerCase();
    const match = epics.find(e => e.id === ref || e.title.toLowerCase() === needle)
      ?? epics.find(e => e.title.toLowerCase().includes(needle));
    if (!match) {
      throw notFound(`Epic "${ref}" not found in ${teamName}. Epics: ${epics.map(e => e.title).join(", ")}`);
    }
    return match.id;
  }

  return {
    // ------------------------------------------------------------------ reads

    list_teams: tool({
      description: "List all teams in the workspace with the current user's role in each.",
      inputSchema: z.object({}),
      execute: guarded(async () => {
        const teams = await getTeams(orgId);
        return teams.map(t => ({
          name: t.name, slug: t.slug,
          myRole: user.orgRole === "org_admin" ? "lead" : (user.teams?.find(x => x.id === t.id)?.role ?? "not a member"),
        }));
      }),
    }),

    list_members: tool({
      description: "List all people in the workspace (name, email, org role, team).",
      inputSchema: z.object({}),
      execute: guarded(async () => {
        const members = await getUsers(orgId);
        return capList(members.map(m => ({ name: m.name, email: m.email, role: m.role, team: m.team })));
      }),
    }),

    list_projects: tool({
      description: "List projects (initiatives with health, timeline, budget). Optionally filter by team.",
      inputSchema: z.object({
        team: z.string().optional().describe("Team slug or name to filter by"),
      }),
      execute: guarded(async ({ team }) => {
        const names = await userNameMap(orgId);
        let projects: Project[];
        if (team) {
          const t = await resolveTeam(user, team);
          assertTeamAccess(user, t.id);
          projects = await getProjectsByTeam(orgId, t.id);
        } else {
          projects = await getAllProjects(orgId);
        }
        return capList(projects.map(p => compactProject(p, financialsAllowed, names)));
      }),
    }),

    list_epics: tool({
      description: "List epics for a team (roadmap chunks grouped in now/next/later lanes).",
      inputSchema: z.object({
        team: z.string().describe("Team slug or name"),
      }),
      execute: guarded(async ({ team }) => {
        const t = await resolveTeam(user, team);
        assertTeamAccess(user, t.id);
        const epics = await getEpicsByTeam(t.id);
        return capList(epics.map(e => ({
          id: e.id, title: e.title, status: e.status, lane: e.lane, projectId: e.projectId,
        })));
      }),
    }),

    list_sprints: tool({
      description: "List sprints, optionally for one team or by status.",
      inputSchema: z.object({
        team: z.string().optional().describe("Team slug or name"),
        status: z.enum(["planned", "active", "completed"]).optional(),
      }),
      execute: guarded(async ({ team, status }) => {
        let sprints = team
          ? await getSprintsByTeam((await resolveTeam(user, team)).id)
          : await getSprints(orgId);
        if (status) sprints = sprints.filter(s => s.status === status);
        return capList(sprints.map(s => ({
          id: s.id, name: s.name, team: s.team, status: s.status,
          startDate: s.startDate, endDate: s.endDate, goal: s.goal,
        })));
      }),
    }),

    list_tasks: tool({
      description: "List tasks for a team, filterable by status, sprint (name, id, or 'backlog'), or epic.",
      inputSchema: z.object({
        team: z.string().optional().describe("Team slug or name; defaults to the user's primary team"),
        status: z.enum(STORY_STATUSES).optional(),
        sprint: z.string().optional().describe("Sprint name/id, or 'backlog' for unscheduled tasks"),
        epicId: z.string().optional(),
      }),
      execute: guarded(async ({ team, status, sprint, epicId }) => {
        const teamRef = team ?? user.teams?.[0]?.slug;
        if (!teamRef) return { error: "You are not a member of any team. Specify a team explicitly." };
        const t = await resolveTeam(user, teamRef);
        assertTeamAccess(user, t.id);
        const sprintId = await resolveSprintId(t.id, sprint);
        const tasks = await getTasksByTeam(t.id, {
          status, epicId,
          sprintId: sprintId === null ? "none" : sprintId,
        });
        const names = await userNameMap(orgId);
        return { team: t.name, ...capList(tasks.map(s => compactTask(s, names))) };
      }),
    }),

    get_task: tool({
      description: "Get one task's full detail by key (e.g. ENG-142), including checklist and linked tasks.",
      inputSchema: z.object({
        key: z.string().describe("Task key like ENG-142, or task id"),
      }),
      execute: guarded(async ({ key }) => {
        const s = await resolveTask(user, key);
        assertTeamAccess(user, s.teamId);
        const [names, links, checklist] = await Promise.all([
          userNameMap(orgId), getTaskLinks(s.id, orgId), getChecklist(orgId, s.id),
        ]);
        return {
          ...compactTask(s, names),
          description: s.description,
          createdBy: names.get(s.createdById) ?? null,
          updatedAt: s.updatedAt,
          checklist: checklist.map(c => ({ body: c.body, done: c.done })),
          links: links.map(l => ({ type: l.type, direction: l.direction, task: `${l.task.taskKey} ${l.task.title}` })),
          ...(financialsAllowed ? { actualHours: s.actualHours, actualCost: s.actualCost } : {}),
        };
      }),
    }),

    my_work: tool({
      description: "List the current user's open tasks across all teams, most urgent first.",
      inputSchema: z.object({}),
      execute: guarded(async () => capList(await getMyWork(orgId, user.id))),
    }),

    list_issues: tool({
      description: "List issues (bugs, blockers, requests, complaints), filterable by type and status.",
      inputSchema: z.object({
        type: z.enum(["bug", "request", "complaint", "blocker"]).optional(),
        status: z.enum(["open", "in_progress", "resolved", "closed"]).optional(),
      }),
      execute: guarded(async ({ type, status }) => {
        let issues = await getIssues(orgId, { type, status });
        // Same visibility rule as the issues page: viewers see customer-facing types only.
        if (user.role === "viewer") issues = issues.filter(i => i.type === "complaint" || i.type === "request");
        const names = await userNameMap(orgId);
        return capList(issues.map(i => ({
          id: i.id, title: i.title, type: i.type, severity: i.severity, status: i.status,
          owner: names.get(i.ownerId) ?? null, createdAt: i.createdAt,
        })));
      }),
    }),

    list_labels: tool({
      description: "List task labels available in the workspace.",
      inputSchema: z.object({}),
      execute: guarded(async () => {
        const labels = await listLabels(orgId);
        return labels.map(l => ({ name: l.name, color: l.color, usageCount: l.usageCount }));
      }),
    }),

    list_notifications: tool({
      description: "List the current user's recent notifications.",
      inputSchema: z.object({
        unreadOnly: z.boolean().optional(),
      }),
      execute: guarded(async ({ unreadOnly }) => {
        const rows = await getNotifications(orgId, user.id, { unreadOnly, limit: 20 });
        return rows.map(n => ({
          type: n.type, actor: n.actorName, body: n.body, task: n.taskKey, read: !!n.readAt, at: n.createdAt,
        }));
      }),
    }),

    get_capacity: tool({
      description: "Get sprint capacity (hours assigned vs available per person). Useful for 'who is over capacity'.",
      inputSchema: z.object({
        sprintId: z.string().optional().describe("Limit to one sprint"),
      }),
      execute: guarded(async ({ sprintId }) => {
        const [rows, names] = await Promise.all([getCapacity(orgId, sprintId), userNameMap(orgId)]);
        return capList(rows.map(c => ({
          person: names.get(c.userId) ?? c.userId, sprintId: c.sprintId,
          hoursAssigned: c.hoursAssigned, hoursAvailable: c.hoursAvailable,
          overCapacity: c.hoursAssigned > c.hoursAvailable,
        })));
      }),
    }),

    financial_summary: tool({
      description: "Budget vs actual spend per project (admin/PM only). Spend comes from logged time entries.",
      inputSchema: z.object({}),
      execute: guarded(async () => {
        if (!financialsAllowed) throw forbidden("Financial data is not available for your role");
        const [spend, projects, settings] = await Promise.all([
          getProjectSpendSummary(orgId), getAllProjects(orgId), readOrgSettings(orgId),
        ]);
        const spendByProject = new Map(spend.map(r => [r.project_id, r]));
        return {
          currency: settings.currency,
          projects: projects.map(p => {
            const s = spendByProject.get(p.id);
            return {
              name: p.name, status: p.status, health: p.healthColor,
              budgetTotal: p.budgetTotal, budgetSpent: p.budgetSpent,
              loggedHours: Number(s?.hours ?? 0), loggedCost: Number(s?.cost ?? 0),
              billed: Number(s?.billed ?? 0),
            };
          }),
        };
      }),
    }),

    get_workspace_settings: tool({
      description: "Read workspace settings: name, plan, currency, default rates (admin/PM only).",
      inputSchema: z.object({}),
      execute: guarded(async () => {
        if (!financialsAllowed) throw forbidden("Workspace settings are not available for your role");
        return readOrgSettings(orgId);
      }),
    }),

    // ----------------------------------------------------------------- writes

    create_team: tool({
      description: "Create a new team. The current user becomes its lead.",
      inputSchema: z.object({
        name: z.string().min(1).max(100),
      }),
      execute: guarded(async ({ name }) => {
        // Same gate as POST /api/teams: admins and PMs only.
        if (user.role !== "admin" && user.role !== "pm") throw forbidden("Only admins and PMs can create teams");
        const team = await createTeam(orgId, name.trim(), user.id);
        return {
          created: true,
          name: team.name,
          slug: team.slug,
          taskPrefix: team.taskPrefix,
          note: "New tasks in this team will use keys like PREFIX-1, PREFIX-2.",
        };
      }),
    }),

    create_project: tool({
      description: "Create a project (initiative) under a team. Requires team lead. A starter 'Backlog' epic is created automatically.",
      inputSchema: z.object({
        team: z.string().describe("Team slug or name"),
        name: z.string().min(1).max(200),
        owner: z.string().optional().describe("Owner name/email; defaults to the current user"),
        targetDate: dateField("Target date").optional(),
        description: z.string().max(5000).optional(),
        budgetTotal: z.number().min(0).max(1_000_000_000).optional(),
      }),
      execute: guarded(async ({ team, name, owner, targetDate, description, budgetTotal }) => {
        const t = await resolveTeam(user, team);
        assertTeamLead(user, t.id);
        const ownerId = owner ? (await resolveMember(user, owner)).id : user.id;
        const project = await createProject(orgId, {
          name: name.trim(), teamId: t.id, ownerId,
          targetDate: targetDate ?? null, description, budgetTotal,
        });
        return { created: true, id: project.id, name: project.name, team: t.name };
      }),
    }),

    update_project: tool({
      description: "Update a project's status, health, dates, owner, budget, or description. Requires team lead.",
      inputSchema: z.object({
        projectId: z.string().describe("Project id (from list_projects)"),
        name: z.string().min(1).max(200).optional(),
        status: z.enum(["active", "completed", "on_hold", "planning"]).optional(),
        health: z.enum(["green", "amber", "red"]).optional(),
        targetDate: dateField("New target date").optional(),
        owner: z.string().optional().describe("New owner name/email"),
        description: z.string().max(5000).optional(),
        budgetTotal: z.number().min(0).max(1_000_000_000).optional(),
      }),
      execute: guarded(async ({ projectId, name, status, health, targetDate, owner, description, budgetTotal }) => {
        const project = await getProject(projectId);
        if (!project || project.tenantId !== orgId) throw notFound("Project not found");
        assertTeamLead(user, project.teamId);
        const ownerId = owner ? (await resolveMember(user, owner)).id : undefined;
        const updated = await updateProject(projectId, orgId, {
          name: name?.trim(), status: status as ProjectStatus | undefined,
          healthColor: health as HealthColor | undefined,
          targetDate, ownerId, description, budgetTotal,
        });
        return { updated: true, name: updated?.name ?? project.name };
      }),
    }),

    create_epic: tool({
      description: "Create an epic in a team (optionally attached to a project and roadmap lane). Requires team lead.",
      inputSchema: z.object({
        team: z.string().describe("Team slug or name"),
        title: z.string().min(1).max(300),
        description: z.string().max(5000).optional(),
        projectId: z.string().optional(),
        lane: z.enum(LANES).optional(),
        status: z.enum(["planned", "active", "done"]).optional(),
      }),
      execute: guarded(async ({ team, title, description, projectId, lane, status }) => {
        const t = await resolveTeam(user, team);
        assertTeamLead(user, t.id);
        const epic = await createEpic(orgId, {
          teamId: t.id, title: title.trim(), description,
          projectId: projectId ?? null,
          lane: lane as Lane | undefined, status: status as EpicStatus | undefined,
        });
        if (!epic) throw badRequest("Epic creation failed");
        return { created: true, id: epic.id, title: epic.title, team: t.name };
      }),
    }),

    update_epic: tool({
      description: "Update an epic's title, status, lane, or project. Requires team lead.",
      inputSchema: z.object({
        epicId: z.string(),
        title: z.string().min(1).max(300).optional(),
        description: z.string().max(5000).optional(),
        status: z.enum(["planned", "active", "done"]).optional(),
        lane: z.enum(LANES).optional(),
        projectId: z.string().optional(),
      }),
      execute: guarded(async ({ epicId, title, description, status, lane, projectId }) => {
        const epic = await getEpic(epicId);
        if (!epic || epic.tenantId !== orgId) throw notFound("Epic not found");
        assertTeamLead(user, epic.teamId);
        const updated = await updateEpic(epicId, orgId, {
          title: title?.trim(), description,
          status: status as EpicStatus | undefined, lane: lane as Lane | undefined,
          projectId,
        });
        return { updated: true, title: updated?.title ?? epic.title };
      }),
    }),

    create_sprint: tool({
      description: "Create a sprint for a team. Requires team lead.",
      inputSchema: z.object({
        team: z.string().describe("Team slug or name"),
        name: z.string().min(1).max(120),
        startDate: dateField("Sprint start"),
        endDate: dateField("Sprint end"),
        goal: z.string().max(1000).optional(),
        status: z.enum(["planned", "active"]).optional(),
      }),
      execute: guarded(async ({ team, name, startDate, endDate, goal, status }) => {
        const t = await resolveTeam(user, team);
        assertTeamLead(user, t.id);
        if (endDate <= startDate) throw badRequest("endDate must be after startDate");
        const sprint = await createSprint(orgId, {
          teamId: t.id, name: name.trim(), startDate, endDate, goal,
          status: status as SprintStatus | undefined,
        });
        if (!sprint) throw badRequest("Sprint creation failed");
        return { created: true, id: sprint.id, name: sprint.name, team: t.name };
      }),
    }),

    update_sprint: tool({
      description: "Update a sprint's name, goal, dates, or status (planned/active/completed). Requires team lead.",
      inputSchema: z.object({
        sprintId: z.string(),
        name: z.string().min(1).max(120).optional(),
        goal: z.string().max(1000).optional(),
        status: z.enum(["planned", "active", "completed"]).optional(),
        startDate: dateField("New start").optional(),
        endDate: dateField("New end").optional(),
      }),
      execute: guarded(async ({ sprintId, name, goal, status, startDate, endDate }) => {
        const sprint = await getSprint(sprintId);
        if (!sprint || sprint.tenantId !== orgId) throw notFound("Sprint not found");
        assertTeamLead(user, sprint.teamId);
        const updated = await updateSprint(sprintId, orgId, {
          name: name?.trim(), goal, status: status as SprintStatus | undefined, startDate, endDate,
        });
        return { updated: true, name: updated?.name ?? sprint.name };
      }),
    }),

    create_task: tool({
      description: "Create a fully-formed task in a team: epic, sprint, assignee, estimate, labels and acceptance-criteria checklist in one call. Requires contributor or lead in that team. Prefer filling epic, sprint and checklist rather than leaving them empty.",
      inputSchema: z.object({
        team: z.string().describe("Team slug or name"),
        title: z.string().min(1).max(300),
        description: z.string().max(10000).optional().describe("Markdown context: what and why"),
        epic: z.string().optional().describe("Epic title or id. Omit only when the team has one obvious epic — otherwise this errors and lists the choices"),
        sprint: z.string().optional().describe("Sprint name/id, 'current' for the team's active sprint, or 'backlog' to leave unscheduled"),
        owner: z.string().optional().describe("Assignee name/email; defaults to the current user"),
        type: z.enum(TASK_TYPES).optional(),
        status: z.enum(STORY_STATUSES).optional(),
        points: z.number().int().min(0).max(100).optional().describe("Story points estimate"),
        priority: z.number().int().min(0).max(10).optional(),
        dueDate: dateField("Due date").optional(),
        labels: z.array(z.string().max(50)).max(10).optional().describe("Label names; created if missing"),
        checklist: z.array(z.string().min(1).max(500)).max(20).optional()
          .describe("Acceptance criteria / subtasks, one per line. Add these whenever the request implies 'done' conditions"),
      }),
      execute: guarded(async ({ team, title, description, epic, sprint, owner, type, status, points, priority, dueDate, labels, checklist }) => {
        const t = await resolveTeam(user, team);
        assertTeamWrite(user, t.id);
        const epicId = await resolveEpicId(t.id, t.name, epic);
        const ownerId = owner ? (await resolveMember(user, owner)).id : user.id;
        const sprintId = await resolveSprintId(t.id, sprint);
        const labelIds: string[] = [];
        for (const name of labels ?? []) labelIds.push((await ensureLabel(orgId, name)).id);
        const task = await createTask(orgId, {
          title: title.trim(), teamId: t.id, epicId, ownerId,
          sprintId: sprintId ?? null, description,
          type: type as TaskType | undefined, status: status as StoryStatus | undefined,
          points, priority, dueDate: dueDate ?? null,
          labelIds: labelIds.length ? labelIds : undefined,
          createdById: user.id,
        });
        for (const item of checklist ?? []) await addChecklistItem(orgId, task.id, item);
        if (ownerId !== user.id) {
          await onTaskAssigned(orgId, { id: task.id, taskKey: task.taskKey, title: task.title }, ownerId, user.id);
        }
        const [epicRow, sprintRow] = await Promise.all([
          getEpic(epicId),
          sprintId ? getSprint(sprintId) : Promise.resolve(null),
        ]);
        // Echo back what was actually attached so the model reports specifics
        // instead of claiming more than it did.
        return {
          created: true, key: task.taskKey, title: task.title, team: t.name,
          epic: epicRow?.title ?? null,
          sprint: sprintRow?.name ?? "backlog",
          points: task.points, checklistItems: checklist?.length ?? 0,
          labels: labels ?? [],
        };
      }),
    }),

    add_checklist_items: tool({
      description: "Add acceptance-criteria / subtask checklist items to an existing task.",
      inputSchema: z.object({
        key: z.string().describe("Task key like ENG-142"),
        items: z.array(z.string().min(1).max(500)).min(1).max(20),
      }),
      execute: guarded(async ({ key, items }) => {
        const story = await resolveTask(user, key);
        assertTeamWrite(user, story.teamId);
        for (const item of items) await addChecklistItem(orgId, story.id, item);
        return { added: items.length, key: story.taskKey };
      }),
    }),

    set_checklist_item: tool({
      description: "Tick or untick a checklist item on a task, or reword it.",
      inputSchema: z.object({
        key: z.string().describe("Task key like ENG-142"),
        item: z.string().describe("Exact or partial text of the checklist item"),
        done: z.boolean().optional(),
        body: z.string().min(1).max(500).optional().describe("New wording"),
      }),
      execute: guarded(async ({ key, item, done, body }) => {
        const story = await resolveTask(user, key);
        assertTeamWrite(user, story.teamId);
        const list = await getChecklist(orgId, story.id);
        const needle = item.trim().toLowerCase();
        const match = list.find(c => c.body.toLowerCase() === needle)
          ?? list.find(c => c.body.toLowerCase().includes(needle));
        if (!match) {
          throw notFound(`No checklist item matching "${item}" on ${story.taskKey}. Items: ${list.map(c => c.body).join(" | ") || "none"}`);
        }
        const updated = await updateChecklistItem(match.id, orgId, { done, body });
        return { updated: true, key: story.taskKey, item: updated?.body, done: updated?.done };
      }),
    }),

    link_tasks: tool({
      description: "Link two tasks: 'blocks', 'relates_to', or 'duplicates'. Use this when the user describes a dependency.",
      inputSchema: z.object({
        fromKey: z.string().describe("Source task key, e.g. ENG-142"),
        toKey: z.string().describe("Target task key"),
        type: z.enum(["blocks", "relates_to", "duplicates"]),
      }),
      execute: guarded(async ({ fromKey, toKey, type }) => {
        const [from, to] = await Promise.all([resolveTask(user, fromKey), resolveTask(user, toKey)]);
        assertTeamWrite(user, from.teamId);
        await createTaskLink(orgId, from.id, to.id, type as TaskLinkType, user.id);
        return { linked: true, from: from.taskKey, to: to.taskKey, type };
      }),
    }),

    watch_task: tool({
      description: "Subscribe someone to a task's notifications (defaults to the current user).",
      inputSchema: z.object({
        key: z.string().describe("Task key like ENG-142"),
        member: z.string().optional().describe("Name/email; defaults to you"),
      }),
      execute: guarded(async ({ key, member }) => {
        const story = await resolveTask(user, key);
        assertTeamAccess(user, story.teamId);
        const target = member ? await resolveMember(user, member) : { id: user.id, name: user.name };
        await addWatcher(orgId, story.id, target.id);
        return { watching: true, key: story.taskKey, member: target.name };
      }),
    }),

    attach_file_to_task: tool({
      description: "Link an existing workspace file to a task. Use fileId from files the user attached to the message (shown in CONTEXT ATTACHED) or from list_files on a task.",
      inputSchema: z.object({
        key: z.string().describe("Task key like ENG-142"),
        fileId: z.string().describe("Workspace file node id (from attached files or list_files)"),
      }),
      execute: guarded(async ({ key, fileId }) => {
        const story = await resolveTask(user, key);
        assertTeamWrite(user, story.teamId);
        const ref = await linkTaskFile(orgId, story.id, fileId, user.id);
        return { attached: true, key: story.taskKey, file: ref.name };
      }),
    }),

    list_files: tool({
      description: "List files already attached to a task, so they can be referenced or re-attached elsewhere.",
      inputSchema: z.object({
        key: z.string().describe("Task key like ENG-142"),
      }),
      execute: guarded(async ({ key }) => {
        const story = await resolveTask(user, key);
        assertTeamAccess(user, story.teamId);
        const files = await getTaskFiles(story.id, orgId);
        return files.map(f => ({ id: f.fileNodeId, name: f.name, mimeType: f.mimeType, sizeBytes: f.sizeBytes }));
      }),
    }),

    update_task: tool({
      description: "Update a task by key: status, assignee, priority, points, sprint, due date, title, or description. Requires contributor or lead in the task's team.",
      inputSchema: z.object({
        key: z.string().describe("Task key like ENG-142"),
        status: z.enum(STORY_STATUSES).optional(),
        owner: z.string().optional().describe("New assignee name/email, or 'me'"),
        priority: z.number().int().min(0).max(10).optional(),
        points: z.number().int().min(0).max(100).optional(),
        sprint: z.string().optional().describe("Sprint name/id, or 'backlog' to unschedule"),
        dueDate: dateField("New due date").optional(),
        title: z.string().min(1).max(300).optional(),
        description: z.string().max(10000).optional(),
        type: z.enum(TASK_TYPES).optional(),
      }),
      execute: guarded(async ({ key, status, owner, priority, points, sprint, dueDate, title, description, type }) => {
        const story = await resolveTask(user, key);
        assertTeamWrite(user, story.teamId);
        const ownerId = owner ? (await resolveMember(user, owner)).id : undefined;
        const sprintId = await resolveSprintId(story.teamId, sprint);
        const updated = await updateStory(story.id, orgId, {
          status: status as StoryStatus | undefined, ownerId, priority, points,
          ...(sprintId !== undefined ? { sprintId } : {}),
          dueDate, title: title?.trim(), description, type: type as TaskType | undefined,
        }, user.id);
        if (!updated) throw notFound("Task update failed");
        // Same side effects as the task routes: watchers get notified.
        if (status && status !== story.status) {
          await onStatusChanged(orgId, { id: story.id, taskKey: story.taskKey }, status, user.id);
        }
        if (ownerId && ownerId !== story.ownerId) {
          await onTaskAssigned(orgId, { id: story.id, taskKey: story.taskKey, title: updated.title }, ownerId, user.id);
        }
        return { updated: true, key: updated.taskKey, status: updated.status, owner: ownerId ?? story.ownerId };
      }),
    }),

    delete_task: tool({
      description: "Permanently delete a task by key. Requires team lead. Ask the user to confirm before calling this.",
      inputSchema: z.object({
        key: z.string().describe("Task key like ENG-142"),
      }),
      execute: guarded(async ({ key }) => {
        const story = await resolveTask(user, key);
        assertTeamLead(user, story.teamId);
        const ok = await deleteTask(story.id, orgId);
        return ok ? { deleted: true, key: story.taskKey } : { error: "Delete failed" };
      }),
    }),

    add_comment: tool({
      description: "Add a comment to a task. Watchers are notified.",
      inputSchema: z.object({
        key: z.string().describe("Task key like ENG-142"),
        body: z.string().min(1).max(5000),
      }),
      execute: guarded(async ({ key, body }) => {
        const story = await resolveTask(user, key);
        assertTeamWrite(user, story.teamId);
        await createComment(orgId, { objectType: "story", objectId: story.id, authorId: user.id, body: body.trim() });
        await onComment(orgId, { id: story.id, taskKey: story.taskKey }, body.trim(), user.id);
        return { commented: true, key: story.taskKey };
      }),
    }),

    create_label: tool({
      description: "Create a task label with an optional color.",
      inputSchema: z.object({
        name: z.string().min(1).max(50),
        color: z.enum(LABEL_COLORS).optional(),
      }),
      execute: guarded(async ({ name, color }) => {
        if (!canWriteWork(user.role)) throw forbidden("Viewers cannot create labels");
        const label = await createLabel(orgId, name.trim(), color as LabelColor | undefined);
        return { created: true, name: label.name, color: label.color };
      }),
    }),

    create_issue: tool({
      description: "File an issue (bug, blocker, request, or complaint), optionally linked to a task.",
      inputSchema: z.object({
        title: z.string().min(1).max(300),
        type: z.enum(["bug", "request", "complaint", "blocker"]),
        severity: z.enum(["low", "medium", "high", "critical"]).optional(),
        owner: z.string().optional().describe("Owner name/email; defaults to the current user"),
        linkedTaskKey: z.string().optional().describe("Task key to link, e.g. ENG-142"),
        stepsToReproduce: z.string().max(5000).optional(),
      }),
      execute: guarded(async ({ title, type, severity, owner, linkedTaskKey, stepsToReproduce }) => {
        if (!canWriteWork(user.role)) throw forbidden("Viewers cannot file issues");
        const linkedStory = linkedTaskKey ? await resolveTask(user, linkedTaskKey) : null;
        const ownerId = owner ? (await resolveMember(user, owner)).id : undefined;
        const issue = await createIssue(orgId, {
          title: title.trim(), type: type as IssueType,
          severity: (severity ?? "medium") as IssueSeverity,
          reporterId: user.id, ownerId,
          linkedStoryId: linkedStory?.id ?? null, stepsToReproduce,
        });
        return { created: true, id: issue?.id, title: issue?.title, type };
      }),
    }),

    update_issue: tool({
      description: "Update an issue's status, severity, or owner.",
      inputSchema: z.object({
        issueId: z.string().describe("Issue id (from list_issues)"),
        status: z.enum(["open", "in_progress", "resolved", "closed"]).optional(),
        severity: z.enum(["low", "medium", "high", "critical"]).optional(),
        owner: z.string().optional().describe("New owner name/email"),
      }),
      execute: guarded(async ({ issueId, status, severity, owner }) => {
        if (!canWriteWork(user.role)) throw forbidden("Viewers cannot update issues");
        const ownerId = owner ? (await resolveMember(user, owner)).id : undefined;
        const issue = await updateIssue(issueId, orgId, {
          status: status as IssueStatus | undefined,
          severity: severity as IssueSeverity | undefined, ownerId,
        });
        if (!issue) throw notFound("Issue not found");
        return { updated: true, title: issue.title, status: issue.status };
      }),
    }),

    add_team_member: tool({
      description: "Add an existing workspace member to a team with a role. Requires team lead.",
      inputSchema: z.object({
        team: z.string().describe("Team slug or name"),
        member: z.string().describe("Member name or email"),
        role: z.enum(["lead", "contributor", "viewer"]).optional().describe("Defaults to contributor"),
      }),
      execute: guarded(async ({ team, member, role }) => {
        const t = await resolveTeam(user, team);
        assertTeamLead(user, t.id);
        const m = await resolveMember(user, member);
        const existing = await listTeamMembers(t.id);
        if (existing.some(x => x.user_id === m.id)) return { error: `${m.name} is already in ${t.name}` };
        await addTeamMember(t.id, m.id, (role ?? "contributor") as TeamRole);
        return { added: true, member: m.name, team: t.name, role: role ?? "contributor" };
      }),
    }),

    invite_member: tool({
      description: "Invite someone to the workspace by email (org admin only). Sends an invite email when email is configured; always returns a shareable invite link.",
      inputSchema: z.object({
        email: z.string().min(3).max(254).describe("Email address of the person to invite"),
        orgRole: z.enum(["org_admin", "member"]).optional().describe("Defaults to member"),
        team: z.string().optional().describe("Team to add them to on acceptance"),
        teamRole: z.enum(["lead", "contributor", "viewer"]).optional().describe("Defaults to contributor"),
      }),
      execute: guarded(async ({ email, orgRole, team, teamRole }) => {
        if (!isOrgAdmin(user.orgRole)) throw forbidden("Only organization admins can invite members");
        // Shares the bucket with the invitations route so the agent cannot bypass its cap.
        rateLimit(`invitations:create:${user.id}`, 10, 60_000);
        const teamRoles: { teamId: string; role: TeamRole }[] = [];
        if (team) {
          const t = await resolveTeam(user, team);
          teamRoles.push({ teamId: t.id, role: (teamRole ?? "contributor") as TeamRole });
        }
        const invitation = await createInvitation({
          organizationId: orgId, email: requireEmail(email),
          orgRole: orgRole === "org_admin" ? "org_admin" : "member",
          teamRoles, invitedBy: user.id,
        });
        // No request here: fall back to the production host Vercel provides.
        const prodHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;
        const baseUrl = (process.env.NEXT_PUBLIC_APP_URL
          ?? (prodHost ? `https://${prodHost}` : "http://localhost:3000")).replace(/\/$/, "");
        const acceptPath = `/invite/${invitation.token}`;
        const emailResult = await sendInviteEmail({
          email: invitation.email, baseUrl, acceptPath,
          orgName: user.tenantName, inviterName: user.name,
        });
        return {
          invited: true, email: invitation.email,
          inviteUrl: `${baseUrl}${acceptPath}`,
          emailSent: emailResult.sent,
        };
      }),
    }),

    update_workspace_settings: tool({
      description: "Update workspace settings: name and/or currency (3-letter code like USD, INR, EUR). Org admin only.",
      inputSchema: z.object({
        name: z.string().min(1).max(120).optional(),
        currency: z.string().length(3).optional().describe("ISO currency code, e.g. INR"),
      }),
      execute: guarded(async ({ name, currency }) => {
        if (!isOrgAdmin(user.orgRole)) throw forbidden("Only organization admins can change workspace settings");
        if (!name && !currency) throw badRequest("Nothing to update");
        if (name) await updateOrganization(orgId, { name: name.trim() });
        if (currency) {
          const code = currency.toUpperCase();
          if (!/^[A-Z]{3}$/.test(code)) throw badRequest("currency must be a 3-letter code, e.g. INR");
          await dbOne(
            "UPDATE organizations SET currency = $2, updated_at = NOW() WHERE id = $1 RETURNING id",
            [orgId, code],
          );
        }
        return { updated: true, ...(await readOrgSettings(orgId)) };
      }),
    }),

    // ------------------------------------------------------------------ chart

    ...buildCalendarTools({
      user,
      orgId,
      guarded,
      resolveTeam,
      resolveMember,
      capList,
    }),

    render_chart: tool({
      description: "Render a chart in the chat UI from data you gathered with other tools. Use for distributions, comparisons, or trends (e.g. tasks by status, budget vs spend). Data must come from tool results, never invented.",
      inputSchema: z.object({
        type: z.enum(["bar", "line", "area", "pie"]),
        title: z.string().max(120),
        valueLabel: z.string().max(60).optional().describe("What the values measure, e.g. 'tasks' or 'hours'"),
        data: z.array(z.object({
          label: z.string().max(60),
          value: z.number(),
        })).min(1).max(30),
      }),
      execute: async () => ({ rendered: true, note: "The chart is displayed to the user in the chat." }),
    }),
  };
}

export type AgentTools = ReturnType<typeof buildAgentTools>;
