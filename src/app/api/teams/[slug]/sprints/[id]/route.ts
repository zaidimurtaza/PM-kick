import { NextResponse } from "next/server";
import {
  withAuth, readJson, badRequest, notFound,
  requireString, optionalString, requireDate, requireEnum,
} from "@/lib/api";
import {
  getSprint, getSprintsByTeam, getTasksByTeam, getEpicsByTeam, getUsers,
  updateSprint, deleteSprint,
} from "@/lib/store";
import type { SprintStatus } from "@/lib/types";
import { teamReadScope, teamLeadScope } from "../../_lib/team-scope";

const SPRINT_STATUSES: readonly SprintStatus[] = ["planned", "active", "completed"];

/**
 * Returns sprint detail with the tasks pulled into it, plus the team's other
 * sprints so the UI can offer a carry-over target without a second request.
 * @param {Request} _req - Unused
 * @param {{params: Promise<{slug: string, id: string}>}} ctx - Route params
 * @returns {Promise<Response>} Sprint payload
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team, role } = await teamReadScope(user, slug);

    const sprint = await getSprint(id);
    if (!sprint || sprint.tenantId !== user.tenantId || sprint.teamId !== team.id) {
      throw notFound("Sprint not found");
    }

    const [taskList, epics, members, allSprints] = await Promise.all([
      getTasksByTeam(team.id, { sprintId: sprint.id }),
      getEpicsByTeam(team.id),
      getUsers(user.tenantId),
      getSprintsByTeam(team.id),
    ]);
    const memberById = new Map(members.map(m => [m.id, m]));
    const epicById = new Map(epics.map(e => [e.id, e]));

    const tasks = taskList.map(t => ({
      ...t,
      ownerName: memberById.get(t.ownerId)?.name ?? "Unassigned",
      epicTitle: epicById.get(t.epicId)?.title ?? "—",
    }));

    return NextResponse.json({
      team,
      teamRole: role,
      permissions: { canManage: role === "lead", canWrite: role !== "viewer" },
      sprint,
      tasks,
      // Candidate destinations for unfinished work when this sprint closes.
      otherSprints: allSprints
        .filter(s => s.id !== sprint.id && s.status !== "completed")
        .map(s => ({ id: s.id, name: s.name, status: s.status })),
      velocity: tasks.filter(t => t.status === "done").reduce((a, t) => a + t.points, 0),
    });
  });
}

/**
 * Updates sprint fields (name, goal, status, dates).
 * @param {Request} request - Incoming request
 * @param {{params: Promise<{slug: string, id: string}>}} ctx - Route params
 * @returns {Promise<Response>} Updated sprint
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team } = await teamLeadScope(user, slug);

    const existing = await getSprint(id);
    if (!existing || existing.tenantId !== user.tenantId || existing.teamId !== team.id) {
      throw notFound("Sprint not found");
    }

    const body = await readJson(request);
    const updates: Parameters<typeof updateSprint>[2] = {};
    if (body.name !== undefined) updates.name = requireString(body.name, "Name", 200);
    if (body.goal !== undefined) updates.goal = optionalString(body.goal, "Goal") ?? "";
    if (body.status !== undefined) updates.status = requireEnum(body.status, SPRINT_STATUSES, "Status");
    if (body.startDate !== undefined) updates.startDate = requireDate(body.startDate, "Start date");
    if (body.endDate !== undefined) updates.endDate = requireDate(body.endDate, "End date");
    if (Object.keys(updates).length === 0) throw badRequest("No supported fields to update");

    const start = updates.startDate ?? existing.startDate;
    const end = updates.endDate ?? existing.endDate;
    if (end < start) throw badRequest("End date must be on or after the start date");

    const sprint = await updateSprint(id, user.tenantId, updates);
    if (!sprint) throw notFound("Sprint not found");
    return NextResponse.json({ sprint });
  });
}

/**
 * Deletes a sprint. Its tasks survive and fall back to the backlog — a time box
 * going away must not destroy the work planned inside it.
 * @param {Request} _req - Unused
 * @param {{params: Promise<{slug: string, id: string}>}} ctx - Route params
 * @returns {Promise<Response>} `{deleted: true, releasedTasks: number}`
 */
export async function DELETE(_req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team } = await teamLeadScope(user, slug);

    const existing = await getSprint(id);
    if (!existing || existing.tenantId !== user.tenantId || existing.teamId !== team.id) {
      throw notFound("Sprint not found");
    }

    const releasedTasks = (await getTasksByTeam(team.id, { sprintId: id })).length;
    const deleted = await deleteSprint(id, user.tenantId);
    if (!deleted) throw notFound("Sprint not found");
    return NextResponse.json({ deleted: true, releasedTasks });
  });
}
