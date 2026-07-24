import { NextResponse } from "next/server";
import {
  withAuth, readJson, requireString, optionalString, optionalUuid, optionalNumber, requireDate,
} from "@/lib/api";
import {
  getProjectsByTeam, getUser, getEpicsByProject,
  createProject, getProjectTeamMeta,
} from "@/lib/store";
import { teamReadScope, teamLeadScope } from "../_lib/team-scope";

/**
 * Lists projects owned by this team.
 * @param {Request} _req - Unused
 * @param {{params: Promise<{slug: string}>}} ctx - Route params
 * @returns {Promise<Response>} Projects payload
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  return withAuth(async (user) => {
    const { slug } = await params;
    const { team, role } = await teamReadScope(user, slug);

    const projectList = (await getProjectsByTeam(user.tenantId, team.id))
      .sort((a, b) => a.name.localeCompare(b.name));

    const rows = await Promise.all(projectList.map(async p => {
      const owner = await getUser(p.ownerId);
      const meta = await getProjectTeamMeta(p);
      return {
        ...p,
        ownerName: owner?.name || "Unassigned",
        epicCount: (await getEpicsByProject(p.id)).length,
        ...meta,
      };
    }));

    return NextResponse.json({
      team,
      teamRole: role,
      permissions: { canManage: role === "lead" },
      rows,
    });
  });
}

/**
 * Creates a project owned by this team.
 * @param {Request} request - Incoming request
 * @param {{params: Promise<{slug: string}>}} ctx - Route params
 * @returns {Promise<Response>} Created project row
 */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  return withAuth(async (user) => {
    const { slug } = await params;
    const { team } = await teamLeadScope(user, slug);

    const body = await readJson(request);
    const project = await createProject(user.tenantId, {
      name: requireString(body.name, "Name", 200),
      ownerId: optionalUuid(body.ownerId, "Owner") ?? user.id,
      teamId: team.id,
      targetDate: body.targetDate ? requireDate(body.targetDate, "Target date") : undefined,
      description: optionalString(body.description, "Description") ?? "",
      budgetTotal: optionalNumber(body.budgetTotal, "Budget", 0, 1_000_000_000) ?? 0,
    });
    const owner = await getUser(project.ownerId);
    const meta = await getProjectTeamMeta(project);
    return NextResponse.json({
      ...project,
      ownerName: owner?.name || "Unassigned",
      epicCount: 1,
      ...meta,
    }, { status: 201 });
  });
}
