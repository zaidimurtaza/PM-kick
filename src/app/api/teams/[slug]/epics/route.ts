import { NextResponse } from "next/server";
import {
  withAuth, readJson, requireString, optionalString, optionalUuid, requireEnum,
} from "@/lib/api";
import {
  getEpicsByTeam, getEpicActualSpend, getTasksByTeam,
  getUser, getProject, createEpic,
} from "@/lib/store";
import type { Lane } from "@/lib/types";
import { teamReadScope, teamLeadScope } from "../_lib/team-scope";

const LANES: readonly Lane[] = ["now", "next", "later"];

/**
 * Lists epics for a team with task counts and budget roll-up.
 * @param {Request} _req - Unused
 * @param {{params: Promise<{slug: string}>}} ctx - Route params
 * @returns {Promise<Response>} Epics payload
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  return withAuth(async (user) => {
    const { slug } = await params;
    const { team, role } = await teamReadScope(user, slug);

    const epicList = await getEpicsByTeam(team.id);
    const epics = await Promise.all(epicList.map(async e => {
      const actual = await getEpicActualSpend(e.id);
      const tasks = await getTasksByTeam(team.id, { epicId: e.id });
      const approvedByName = e.budgetApprovedById ? (await getUser(e.budgetApprovedById))?.name : null;
      const projectName = e.projectId ? (await getProject(e.projectId))?.name : null;
      return {
        ...e,
        taskCount: tasks.length,
        doneCount: tasks.filter(t => t.status === "done").length,
        actualSpend: actual,
        remaining: e.budgetAllocated != null ? e.budgetAllocated - actual : null,
        approvedByName,
        projectName,
      };
    }));

    return NextResponse.json({
      team,
      teamRole: role,
      permissions: { canManage: role === "lead" },
      epics,
    });
  });
}

/**
 * Creates an epic for this team. Backlog shaping is a lead/admin act —
 * contributors are comment-only on epics.
 * @param {Request} request - Incoming request
 * @param {{params: Promise<{slug: string}>}} ctx - Route params
 * @returns {Promise<Response>} Created epic
 */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  return withAuth(async (user) => {
    const { slug } = await params;
    const { team } = await teamLeadScope(user, slug);

    const body = await readJson(request);
    const epic = await createEpic(user.tenantId, {
      teamId: team.id,
      title: requireString(body.title, "Title", 300),
      description: optionalString(body.description, "Description") ?? "",
      projectId: optionalUuid(body.projectId, "Project") ?? null,
      lane: body.lane === undefined ? "now" : requireEnum(body.lane, LANES, "Lane"),
    });
    return NextResponse.json({ epic }, { status: 201 });
  });
}
