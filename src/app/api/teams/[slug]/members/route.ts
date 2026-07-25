import { NextResponse } from "next/server";
import { withAuth, readJson, requireUuid, requireEnum, badRequest } from "@/lib/api";
import { listTeamMembers, addTeamMember } from "@/lib/store";
import { dbOne } from "@/lib/db/query";
import type { TeamRole } from "@/lib/types";
import { teamReadScope, teamLeadScope } from "../_lib/team-scope";

const TEAM_ROLES: readonly TeamRole[] = ["lead", "contributor", "viewer"];

/** Lists a team's roster. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  return withAuth(async (user) => {
    const { slug } = await params;
    const { team } = await teamReadScope(user, slug);
    const members = await listTeamMembers(team.id);
    return NextResponse.json({
      members: members.map(m => ({ userId: m.user_id, name: m.full_name, email: m.email, role: m.role })),
    });
  });
}

/**
 * Adds a member to the team, or updates their team role (upsert). Lead/admin
 * only. The user must already belong to the organization.
 */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  return withAuth(async (user) => {
    const { slug } = await params;
    const { team } = await teamLeadScope(user, slug);
    const body = await readJson(request);
    const userId = requireUuid(body.userId, "userId");
    const role = requireEnum(body.role, TEAM_ROLES, "role");

    const member = await dbOne(
      "SELECT 1 FROM organization_members WHERE organization_id = $1 AND user_id = $2",
      [user.tenantId, userId],
    );
    if (!member) throw badRequest("That person is not a member of this organization");

    await addTeamMember(team.id, userId, role);
    return NextResponse.json({ ok: true, userId, role }, { status: 201 });
  });
}
