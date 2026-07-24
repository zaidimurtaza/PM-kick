import { NextResponse } from "next/server";
import { withAuth, readJson, badRequest, notFound, requireUuid, optionalUuid } from "@/lib/api";
import { getStory, reorderTask } from "@/lib/store";
import { teamLeadScope } from "../../_lib/team-scope";

/**
 * Repositions a task in the team's backlog. The client sends the two tasks the
 * dragged item should land between; the service writes one fractional rank, so
 * a drag costs a single row update rather than renumbering the column.
 *
 * `beforeId: null` means "to the top", `afterId: null` means "to the bottom".
 * Ordering the backlog is a planning act, so it is lead/admin only.
 *
 * @param {Request} request - Incoming request with `{id, beforeId, afterId}`
 * @param {{params: Promise<{slug: string}>}} ctx - Route params
 * @returns {Promise<Response>} Repositioned task
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  return withAuth(async (user) => {
    const { slug } = await params;
    const { team } = await teamLeadScope(user, slug);

    const body = await readJson(request);
    const id = requireUuid(body.id, "Task id");
    const beforeId = optionalUuid(body.beforeId, "beforeId") ?? null;
    const afterId = optionalUuid(body.afterId, "afterId") ?? null;
    if (beforeId === id || afterId === id) {
      throw badRequest("A task cannot be dropped next to itself");
    }

    const existing = await getStory(id);
    if (!existing || existing.tenantId !== user.tenantId || existing.teamId !== team.id) {
      throw notFound("Task not found");
    }

    let task;
    try {
      task = await reorderTask(id, user.tenantId, beforeId, afterId);
    } catch (e) {
      // "Neighbouring task not found" / "Invalid drop position" mean the client's
      // view of the order is stale — a 400 tells it to reload, not a 500.
      throw badRequest(e instanceof Error ? e.message : "Invalid drop position");
    }
    if (!task) throw notFound("Task not found");

    return NextResponse.json({ task });
  });
}
