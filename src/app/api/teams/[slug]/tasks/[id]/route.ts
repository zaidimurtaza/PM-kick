import { NextResponse } from "next/server";
import {
  withAuth, readJson, badRequest, notFound, forbidden,
  requireString, optionalString, requireUuid, optionalUuid, optionalNumber, requireEnum,
} from "@/lib/api";
import {
  getStory, getEpic, getUser, getSprint, getComments, updateStory, deleteTask,
  getEpicsByTeam, getSprintsByTeam, getUsers,
} from "@/lib/store";
import type { StoryStatus } from "@/lib/types";
import { teamReadScope, teamWriteScope, assertTaskEditable } from "../../_lib/team-scope";

const STATUSES: readonly StoryStatus[] = ["backlog", "todo", "in_progress", "done"];
const MAX_LABELS = 12;

/**
 * Validates the labels array. Free-text tags still need a ceiling, or a client
 * can push an unbounded array into a text[] column.
 * @param {unknown} value - Raw body value
 * @returns {string[]|undefined} Cleaned labels, or undefined when not supplied
 */
function optionalLabels(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (value === null) return [];
  if (!Array.isArray(value)) throw badRequest("Labels must be a list of strings");
  const labels = value
    .map(v => (typeof v === "string" ? v.trim() : ""))
    .filter(v => v.length > 0);
  if (labels.length > MAX_LABELS) throw badRequest(`At most ${MAX_LABELS} labels`);
  if (labels.some(l => l.length > 40)) throw badRequest("Each label must be 40 characters or fewer");
  return Array.from(new Set(labels));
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

    const [epic, sprint, rawComments, epics, sprints, members] = await Promise.all([
      getEpic(task.epicId),
      task.sprintId ? getSprint(task.sprintId) : Promise.resolve(null),
      getComments(user.tenantId, "story", task.id),
      getEpicsByTeam(team.id),
      getSprintsByTeam(team.id),
      getUsers(user.tenantId),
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
        // A contributor may push their own card along; only a lead re-plans it.
        canEdit: role === "lead" || (role === "contributor" && isOwn),
        canManage: role === "lead",
        canDelete: role === "lead" || (role !== "viewer" && isOwn),
      },
      task: {
        ...task,
        ownerName: memberById.get(task.ownerId)?.name ?? "Unassigned",
        epicTitle: epic?.title ?? "—",
        sprintName: sprint?.name ?? null,
      },
      comments,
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
    if (body.labels !== undefined) patch.labels = optionalLabels(body.labels);

    const fields = Object.keys(patch);
    if (fields.length === 0) throw badRequest("No supported fields to update");
    assertTaskEditable(role, user, existing, fields);

    let task;
    try {
      task = await updateStory(id, user.tenantId, patch, user.id);
    } catch (e) {
      // Reparent targets that don't belong to this team are a client mistake.
      throw badRequest(e instanceof Error ? e.message : "Invalid update");
    }
    if (!task) throw notFound("Task not found");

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
