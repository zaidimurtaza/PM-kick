import { NextResponse } from "next/server";
import {
  ApiError, withAuth, readJson, badRequest, notFound,
  requireString, optionalString, optionalUuid, requireEnum, requireNumber,
} from "@/lib/api";
import {
  getEpic, getEpicActualSpend, getTasksByTeam,
  getSprintsByTeam, getUser, approveEpicBudget, updateEpic, deleteEpic,
} from "@/lib/store";
import type { EpicStatus, Lane } from "@/lib/types";
import { teamReadScope, teamLeadScope } from "../../_lib/team-scope";

const LANES: readonly Lane[] = ["now", "next", "later"];
const EPIC_STATUSES: readonly EpicStatus[] = ["planned", "active", "done"];

/**
 * Returns epic detail with linked tasks and sprints.
 * @param {Request} _req - Unused
 * @param {{params: Promise<{slug: string, id: string}>}} ctx - Route params
 * @returns {Promise<Response>} Epic payload
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team, role } = await teamReadScope(user, slug);

    const epic = await getEpic(id);
    if (!epic || epic.tenantId !== user.tenantId || epic.teamId !== team.id) {
      throw notFound("Epic not found");
    }

    const taskList = await getTasksByTeam(team.id, { epicId: epic.id });
    const tasks = await Promise.all(taskList.map(async t => ({
      ...t,
      ownerName: (await getUser(t.ownerId))?.name ?? "Unassigned",
    })));
    const sprints = (await getSprintsByTeam(team.id)).filter(s =>
      tasks.some(t => t.sprintId === s.id),
    );
    const actualSpend = await getEpicActualSpend(epic.id);

    return NextResponse.json({
      team,
      teamRole: role,
      permissions: { canManage: role === "lead" },
      epic: {
        ...epic,
        actualSpend,
        remaining: epic.budgetAllocated != null ? epic.budgetAllocated - actualSpend : null,
        approvedByName: epic.budgetApprovedById ? (await getUser(epic.budgetApprovedById))?.name : null,
      },
      tasks,
      sprints,
    });
  });
}

/**
 * Updates epic fields or approves budget allocation.
 * @param {Request} request - Incoming request
 * @param {{params: Promise<{slug: string, id: string}>}} ctx - Route params
 * @returns {Promise<Response>} Updated epic
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team } = await teamLeadScope(user, slug);

    const existing = await getEpic(id);
    if (!existing || existing.tenantId !== user.tenantId || existing.teamId !== team.id) {
      throw notFound("Epic not found");
    }

    const body = await readJson(request);

    if (body.budgetAllocated !== undefined) {
      const amount = requireNumber(body.budgetAllocated, "Budget", 0, 1_000_000_000);
      const epic = await approveEpicBudget(id, user.tenantId, user.id, amount);
      if (!epic) throw notFound("Epic not found");
      return NextResponse.json({ epic });
    }

    const updates: Parameters<typeof updateEpic>[2] = {};
    if (body.title !== undefined) updates.title = requireString(body.title, "Title", 300);
    if (body.description !== undefined) updates.description = optionalString(body.description, "Description") ?? "";
    if (body.status !== undefined) updates.status = requireEnum(body.status, EPIC_STATUSES, "Status");
    if (body.lane !== undefined) updates.lane = requireEnum(body.lane, LANES, "Lane");
    if (body.projectId !== undefined) updates.projectId = optionalUuid(body.projectId, "Project") ?? null;
    if (Object.keys(updates).length === 0) throw badRequest("No supported fields to update");

    const epic = await updateEpic(id, user.tenantId, updates);
    if (!epic) throw notFound("Epic not found");
    return NextResponse.json({ epic });
  });
}

/**
 * Deletes an epic. Refuses with 409 while it still holds tasks — deleting a
 * container should never silently take work with it. `?cascade=true` opts in.
 * @param {Request} request - Incoming request; `?cascade=true` deletes child tasks
 * @param {{params: Promise<{slug: string, id: string}>}} ctx - Route params
 * @returns {Promise<Response>} `{deleted: true}`
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team } = await teamLeadScope(user, slug);

    const existing = await getEpic(id);
    if (!existing || existing.tenantId !== user.tenantId || existing.teamId !== team.id) {
      throw notFound("Epic not found");
    }

    const cascade = new URL(request.url).searchParams.get("cascade") === "true";
    let deleted: boolean;
    try {
      deleted = await deleteEpic(id, user.tenantId, cascade);
    } catch (e) {
      // The service refuses a non-empty epic. That is a conflict the user can
      // resolve (move the tasks, or re-send with ?cascade=true) — not a 500.
      const message = e instanceof Error ? e.message : "Epic still has tasks";
      throw new ApiError(409, `${message} Or delete it with its tasks using cascade.`);
    }
    if (!deleted) throw notFound("Epic not found");
    return NextResponse.json({ deleted: true, cascade });
  });
}
