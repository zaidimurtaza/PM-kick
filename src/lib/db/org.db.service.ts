import { randomBytes } from "crypto";
import { dbOne, dbQuery, withTransaction } from "./query";
import type { OrgRole, Organization, Profile, TeamRole, Invitation } from "../types";

/**
 * Slugifies organization or team name.
 * @param {string} name - Display name
 * @returns {string} URL slug
 */
export function slugify(name: string): string {
  return name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "org";
}

/**
 * Loads profile by auth user id.
 * @param {string} userId - Auth user UUID
 * @returns {Promise<Profile|null>} Profile
 */
export async function getProfile(userId: string): Promise<Profile | null> {
  const row = await dbOne<{
    id: string; email: string; full_name: string; avatar_url: string | null;
  }>("SELECT id, email, full_name, avatar_url FROM profiles WHERE id = $1", [userId]);
  if (!row) return null;
  return { id: row.id, email: row.email, fullName: row.full_name, avatarUrl: row.avatar_url };
}

/**
 * Updates profile display name.
 * @param {string} userId - User id
 * @param {string} fullName - Name
 */
export async function updateProfileName(userId: string, fullName: string): Promise<void> {
  await dbQuery(
    "UPDATE profiles SET full_name = $2, updated_at = NOW() WHERE id = $1",
    [userId, fullName],
  );
}

/**
 * Gets organization by id scoped to member.
 * @param {string} orgId - Organization id
 * @returns {Promise<Organization|null>} Organization
 */
export async function getOrganization(orgId: string): Promise<Organization | null> {
  const row = await dbOne<{ id: string; name: string; slug: string; plan: string }>(
    "SELECT id, name, slug, plan FROM organizations WHERE id = $1",
    [orgId],
  );
  if (!row) return null;
  return { id: row.id, name: row.name, slug: row.slug, plan: row.plan };
}

/**
 * Lists organizations for a user.
 * @param {string} userId - User id
 * @returns {Promise<(Organization & { orgRole: OrgRole })[]>} Memberships
 */
export async function getUserOrganizations(userId: string) {
  const rows = await dbQuery<{ id: string; name: string; slug: string; plan: string; org_role: OrgRole }>(
    `SELECT o.id, o.name, o.slug, o.plan, om.role AS org_role
     FROM organization_members om
     JOIN organizations o ON o.id = om.organization_id
     WHERE om.user_id = $1
     ORDER BY o.name`,
    [userId],
  );
  return rows.map(r => ({
    id: r.id, name: r.name, slug: r.slug, plan: r.plan, orgRole: r.org_role,
  }));
}

/**
 * Looks up a profile by email (the trigger keeps profiles in step with
 * auth.users). Used by invite acceptance to find the account an invitee already
 * has before letting them claim it.
 * @param {string} email - Email address
 * @returns {Promise<{id:string, email:string, fullName:string}|null>} Profile
 */
export async function getProfileByEmail(email: string) {
  const row = await dbOne<{ id: string; email: string; full_name: string }>(
    "SELECT id, email, full_name FROM profiles WHERE LOWER(email) = LOWER($1) LIMIT 1",
    [email],
  );
  return row ? { id: row.id, email: row.email, fullName: row.full_name } : null;
}

/**
 * Creates organization and assigns creator as org_admin.
 * @param {string} name - Org name
 * @param {string} userId - Creator user id
 * @returns {Promise<Organization>} Created org
 */
export async function createOrganization(name: string, userId: string): Promise<Organization> {
  const base = slugify(name);
  let slug = base;
  let i = 0;
  while (await dbOne("SELECT 1 FROM organizations WHERE slug = $1", [slug])) {
    i += 1;
    slug = `${base}-${i}`;
  }

  return withTransaction(async (tx) => {
    const org = await dbOne<{ id: string; name: string; slug: string; plan: string }>(
      `INSERT INTO organizations (name, slug, created_by)
       VALUES ($1, $2, $3)
       RETURNING id, name, slug, plan`,
      [name.trim(), slug, userId],
      tx,
    );
    if (!org) throw new Error("Failed to create organization");

    await dbQuery(
      `INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1, $2, 'org_admin')`,
      [org.id, userId],
      tx,
    );

    return { id: org.id, name: org.name, slug: org.slug, plan: org.plan };
  });
}

/**
 * Checks org membership.
 * @param {string} orgId - Org id
 * @param {string} userId - User id
 * @returns {Promise<OrgRole|null>} Role or null
 */
export async function getOrgMemberRole(orgId: string, userId: string): Promise<OrgRole | null> {
  const row = await dbOne<{ role: OrgRole }>(
    "SELECT role FROM organization_members WHERE organization_id = $1 AND user_id = $2",
    [orgId, userId],
  );
  return row?.role ?? null;
}

/**
 * Lists org members with profiles.
 * @param {string} orgId - Organization id
 */
export async function listOrgMembers(orgId: string) {
  return dbQuery<{
    user_id: string; email: string; full_name: string; org_role: OrgRole;
  }>(
    `SELECT om.user_id, p.email, p.full_name, om.role AS org_role
     FROM organization_members om
     JOIN profiles p ON p.id = om.user_id
     WHERE om.organization_id = $1
     ORDER BY p.full_name`,
    [orgId],
  );
}

/**
 * Creates pending invitation.
 * @param {Object} input - Invitation input
 * @returns {Promise<Invitation>} Invitation with token
 */
export async function createInvitation(input: {
  organizationId: string;
  email: string;
  orgRole: OrgRole;
  teamRoles: { teamId: string; role: TeamRole }[];
  invitedBy: string;
}): Promise<Invitation> {
  if (input.teamRoles.length > 0) {
    const teamIds = input.teamRoles.map(tr => tr.teamId);
    const owned = await dbQuery<{ id: string }>(
      "SELECT id FROM teams WHERE organization_id = $1 AND id = ANY($2::uuid[])",
      [input.organizationId, teamIds],
    );
    if (owned.length !== new Set(teamIds).size) {
      throw new Error("Team not found in this organization");
    }
  }

  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
  const row = await dbOne<{
    id: string; organization_id: string; email: string; org_role: OrgRole;
    team_roles: { teamId: string; role: TeamRole }[]; token: string; status: string; expires_at: string;
  }>(
    `INSERT INTO invitations (organization_id, email, org_role, team_roles, token, invited_by, expires_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)
     RETURNING id, organization_id, email, org_role, team_roles, token, status, expires_at`,
    [
      input.organizationId,
      input.email.toLowerCase().trim(),
      input.orgRole,
      JSON.stringify(input.teamRoles),
      token,
      input.invitedBy,
      expiresAt,
    ],
  );
  if (!row) throw new Error("Failed to create invitation");
  return {
    id: row.id,
    organizationId: row.organization_id,
    email: row.email,
    orgRole: row.org_role,
    teamRoles: row.team_roles ?? [],
    token: row.token,
    status: row.status,
    expiresAt: row.expires_at,
  };
}

/**
 * Gets invitation by token.
 * @param {string} token - Invite token
 */
export async function getInvitationByToken(token: string): Promise<(Invitation & { organizationName: string }) | null> {
  const row = await dbOne<{
    id: string; organization_id: string; email: string; org_role: OrgRole;
    team_roles: { teamId: string; role: TeamRole }[];
    token: string; status: string; expires_at: string; org_name: string;
  }>(
    `SELECT i.*, o.name AS org_name
     FROM invitations i
     JOIN organizations o ON o.id = i.organization_id
     WHERE i.token = $1`,
    [token],
  );
  if (!row) return null;
  return {
    id: row.id,
    organizationId: row.organization_id,
    email: row.email,
    orgRole: row.org_role,
    teamRoles: row.team_roles ?? [],
    token: row.token,
    status: row.status,
    expiresAt: row.expires_at,
    organizationName: row.org_name,
  };
}

/**
 * Accepts invitation for authenticated user.
 * @param {string} token - Invite token
 * @param {string} userId - Accepting user
 */
export async function acceptInvitation(token: string, userId: string, userEmail: string): Promise<void> {
  await withTransaction(async (tx) => {
    // Atomic claim: the conditional UPDATE is the single-use gate, so two
    // concurrent accepts cannot both pass. A throw below rolls the claim back.
    const inv = await dbOne<{
      organization_id: string; email: string; org_role: OrgRole;
      team_roles: { teamId: string; role: TeamRole }[]; expires_at: string;
    }>(
      `UPDATE invitations SET status = 'accepted'
       WHERE token = $1 AND status = 'pending'
       RETURNING organization_id, email, org_role, team_roles, expires_at`,
      [token],
      tx,
    );
    if (!inv) throw new Error("Invitation invalid");
    if (new Date(inv.expires_at) < new Date()) throw new Error("Invitation expired");
    if (inv.email.toLowerCase() !== userEmail.toLowerCase()) throw new Error("Invitation email mismatch");

    await dbQuery(
      `INSERT INTO organization_members (organization_id, user_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (organization_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [inv.organization_id, userId, inv.org_role],
      tx,
    );

    for (const tr of inv.team_roles ?? []) {
      // Insert only when the team really belongs to the invitation's org —
      // blocks cross-tenant membership via a crafted team_roles payload.
      await dbQuery(
        `INSERT INTO team_members (team_id, user_id, role)
         SELECT t.id, $2, $3 FROM teams t
         WHERE t.id = $1 AND t.organization_id = $4
         ON CONFLICT (team_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
        [tr.teamId, userId, tr.role, inv.organization_id],
        tx,
      );
    }
  });
}

/**
 * Lists pending invitations for org.
 * @param {string} orgId - Organization id
 */
export async function listInvitations(orgId: string) {
  return dbQuery<{ id: string; email: string; org_role: OrgRole; status: string; created_at: string; token: string; expires_at: string }>(
    `SELECT id, email, org_role, status, created_at, token, expires_at
     FROM invitations WHERE organization_id = $1 AND status = 'pending'
     ORDER BY created_at DESC`,
    [orgId],
  );
}

/**
 * Updates organization settings.
 * @param {string} orgId - Org id
 * @param {Object} updates - Fields
 */
export async function updateOrganization(orgId: string, updates: { name?: string; plan?: string }) {
  const row = await dbOne<{ id: string; name: string; slug: string; plan: string }>(
    `UPDATE organizations SET
       name = COALESCE($2, name),
       plan = COALESCE($3, plan),
       updated_at = NOW()
     WHERE id = $1
     RETURNING id, name, slug, plan`,
    [orgId, updates.name ?? null, updates.plan ?? null],
  );
  if (!row) throw new Error("Organization not found");
  return { id: row.id, name: row.name, slug: row.slug, plan: row.plan };
}
