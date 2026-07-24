import { NextResponse } from "next/server";
import { withAuth, readJson, badRequest, notFound, optionalUuid } from "@/lib/api";
import { getSprint, carryOverSprint } from "@/lib/store";
import { teamLeadScope } from "../../../_lib/team-scope";

/**
 * Closes a sprint and decides where its unfinished work goes. Every sprint ends
 * with the same question — carry into the next sprint, or drop back to the
 * backlog — so it is an explicit parameter rather than an implicit default.
 *
 * @param {Request} request - Incoming request with `{targetSprintId}` (null = backlog)
 * @param {{params: Promise<{slug: string, id: string}>}} ctx - Route params
 * @returns {Promise<Response>} `{sprint, carriedOver, target}`
 */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team } = await teamLeadScope(user, slug);

    const sprint = await getSprint(id);
    if (!sprint || sprint.tenantId !== user.tenantId || sprint.teamId !== team.id) {
      throw notFound("Sprint not found");
    }
    if (sprint.status === "completed") throw badRequest("This sprint is already completed");

    const body = await readJson(request);
    const targetSprintId = optionalUuid(body.targetSprintId, "Target sprint") ?? null;
    if (targetSprintId === id) throw badRequest("A sprint cannot carry work over into itself");

    let carried;
    try {
      carried = await carryOverSprint(id, user.tenantId, targetSprintId);
    } catch (e) {
      throw badRequest(e instanceof Error ? e.message : "Could not complete this sprint");
    }

    const updated = await getSprint(id);
    return NextResponse.json({
      sprint: updated,
      carriedOver: carried.length,
      target: targetSprintId,
    });
  });
}
