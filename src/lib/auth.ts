import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { getProfile, getOrganization, getUserOrganizations } from "@/lib/db/org.db.service";
import { getUserTeamRoles } from "@/lib/db/work.db.service";
import { resolveAppRole } from "@/lib/rbac";
import type { CurrentUser, OrgRole } from "@/lib/types";

export class AuthError extends Error {
  constructor(message = "Unauthorized") {
    super(message);
    this.name = "AuthError";
  }
}

export class NeedsOnboardingError extends Error {
  constructor() {
    super("Organization required");
    this.name = "NeedsOnboardingError";
  }
}

const ORG_COOKIE = "pm-org-id";

/**
 * Sets active organization cookie.
 * @param {string} orgId - Organization id
 */
export async function setActiveOrgId(orgId: string) {
  const cookieStore = await cookies();
  cookieStore.set(ORG_COOKIE, orgId, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 31536000 });
}

/**
 * Loads authenticated user with org context and effective role.
 * @returns {Promise<CurrentUser>} Session user
 */
export async function getCurrentUser(): Promise<CurrentUser> {
  const supabase = await createClient();
  // Local JWT verification (ES256 via cached JWKS) — middleware already ran the
  // authoritative getUser()/refresh, so re-validating over the network here is
  // wasted latency.
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub as string | undefined;
  if (!userId) throw new AuthError();

  const cookieStore = await cookies();
  return loadUserContext(userId, cookieStore.get(ORG_COOKIE)?.value);
}

/**
 * Builds the CurrentUser for an already-authenticated user id. Shared by the
 * cookie session (getCurrentUser) and bearer-token callers such as /api/mcp,
 * so both get the same org and role resolution.
 * @param {string} userId - Verified Supabase user id
 * @param {string} [preferredOrg] - Organization id or slug to act in
 * @param {boolean} [strict] - Throw instead of falling back when preferredOrg is not one of the user's orgs
 * @returns {Promise<CurrentUser>} User with org context and effective role
 */
export async function loadUserContext(userId: string, preferredOrg?: string, strict = false): Promise<CurrentUser> {
  // profile + memberships are independent — fetch in one round trip instead of two.
  const [profile, memberships] = await Promise.all([
    getProfile(userId),
    getUserOrganizations(userId),
  ]);
  if (!profile) throw new AuthError("Profile not found");
  if (memberships.length === 0) throw new NeedsOnboardingError();

  const preferred = preferredOrg
    ? memberships.find(m => m.id === preferredOrg || m.slug === preferredOrg)
    : undefined;
  if (strict && preferredOrg && !preferred) throw new AuthError("You are not a member of that workspace");
  const active = preferred ?? memberships[0]!;

  const teamRoles = await getUserTeamRoles(userId, active.id);
  const orgRole = active.orgRole as OrgRole;
  const role = resolveAppRole(orgRole, teamRoles.map(t => t.role));
  const primaryTeam = teamRoles[0];

  return {
    id: userId,
    tenantId: active.id,
    name: profile.fullName,
    email: profile.email,
    role,
    orgRole,
    team: primaryTeam?.team_name ?? "",
    tenantName: active.name,
    teamIds: teamRoles.map(t => t.team_id),
    teams: teamRoles.map(t => ({ id: t.team_id, name: t.team_name, slug: t.team_slug, role: t.role })),
  };
}

/**
 * Gets current user or null (no throw).
 * @returns {Promise<CurrentUser|null>} User or null
 */
export async function getOptionalUser(): Promise<CurrentUser | null> {
  try {
    return await getCurrentUser();
  } catch {
    return null;
  }
}

/**
 * @returns {Response} 403 JSON
 */
export function forbiddenResponse(message = "Not available for your role") {
  return Response.json({ error: message }, { status: 403 });
}

/**
 * @returns {Response} 401 JSON
 */
export function unauthorizedResponse(message = "Unauthorized") {
  return Response.json({ error: message }, { status: 401 });
}

/** @deprecated use getOrganization via db */
export { getOrganization as getTenant };
