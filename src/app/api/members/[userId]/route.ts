import { NextResponse } from "next/server";
import { withAuth, requireUuid, readJson, requireEnum, forbidden, notFound } from "@/lib/api";
import { getUser, getUserTeamRoles, updateUserOrgRole } from "@/lib/store";
import { dbOne } from "@/lib/db/query";
import { canAccess, isOrgAdmin } from "@/lib/rbac";
import type { OrgRole } from "@/lib/types";

const ORG_ROLES: readonly OrgRole[] = ["org_admin", "member"];

/** A member's org role and team memberships — powers the People manage panel. */
export async function GET(_req: Request, { params }: { params: Promise<{ userId: string }> }) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "team")) throw forbidden();
    const { userId } = await params;
    requireUuid(userId, "user id");

    const membership = await dbOne<{ role: OrgRole }>(
      "SELECT role FROM organization_members WHERE organization_id = $1 AND user_id = $2",
      [user.tenantId, userId],
    );
    if (!membership) throw notFound("Not a member of this organization");

    const [profile, teamRoles] = await Promise.all([
      getUser(userId),
      getUserTeamRoles(userId, user.tenantId),
    ]);
    return NextResponse.json({
      userId,
      name: profile?.name ?? "Unknown",
      email: profile?.email ?? "",
      orgRole: membership.role,
      teams: teamRoles.map(t => ({ teamId: t.team_id, teamName: t.team_name, teamSlug: t.team_slug, role: t.role })),
    });
  });
}

/** Changes a member's org role. Org admins only; can't demote the last admin. */
export async function PATCH(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  return withAuth(async (user) => {
    if (!isOrgAdmin(user.orgRole)) throw forbidden("Only an org admin can change roles");
    const { userId } = await params;
    requireUuid(userId, "user id");
    const body = await readJson(request);
    const orgRole = requireEnum(body.orgRole, ORG_ROLES, "orgRole");
    try {
      await updateUserOrgRole(user.tenantId, userId, orgRole);
    } catch (e) {
      throw forbidden(e instanceof Error ? e.message : "Could not update role");
    }
    return NextResponse.json({ ok: true });
  });
}
