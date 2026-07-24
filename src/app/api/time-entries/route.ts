import { NextResponse } from "next/server";
import {
  getTimeEntries, createTimeEntry, getAllProjects, getProject, getStory, getUsers, getEffectiveRates,
} from "@/lib/store";
import {
  withAuth, readJson, parsePagination, requireUuid, optionalUuid, requireNumber, requireDate,
  optionalString, forbidden, notFound, badRequest, assertTeamAccess, rateLimit,
} from "@/lib/api";
import { assertCanTrackTime, canLogForOthers, optionalBoolean, serializeEntry } from "./shared";

/**
 * GET /api/time-entries — paginated ledger with filters plus hours/cost/billed totals.
 *
 * Engineers are pinned to their own rows server-side: the owner filter is not a
 * request they can widen by passing someone else's id.
 * @param {Request} request - Incoming request
 * @returns {Promise<Response>} Rows, pagination and money totals
 */
export async function GET(request: Request) {
  return withAuth(async (user) => {
    assertCanTrackTime(user);

    const { searchParams } = new URL(request.url);
    const { page, pageSize } = parsePagination(searchParams, 25);

    const projectId = optionalUuid(searchParams.get("projectId") ?? undefined, "projectId") ?? undefined;
    const taskId = optionalUuid(searchParams.get("taskId") ?? undefined, "taskId") ?? undefined;
    const requestedUserId = optionalUuid(searchParams.get("userId") ?? undefined, "userId") ?? undefined;
    const billable = optionalBoolean(searchParams.get("billable") ?? undefined, "billable");
    const from = searchParams.get("from") ? requireDate(searchParams.get("from"), "from") : undefined;
    const to = searchParams.get("to") ? requireDate(searchParams.get("to"), "to") : undefined;

    const userId = canLogForOthers(user) ? requestedUserId : user.id;

    if (projectId) {
      const project = await getProject(projectId);
      if (!project || project.tenantId !== user.tenantId) throw notFound("Project not found");
      assertTeamAccess(user, project.teamId);
    }

    const [result, members, projects, rates] = await Promise.all([
      getTimeEntries(user.tenantId, { projectId, taskId, userId, billable, from, to, page, pageSize }),
      getUsers(user.tenantId),
      getAllProjects(user.tenantId),
      getEffectiveRates(user.tenantId, user.id),
    ]);

    const userNames = new Map(members.map(m => [m.id, m.name]));
    const projectNames = new Map(projects.map(p => [p.id, p.name]));

    return NextResponse.json({
      rows: result.rows.map(e => serializeEntry(e, user, userNames, projectNames)),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      totals: result.totals,
      currency: rates.currency,
      canLogForOthers: canLogForOthers(user),
    });
  });
}

/**
 * POST /api/time-entries — logs hours against a project (optionally a task).
 *
 * Rates are snapshotted and project/task spend is recomputed by the data layer,
 * so this handler's only job is proving the caller may write the row: their own
 * time always, someone else's only as admin/pm, and only on a project whose
 * team they belong to.
 * @param {Request} request - Incoming request
 * @returns {Promise<Response>} Created entry
 */
export async function POST(request: Request) {
  return withAuth(async (user) => {
    assertCanTrackTime(user);
    rateLimit(`time-entries:${user.id}`, 120, 60_000);

    const body = await readJson(request);

    const targetUserId = body.userId === undefined || body.userId === null || body.userId === ""
      ? user.id
      : requireUuid(body.userId, "userId");
    if (targetUserId !== user.id && !canLogForOthers(user)) {
      throw forbidden("You can only log time for yourself");
    }

    const projectId = requireUuid(body.projectId, "projectId");
    const project = await getProject(projectId);
    if (!project || project.tenantId !== user.tenantId) throw notFound("Project not found");
    assertTeamAccess(user, project.teamId);

    const taskId = optionalUuid(body.taskId, "taskId") ?? null;
    if (taskId) {
      const task = await getStory(taskId);
      if (!task || task.tenantId !== user.tenantId) throw notFound("Task not found");
      if (task.teamId !== project.teamId) throw badRequest("Task does not belong to this project's team");
    }

    const hours = requireNumber(body.hours, "hours", 0.01, 24);
    const date = requireDate(body.date, "date");
    const billable = optionalBoolean(body.billable, "billable") ?? true;
    const note = optionalString(body.note, "note", 1000) ?? "";

    const members = await getUsers(user.tenantId);
    if (!members.some(m => m.id === targetUserId)) {
      throw badRequest("That person is not a member of this workspace");
    }

    const entry = await createTimeEntry(user.tenantId, {
      userId: targetUserId, projectId, taskId, hours, date, billable, note,
    });

    return NextResponse.json(
      serializeEntry(
        entry,
        user,
        new Map(members.map(m => [m.id, m.name])),
        new Map([[project.id, project.name]]),
      ),
      { status: 201 },
    );
  });
}
