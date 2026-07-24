import { NextResponse } from "next/server";
import {
  withAuth, readJson, notFound,
  requireString, optionalString, requireUuid, optionalUuid, optionalNumber,
  requireEnum, enumOrUndefined, requireDate,
} from "@/lib/api";
import {
  getTasksByTeam, createTask, getEpicsByTeam,
  getSprintsByTeam, getUsers, getStory, updateStory,
  addWatcher, onTaskAssigned,
} from "@/lib/store";
import type { StoryStatus, TaskType } from "@/lib/types";
import { teamReadScope, teamWriteScope, assertTaskEditable } from "../_lib/team-scope";

const STATUSES: readonly StoryStatus[] = ["backlog", "todo", "in_progress", "done"];
const TYPES: readonly TaskType[] = ["feature", "bug", "chore", "spike", "design", "research"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Lists the team's tasks in backlog order, with the option lists the board and
 * the backlog list both need (epics, sprints, members) in one round trip.
 * @param {Request} request - Incoming request; supports epicId/sprintId/status filters
 * @param {{params: Promise<{slug: string}>}} ctx - Route params
 * @returns {Promise<Response>} Tasks payload
 */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  return withAuth(async (user) => {
    const { slug } = await params;
    const { team, role } = await teamReadScope(user, slug);

    const url = new URL(request.url);
    const epicId = url.searchParams.get("epicId") || undefined;
    // "none" is a first-class filter value: it means the backlog (no sprint).
    const sprintId = url.searchParams.get("sprintId") || undefined;
    const status = enumOrUndefined(url.searchParams.get("status"), STATUSES);

    // All independent reads in one batch; then resolve owner/epic names from maps
    // instead of an N+1 query per task.
    const [taskList, epics, sprints, members] = await Promise.all([
      getTasksByTeam(team.id, { epicId, sprintId, status }),
      getEpicsByTeam(team.id),
      getSprintsByTeam(team.id),
      getUsers(user.tenantId),
    ]);
    const memberById = new Map(members.map(m => [m.id, m]));
    const epicById = new Map(epics.map(e => [e.id, e]));

    const tasks = taskList.map(t => {
      const ownerName = memberById.get(t.ownerId)?.name ?? "Unassigned";
      return {
        ...t,
        ownerName,
        ownerInitials: ownerName.split(" ").map(w => w[0]).join("").slice(0, 2),
        epicTitle: epicById.get(t.epicId)?.title ?? "—",
        isOwn: t.ownerId === user.id,
      };
    });

    return NextResponse.json({
      team,
      teamRole: role,
      // The client can't derive these: the workspace role says "pm" for a lead
      // of any team, which is not the same as being a lead of THIS team.
      permissions: { canWrite: role !== "viewer", canManage: role === "lead" },
      tasks,
      epics,
      sprints,
      members: members.map(m => ({ id: m.id, name: m.name })),
    });
  });
}

/**
 * Creates a task — only entry point for new work. New tasks land at the top of
 * the backlog.
 * @param {Request} request - Incoming request
 * @param {{params: Promise<{slug: string}>}} ctx - Route params
 * @returns {Promise<Response>} Created task
 */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  return withAuth(async (user) => {
    const { slug } = await params;
    const { team } = await teamWriteScope(user, slug);

    const body = await readJson(request);
    const title = requireString(body.title, "Title", 300);
    const epicId = requireUuid(body.epicId, "Epic");
    const sprintId = optionalUuid(body.sprintId, "Sprint") ?? null;
    const ownerId = optionalUuid(body.ownerId, "Assignee") ?? user.id;
    const status = body.status === undefined ? "todo" : requireEnum(body.status, STATUSES, "Status");
    const type = body.type === undefined ? "feature" : requireEnum(body.type, TYPES, "Type");
    const labelIds = Array.isArray(body.labelIds)
      ? (body.labelIds.filter((v: unknown) => typeof v === "string" && UUID_RE.test(v)) as string[])
      : undefined;
    const dueDate = body.dueDate ? requireDate(body.dueDate, "Due date") : null;

    const task = await createTask(user.tenantId, {
      title,
      teamId: team.id,
      epicId,
      ownerId,
      sprintId,
      points: optionalNumber(body.points, "Points", 0, 1000) ?? 0,
      priority: optionalNumber(body.priority, "Priority", 0, 4) ?? 0,
      description: optionalString(body.description, "Description") ?? "",
      status,
      type,
      labelIds,
      createdById: user.id,
      dueDate,
    });
    // Creator watches; if they assigned it to someone else, notify that person.
    try {
      await addWatcher(user.tenantId, task.id, user.id);
      if (task.ownerId && task.ownerId !== user.id) {
        await onTaskAssigned(user.tenantId, task, task.ownerId, user.id);
      }
    } catch (e) {
      console.error("[notify] task create:", e);
    }
    return NextResponse.json({ task }, { status: 201 });
  });
}

/**
 * Bulk board move: changes one task's status by id. Contributors are held to
 * the same rule as the single-task PATCH — their own tasks only.
 * @param {Request} request - Incoming request with `{id, status}`
 * @param {{params: Promise<{slug: string}>}} ctx - Route params
 * @returns {Promise<Response>} Updated task
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  return withAuth(async (user) => {
    const { slug } = await params;
    const { team, role } = await teamWriteScope(user, slug);

    const body = await readJson(request);
    const id = requireUuid(body.id, "Task id");
    const status = requireEnum(body.status, STATUSES, "Status");

    const existing = await getStory(id);
    if (!existing || existing.tenantId !== user.tenantId || existing.teamId !== team.id) {
      throw notFound("Task not found");
    }
    assertTaskEditable(role, user, existing, ["status"]);

    // updateStory keeps sprint_items and the status history in step, so the
    // board no longer has to remember to write them itself.
    const task = await updateStory(id, user.tenantId, { status }, user.id);
    if (!task) throw notFound("Task not found");

    return NextResponse.json({ task });
  });
}
