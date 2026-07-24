import { NextResponse } from "next/server";
import {
  getTimeEntry, updateTimeEntry, deleteTimeEntry, getProject, getStory, getUsers,
} from "@/lib/store";
import {
  withAuth, readJson, requireUuid, optionalUuid, requireNumber, requireDate, optionalString,
  notFound, badRequest, assertTeamAccess,
} from "@/lib/api";
import { assertCanModifyEntry, assertCanTrackTime, optionalBoolean, serializeEntry } from "../shared";

/**
 * PATCH /api/time-entries/[id] — amends an entry the caller owns (or any entry,
 * as admin/pm). Spend rollups are recomputed by the data layer, including when
 * the entry moves between projects.
 * @param {Request} request - Incoming request
 * @param {{params: Promise<{id: string}>}} context - Route params
 * @returns {Promise<Response>} Updated entry
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withAuth(async (user) => {
    assertCanTrackTime(user);

    const { id } = await params;
    requireUuid(id, "id");

    const existing = await getTimeEntry(id, user.tenantId);
    if (!existing) throw notFound("Time entry not found");
    assertCanModifyEntry(user, existing.userId);

    // The entry's current project gates the edit as much as its owner does —
    // otherwise a lead of another team could rewrite hours booked to a project
    // they cannot even see.
    const currentProject = await getProject(existing.projectId);
    if (currentProject && currentProject.tenantId === user.tenantId) {
      assertTeamAccess(user, currentProject.teamId);
    }

    const body = await readJson(request);
    const updates: Parameters<typeof updateTimeEntry>[2] = {};

    let teamId = currentProject?.teamId;
    if (body.projectId !== undefined && body.projectId !== null && body.projectId !== "") {
      const projectId = requireUuid(body.projectId, "projectId");
      const project = await getProject(projectId);
      if (!project || project.tenantId !== user.tenantId) throw notFound("Project not found");
      assertTeamAccess(user, project.teamId);
      teamId = project.teamId;
      updates.projectId = projectId;
    }

    if ("taskId" in body) {
      const taskId = optionalUuid(body.taskId, "taskId") ?? null;
      if (taskId) {
        const task = await getStory(taskId);
        if (!task || task.tenantId !== user.tenantId) throw notFound("Task not found");
        if (teamId && task.teamId !== teamId) throw badRequest("Task does not belong to this project's team");
      }
      updates.taskId = taskId;
    }

    if (body.hours !== undefined) updates.hours = requireNumber(body.hours, "hours", 0.01, 24);
    if (body.date !== undefined) updates.date = requireDate(body.date, "date");
    const billable = optionalBoolean(body.billable, "billable");
    if (billable !== undefined) updates.billable = billable;
    const note = optionalString(body.note, "note", 1000);
    if (note !== undefined) updates.note = note;

    if (Object.keys(updates).length === 0) throw badRequest("No changes supplied");

    const entry = await updateTimeEntry(id, user.tenantId, updates);
    if (!entry) throw notFound("Time entry not found");

    const members = await getUsers(user.tenantId);
    const project = await getProject(entry.projectId);
    return NextResponse.json(serializeEntry(
      entry,
      user,
      new Map(members.map(m => [m.id, m.name])),
      new Map(project ? [[project.id, project.name]] : []),
    ));
  });
}

/**
 * DELETE /api/time-entries/[id] — removes an entry and rolls its cost back out
 * of the project and task totals.
 * @param {Request} request - Incoming request
 * @param {{params: Promise<{id: string}>}} context - Route params
 * @returns {Promise<Response>} Deletion acknowledgement
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withAuth(async (user) => {
    assertCanTrackTime(user);

    const { id } = await params;
    requireUuid(id, "id");

    const existing = await getTimeEntry(id, user.tenantId);
    if (!existing) throw notFound("Time entry not found");
    assertCanModifyEntry(user, existing.userId);

    const project = await getProject(existing.projectId);
    if (project && project.tenantId === user.tenantId) assertTeamAccess(user, project.teamId);

    const deleted = await deleteTimeEntry(id, user.tenantId);
    if (!deleted) throw notFound("Time entry not found");
    return NextResponse.json({ id, deleted: true });
  });
}
