import { NextResponse } from "next/server";
import { getIntegrations, updateUserOrgRole, getUsers } from "@/lib/store";
import { getOrganization, updateOrganization, createInvitation } from "@/lib/db/org.db.service";
import { getOrgLimitsAndUsage } from "@/lib/db/billing.db.service";
import { assertWithinLimit } from "@/lib/billing/limits.service";
import { canAccess } from "@/lib/rbac";
import {
  withAuth, readJson, requireString, requireEnum, optionalString, rateLimit,
  ApiError, badRequest, forbidden, notFound,
} from "@/lib/api";
import type { CurrentUser } from "@/lib/types";

/**
 * The only membership roles this workspace actually persists. The dropdown used
 * to offer PM/Engineer/GTM/Admin while storage collapsed everything to
 * org_admin/member, so "PM" always redisplayed as "engineer". Team-level roles
 * (lead/contributor/viewer) are set per team, not here.
 */
const ORG_ROLES = ["org_admin", "member"] as const;

function assertSettingsAccess(user: CurrentUser): void {
  if (!canAccess(user.role, "settings")) throw forbidden();
}

/**
 * Returns workspace settings: organization, members with their real effective
 * role and team names, and integrations.
 * @returns {Promise<Response>} JSON `{ tenant, users, integrations }`
 */
export async function GET() {
  return withAuth(async (user) => {
    assertSettingsAccess(user);

    const [tenant, members, integrations] = await Promise.all([
      getOrganization(user.tenantId),
      getUsers(user.tenantId),
      getIntegrations(user.tenantId),
    ]);

    const users = members.map(m => ({
      id: m.id,
      name: m.name,
      email: m.email,
      // `orgRole` is what this screen can change; `role` is the effective app
      // role derived from org role + team memberships, shown read-only.
      orgRole: m.orgRole,
      role: m.role,
      team: m.team,
    }));

    return NextResponse.json({ tenant, users, integrations });
  });
}

/**
 * Updates the workspace (name/plan) or a member's organization role.
 * @param {Request} request - JSON body with `{ userId, orgRole }` or `{ tenantName, plan }`
 * @returns {Promise<Response>} Updated member or organization
 */
export async function PATCH(request: Request) {
  return withAuth(async (user) => {
    assertSettingsAccess(user);
    const body = await readJson(request);

    if (body.userId !== undefined || body.orgRole !== undefined || body.role !== undefined) {
      const userId = requireString(body.userId, "userId", 100);
      // `role` accepted as a legacy alias so an older client body still works.
      const orgRole = requireEnum(body.orgRole ?? body.role, ORG_ROLES, "orgRole");

      const members = await getUsers(user.tenantId);
      const target = members.find(m => m.id === userId);
      if (!target) throw notFound("User not found");

      try {
        await updateUserOrgRole(user.tenantId, userId, orgRole);
      } catch (e) {
        // The only expected failure is the last-admin guard in the data layer.
        throw new ApiError(409, e instanceof Error ? e.message : "Failed to update role");
      }

      const updated = (await getUsers(user.tenantId)).find(m => m.id === userId);
      if (!updated) throw notFound("User not found");
      return NextResponse.json({
        id: updated.id,
        name: updated.name,
        email: updated.email,
        orgRole: updated.orgRole,
        role: updated.role,
        team: updated.team,
      });
    }

    const tenantName = optionalString(body.tenantName, "tenantName", 120);
    const plan = optionalString(body.plan, "plan", 60);
    if (tenantName === undefined && plan === undefined) throw badRequest("Nothing to update");

    const updated = await updateOrganization(user.tenantId, {
      ...(tenantName ? { name: tenantName.trim() } : {}),
      ...(plan ? { plan: plan.trim() } : {}),
    });
    return NextResponse.json(updated);
  });
}

/**
 * Creates an invitation from the settings screen.
 * @param {Request} request - JSON body with `{ name, email, orgRole }`
 * @returns {Promise<Response>} Pending invitation with a shareable link
 */
export async function POST(request: Request) {
  return withAuth(async (user) => {
    assertSettingsAccess(user);
    rateLimit(`settings-invite:${user.id}`, 10, 60_000);

    const body = await readJson(request);
    const name = requireString(body.name, "name", 120);
    const email = requireString(body.email, "email", 320);
    const orgRole = body.orgRole ?? body.role ?? "member";

    const { limits, usage } = await getOrgLimitsAndUsage(user.tenantId);
    assertWithinLimit(limits, usage, "members");

    const invitation = await createInvitation({
      organizationId: user.tenantId,
      email,
      orgRole: orgRole === "org_admin" || orgRole === "admin" ? "org_admin" : "member",
      teamRoles: [],
      invitedBy: user.id,
    });

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
    return NextResponse.json({
      id: invitation.id,
      name,
      email: invitation.email,
      orgRole: invitation.orgRole,
      // Not a member yet — the effective app role only exists once they accept.
      role: invitation.orgRole === "org_admin" ? "admin" : "viewer",
      team: "",
      pending: true,
      inviteUrl: `${baseUrl}/invite/${invitation.token}`,
    }, { status: 201 });
  });
}
