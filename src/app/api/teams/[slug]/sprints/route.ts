import { NextResponse } from "next/server";
import { withAuth, readJson, badRequest, requireString, optionalString, requireDate } from "@/lib/api";
import { getSprintsByTeam, getTasksByTeam, createSprint } from "@/lib/store";
import { teamReadScope, teamLeadScope } from "../_lib/team-scope";

/**
 * Lists sprints for a team with task and point roll-ups.
 * @param {Request} _req - Unused
 * @param {{params: Promise<{slug: string}>}} ctx - Route params
 * @returns {Promise<Response>} Sprints payload
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  return withAuth(async (user) => {
    const { slug } = await params;
    const { team, role } = await teamReadScope(user, slug);

    const sprintList = await getSprintsByTeam(team.id);
    const sprints = await Promise.all(sprintList.map(async s => {
      const tasks = await getTasksByTeam(team.id, { sprintId: s.id });
      const done = tasks.filter(t => t.status === "done").length;
      const points = tasks.reduce((a, t) => a + t.points, 0);
      const donePoints = tasks.filter(t => t.status === "done").reduce((a, t) => a + t.points, 0);
      return { ...s, taskCount: tasks.length, doneCount: done, points, donePoints };
    }));

    sprints.sort((a, b) => a.startDate.localeCompare(b.startDate));

    return NextResponse.json({
      team,
      teamRole: role,
      permissions: { canManage: role === "lead" },
      sprints,
    });
  });
}

/**
 * Creates a sprint for this team.
 * @param {Request} request - Incoming request
 * @param {{params: Promise<{slug: string}>}} ctx - Route params
 * @returns {Promise<Response>} Created sprint
 */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  return withAuth(async (user) => {
    const { slug } = await params;
    const { team } = await teamLeadScope(user, slug);

    const body = await readJson(request);
    const name = requireString(body.name, "Name", 200);
    const startDate = requireDate(body.startDate, "Start date");
    const endDate = requireDate(body.endDate, "End date");
    if (endDate < startDate) throw badRequest("End date must be on or after the start date");

    const sprint = await createSprint(user.tenantId, {
      teamId: team.id,
      name,
      goal: optionalString(body.goal, "Goal") ?? "",
      startDate,
      endDate,
    });
    return NextResponse.json({ sprint }, { status: 201 });
  });
}
