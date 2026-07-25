import { NextResponse } from "next/server";
import {
  withAuth, readJson, badRequest, notFound, forbidden,
  requireString, optionalString, requireUuid, optionalUuid, optionalNumber, requireEnum, requireDate,
} from "@/lib/api";
import {
  getStory, getEpic, getUser, getSprint, getComments, updateStory, deleteTask,
  getEpicsByTeam, getSprintsByTeam, getUsers,
  getTaskLinks, getTaskFiles, getTaskActivity, getChecklist, getWatchers, isWatching,
  onTaskAssigned, onStatusChanged,
} from "@/lib/store";
import type { StoryStatus, TaskType } from "@/lib/types";
import { teamReadScope, teamWriteScope, assertTaskEditable } from "../../_lib/team-scope";

const STATUSES: readonly StoryStatus[] = ["backlog", "todo", "in_progress", "done"];
const TYPES: readonly TaskType[] = ["feature", "bug", "chore", "spike", "design", "research"];
const MAX_LABELS = 24;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validates a label-id array (labels are now real rows, not free text).
 * @param {unknown} value - Raw body value
 * @returns {string[]|undefined} Cleaned label ids, or undefined when not supplied
 */
function optionalLabelIds(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (value === null) return [];
  if (!Array.isArray(value)) throw badRequest("labelIds must be a list of ids");
  const ids = value.filter(v => typeof v === "string" && UUID_RE.test(v)) as string[];
  if (ids.length !== value.length) throw badRequest("Each label id must be a valid id");
  if (ids.length > MAX_LABELS) throw badRequest(`At most ${MAX_LABELS} labels`);
  return Array.from(new Set(ids));
}

/**
 * Returns a single task with the option lists the detail editor needs, so
 * assignee/epic/sprint can be changed after creation without a second fetch.
 * @param {Request} _req - Unused
 * @param {{params: Promise<{slug: string, id: string}>}} ctx - Route params
 * @returns {Promise<Response>} Task detail payload
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team, role } = await teamReadScope(user, slug);

    const task = await getStory(id);
    if (!task || task.tenantId !== user.tenantId || task.teamId !== team.id) {
      throw notFound("Task not found");
    }

    const [epic, sprint, rawComments, epics, sprints, members, links, files, activity, checklist, watchers, watching] = await Promise.all([
      getEpic(task.epicId),
      task.sprintId ? getSprint(task.sprintId) : Promise.resolve(null),
      getComments(user.tenantId, "story", task.id),
      getEpicsByTeam(team.id),
      getSprintsByTeam(team.id),
      getUsers(user.tenantId),
      getTaskLinks(task.id, user.tenantId),
      getTaskFiles(task.id, user.tenantId),
      getTaskActivity(user.tenantId, task.id),
      getChecklist(user.tenantId, task.id),
      getWatchers(user.tenantId, task.id),
      isWatching(user.tenantId, task.id, user.id),
    ]);
    const memberById = new Map(members.map(m => [m.id, m]));
    const comments = rawComments.map(c => ({
      ...c,
      authorName: memberById.get(c.authorId)?.name ?? "Unknown",
    }));

    const isOwn = task.ownerId === user.id;
    return NextResponse.json({
      team,
      teamRole: role,
      permissions: {
        // Collaborative model: any team member (not a viewer) edits and manages
        // any task in the team. Deleting stays with a lead or the task's owner.
        canEdit: role !== "viewer",
        canManage: role !== "viewer",
        canDelete: role === "lead" || (role !== "viewer" && isOwn),
      },
      task: {
        ...task,
        ownerName: memberById.get(task.ownerId)?.name ?? "Unassigned",
        updatedByName: memberById.get(task.updatedById)?.name ?? memberById.get(task.createdById)?.name ?? "Someone",
        epicTitle: epic?.title ?? "—",
        sprintName: sprint?.name ?? null,
      },
      comments,
      links,
      files,
      activity,
      checklist,
      watchers,
      watching,
      epics: epics.map(e => ({ id: e.id, title: e.title })),
      sprints: sprints.map(s => ({ id: s.id, name: s.name, status: s.status })),
      members: members.map(m => ({ id: m.id, name: m.name })),
    });
  });
}

/**
 * Partial task update. Everything the create dialog can set is editable
 * afterwards — assignee, sprint, epic and labels included.
 * @param {Request} request - Incoming request
 * @param {{params: Promise<{slug: string, id: string}>}} ctx - Route params
 * @returns {Promise<Response>} Updated task
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team, role } = await teamWriteScope(user, slug);

    const existing = await getStory(id);
    if (!existing || existing.tenantId !== user.tenantId || existing.teamId !== team.id) {
      throw notFound("Task not found");
    }

    const body = await readJson(request);
    const patch: Parameters<typeof updateStory>[2] = {};
    if (body.title !== undefined) patch.title = requireString(body.title, "Title", 300);
    if (body.description !== undefined) patch.description = optionalString(body.description, "Description") ?? "";
    if (body.status !== undefined) patch.status = requireEnum(body.status, STATUSES, "Status");
    if (body.ownerId !== undefined) patch.ownerId = requireUuid(body.ownerId, "Assignee");
    // Explicit null clears the sprint — that is how work returns to the backlog.
    if (body.sprintId !== undefined) patch.sprintId = optionalUuid(body.sprintId, "Sprint") ?? null;
    if (body.points !== undefined) patch.points = optionalNumber(body.points, "Points", 0, 1000) ?? 0;
    if (body.priority !== undefined) patch.priority = optionalNumber(body.priority, "Priority", 0, 4) ?? 0;
    if (body.epicId !== undefined) patch.epicId = requireUuid(body.epicId, "Epic");
    if (body.type !== undefined) patch.type = requireEnum(body.type, TYPES, "Type");
    if (body.labelIds !== undefined) patch.labelIds = optionalLabelIds(body.labelIds);
    // Explicit null clears the due date.
    if (body.dueDate !== undefined) patch.dueDate = body.dueDate === null || body.dueDate === "" ? null : requireDate(body.dueDate, "Due date");

    const fields = Object.keys(patch);
    if (fields.length === 0) throw badRequest("No supported fields to update");
    assertTaskEditable(role);

    let task;
    try {
      task = await updateStory(id, user.tenantId, patch, user.id);
    } catch (e) {
      // Reparent targets that don't belong to this team are a client mistake.
      throw badRequest(e instanceof Error ? e.message : "Invalid update");
    }
    if (!task) throw notFound("Task not found");

    // Fire notifications for the two changes people care about. Best-effort:
    // a notification failure must not fail the write the user just made.
    try {
      if (patch.ownerId && patch.ownerId !== existing.ownerId) {
        await onTaskAssigned(user.tenantId, task, patch.ownerId, user.id);
      }
      if (patch.status && patch.status !== existing.status) {
        await onStatusChanged(user.tenantId, task, patch.status, user.id);
      }
    } catch (e) {
      console.error("[notify] task update:", e);
    }

    const [epic, sprint, owner] = await Promise.all([
      getEpic(task.epicId),
      task.sprintId ? getSprint(task.sprintId) : Promise.resolve(null),
      getUser(task.ownerId),
    ]);

    return NextResponse.json({
      task: {
        ...task,
        ownerName: owner?.name ?? "Unassigned",
        epicTitle: epic?.title ?? "—",
        sprintName: sprint?.name ?? null,
      },
    });
  });
}

/**
 * Full task update (same fields as PATCH).
 * @param {Request} request - Incoming request
 * @param {{params: Promise<{slug: string, id: string}>}} ctx - Route params
 * @returns {Promise<Response>} Updated task
 */
export async function PUT(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return PATCH(request, { params });
}

/**
 * Deletes a task. A lead may remove any of the team's work; a contributor may
 * only remove their own.
 * @param {Request} _req - Unused
 * @param {{params: Promise<{slug: string, id: string}>}} ctx - Route params
 * @returns {Promise<Response>} `{deleted: true}`
 */
export async function DELETE(_req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team, role } = await teamWriteScope(user, slug);

    const existing = await getStory(id);
    if (!existing || existing.tenantId !== user.tenantId || existing.teamId !== team.id) {
      throw notFound("Task not found");
    }
    if (role !== "lead" && existing.ownerId !== user.id) {
      throw forbidden("Only a team lead can delete someone else's task");
    }

    const deleted = await deleteTask(id, user.tenantId);
    if (!deleted) throw notFound("Task not found");
    return NextResponse.json({ deleted: true });
  });
}
