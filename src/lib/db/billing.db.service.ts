import { dbOne, dbQuery } from "./query";
import type {
  BillingStatus, EffectiveLimits, OrgBilling, OrgUsage, PlanTier, PlatformOrgSummary,
} from "@/lib/billing/types";

function mapTier(r: Record<string, unknown>): PlanTier {
  return {
    id: r.id as string,
    name: r.name as string,
    description: (r.description as string) ?? "",
    maxMembers: r.max_members != null ? Number(r.max_members) : null,
    maxTeams: r.max_teams != null ? Number(r.max_teams) : null,
    maxProjects: r.max_projects != null ? Number(r.max_projects) : null,
    maxAgentTokensMonthly: r.max_agent_tokens_monthly != null ? Number(r.max_agent_tokens_monthly) : null,
    agentEnabled: Boolean(r.agent_enabled),
    sortOrder: Number(r.sort_order ?? 0),
  };
}

function mapBilling(r: Record<string, unknown>): OrgBilling {
  return {
    organizationId: r.organization_id as string,
    planTierId: r.plan_tier_id as string,
    billingStatus: r.billing_status as BillingStatus,
    isPaid: Boolean(r.is_paid),
    allowOverages: Boolean(r.allow_overages),
    overrideMaxMembers: r.override_max_members != null ? Number(r.override_max_members) : null,
    overrideMaxTeams: r.override_max_teams != null ? Number(r.override_max_teams) : null,
    overrideMaxProjects: r.override_max_projects != null ? Number(r.override_max_projects) : null,
    overrideMaxAgentTokensMonthly: r.override_max_agent_tokens_monthly != null
      ? Number(r.override_max_agent_tokens_monthly) : null,
    overrideAgentEnabled: r.override_agent_enabled != null ? Boolean(r.override_agent_enabled) : null,
    adminNotes: (r.admin_notes as string) ?? "",
    updatedAt: String(r.updated_at),
  };
}

/**
 * Resolves effective limits: tier defaults with org-specific overrides on top.
 * @param {PlanTier} tier - Base plan tier
 * @param {OrgBilling} billing - Org billing row
 * @returns {EffectiveLimits} Merged limits
 */
export function resolveEffectiveLimits(tier: PlanTier, billing: OrgBilling): EffectiveLimits {
  return {
    planTierId: tier.id,
    planTierName: tier.name,
    billingStatus: billing.billingStatus,
    isPaid: billing.isPaid,
    allowOverages: billing.allowOverages,
    maxMembers: billing.overrideMaxMembers ?? tier.maxMembers,
    maxTeams: billing.overrideMaxTeams ?? tier.maxTeams,
    maxProjects: billing.overrideMaxProjects ?? tier.maxProjects,
    maxAgentTokensMonthly: billing.overrideMaxAgentTokensMonthly ?? tier.maxAgentTokensMonthly,
    agentEnabled: billing.overrideAgentEnabled ?? tier.agentEnabled,
  };
}

/**
 * Lists all plan tiers ordered for display.
 * @returns {Promise<PlanTier[]>} Tier catalog
 */
export async function listPlanTiers(): Promise<PlanTier[]> {
  const rows = await dbQuery<Record<string, unknown>>(
    "SELECT * FROM plan_tiers ORDER BY sort_order, id",
  );
  return rows.map(mapTier);
}

/**
 * Updates a plan tier's limits (platform admin).
 * @param {string} tierId - Tier id
 * @param {Partial<PlanTier>} updates - Fields to change
 * @returns {Promise<PlanTier|null>} Updated tier
 */
export async function updatePlanTier(tierId: string, updates: Partial<PlanTier>): Promise<PlanTier | null> {
  const row = await dbOne<Record<string, unknown>>(
    `UPDATE plan_tiers SET
       name = COALESCE($2, name),
       description = COALESCE($3, description),
       max_members = $4,
       max_teams = $5,
       max_projects = $6,
       max_agent_tokens_monthly = $7,
       agent_enabled = COALESCE($8, agent_enabled),
       updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      tierId,
      updates.name ?? null,
      updates.description ?? null,
      updates.maxMembers ?? null,
      updates.maxTeams ?? null,
      updates.maxProjects ?? null,
      updates.maxAgentTokensMonthly ?? null,
      updates.agentEnabled ?? null,
    ],
  );
  return row ? mapTier(row) : null;
}

/**
 * Loads billing for one org, creating a default row if missing.
 * @param {string} orgId - Organization id
 * @returns {Promise<{ billing: OrgBilling; tier: PlanTier }>} Billing + tier
 */
export async function getOrgBilling(orgId: string): Promise<{ billing: OrgBilling; tier: PlanTier }> {
  let billingRow = await dbOne<Record<string, unknown>>(
    "SELECT * FROM org_billing WHERE organization_id = $1",
    [orgId],
  );
  if (!billingRow) {
    billingRow = await dbOne<Record<string, unknown>>(
      `INSERT INTO org_billing (organization_id) VALUES ($1)
       ON CONFLICT (organization_id) DO UPDATE SET updated_at = org_billing.updated_at
       RETURNING *`,
      [orgId],
    );
  }
  const billing = mapBilling(billingRow!);
  const tierRow = await dbOne<Record<string, unknown>>(
    "SELECT * FROM plan_tiers WHERE id = $1",
    [billing.planTierId],
  );
  return { billing, tier: mapTier(tierRow!) };
}

/**
 * Computes live usage counters for limit enforcement.
 * @param {string} orgId - Organization id
 * @returns {Promise<OrgUsage>} Usage snapshot
 */
export async function getOrgUsage(orgId: string): Promise<OrgUsage> {
  const row = await dbOne<Record<string, unknown>>(
    `SELECT
       (SELECT COUNT(*)::int FROM organization_members WHERE organization_id = $1) AS member_count,
       (SELECT COUNT(*)::int FROM teams WHERE organization_id = $1) AS team_count,
       (SELECT COUNT(*)::int FROM projects WHERE organization_id = $1) AS project_count,
       (SELECT COALESCE(SUM(total_tokens), 0)::bigint FROM agent_conversations
        WHERE organization_id = $1 AND updated_at >= date_trunc('month', NOW())) AS agent_tokens_month`,
    [orgId],
  );
  return {
    memberCount: Number(row?.member_count ?? 0),
    teamCount: Number(row?.team_count ?? 0),
    projectCount: Number(row?.project_count ?? 0),
    agentTokensThisMonth: Number(row?.agent_tokens_month ?? 0),
  };
}

/**
 * Returns effective limits + usage for an org (used by agent and invite gates).
 * @param {string} orgId - Organization id
 * @returns {Promise<{ limits: EffectiveLimits; usage: OrgUsage }>}
 */
export async function getOrgLimitsAndUsage(orgId: string) {
  const { billing, tier } = await getOrgBilling(orgId);
  const usage = await getOrgUsage(orgId);
  return { limits: resolveEffectiveLimits(tier, billing), usage };
}

/**
 * Lists every org with billing, limits, and usage for the platform admin UI.
 * @returns {Promise<PlatformOrgSummary[]>} All workspaces
 */
export async function listPlatformOrgs(): Promise<PlatformOrgSummary[]> {
  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT
       o.id, o.name, o.slug, o.plan AS legacy_plan, o.created_at,
       ob.organization_id, ob.plan_tier_id, ob.billing_status, ob.is_paid, ob.allow_overages,
       ob.override_max_members, ob.override_max_teams, ob.override_max_projects,
       ob.override_max_agent_tokens_monthly, ob.override_agent_enabled, ob.admin_notes, ob.updated_at,
       pt.id AS tier_id, pt.name AS tier_name, pt.description AS tier_description,
       pt.max_members, pt.max_teams, pt.max_projects, pt.max_agent_tokens_monthly,
       pt.agent_enabled, pt.sort_order,
       (SELECT COUNT(*)::int FROM organization_members om WHERE om.organization_id = o.id) AS member_count,
       (SELECT COUNT(*)::int FROM teams tm WHERE tm.organization_id = o.id) AS team_count,
       (SELECT COUNT(*)::int FROM projects p WHERE p.organization_id = o.id) AS project_count,
       (SELECT COALESCE(SUM(ac.total_tokens), 0)::bigint FROM agent_conversations ac
        WHERE ac.organization_id = o.id AND ac.updated_at >= date_trunc('month', NOW())) AS agent_tokens_month
     FROM organizations o
     LEFT JOIN org_billing ob ON ob.organization_id = o.id
     LEFT JOIN plan_tiers pt ON pt.id = COALESCE(ob.plan_tier_id, 'free')
     ORDER BY o.name`,
  );

  return rows.map(r => {
    const tier = mapTier({
      id: r.tier_id, name: r.tier_name, description: r.tier_description,
      max_members: r.max_members, max_teams: r.max_teams, max_projects: r.max_projects,
      max_agent_tokens_monthly: r.max_agent_tokens_monthly, agent_enabled: r.agent_enabled,
      sort_order: r.sort_order,
    });
    const billing = r.organization_id
      ? mapBilling(r)
      : {
          organizationId: r.id as string,
          planTierId: "free",
          billingStatus: "free" as BillingStatus,
          isPaid: false,
          allowOverages: false,
          overrideMaxMembers: null,
          overrideMaxTeams: null,
          overrideMaxProjects: null,
          overrideMaxAgentTokensMonthly: null,
          overrideAgentEnabled: null,
          adminNotes: "",
          updatedAt: String(r.created_at),
        };
    const usage: OrgUsage = {
      memberCount: Number(r.member_count ?? 0),
      teamCount: Number(r.team_count ?? 0),
      projectCount: Number(r.project_count ?? 0),
      agentTokensThisMonth: Number(r.agent_tokens_month ?? 0),
    };
    const limits = resolveEffectiveLimits(tier, billing);
    return {
      id: r.id as string,
      name: r.name as string,
      slug: r.slug as string,
      legacyPlan: (r.legacy_plan as string) ?? "free",
      billing,
      tier,
      limits,
      usage,
      createdAt: String(r.created_at),
    };
  });
}

/**
 * Updates org billing overrides (platform admin).
 * @param {string} orgId - Organization id
 * @param {object} input - Patch fields
 * @param {string} [updatedBy] - Admin user id
 * @returns {Promise<PlatformOrgSummary|null>} Updated org summary
 */
export async function updateOrgBilling(orgId: string, input: {
  planTierId?: string;
  billingStatus?: BillingStatus;
  isPaid?: boolean;
  allowOverages?: boolean;
  overrideMaxMembers?: number | null;
  overrideMaxTeams?: number | null;
  overrideMaxProjects?: number | null;
  overrideMaxAgentTokensMonthly?: number | null;
  overrideAgentEnabled?: boolean | null;
  adminNotes?: string;
  syncLegacyPlan?: boolean;
}, updatedBy?: string): Promise<PlatformOrgSummary | null> {
  await dbQuery(
    `INSERT INTO org_billing (organization_id) VALUES ($1) ON CONFLICT DO NOTHING`,
    [orgId],
  );

  const current = await dbOne<Record<string, unknown>>(
    "SELECT * FROM org_billing WHERE organization_id = $1",
    [orgId],
  );
  if (!current) return null;

  const billing = mapBilling(current);
  const next = {
    planTierId: input.planTierId ?? billing.planTierId,
    billingStatus: input.billingStatus ?? billing.billingStatus,
    isPaid: input.isPaid ?? billing.isPaid,
    allowOverages: input.allowOverages ?? billing.allowOverages,
    overrideMaxMembers: input.overrideMaxMembers !== undefined ? input.overrideMaxMembers : billing.overrideMaxMembers,
    overrideMaxTeams: input.overrideMaxTeams !== undefined ? input.overrideMaxTeams : billing.overrideMaxTeams,
    overrideMaxProjects: input.overrideMaxProjects !== undefined ? input.overrideMaxProjects : billing.overrideMaxProjects,
    overrideMaxAgentTokensMonthly: input.overrideMaxAgentTokensMonthly !== undefined
      ? input.overrideMaxAgentTokensMonthly : billing.overrideMaxAgentTokensMonthly,
    overrideAgentEnabled: input.overrideAgentEnabled !== undefined
      ? input.overrideAgentEnabled : billing.overrideAgentEnabled,
    adminNotes: input.adminNotes ?? billing.adminNotes,
  };

  await dbQuery(
    `UPDATE org_billing SET
       plan_tier_id = $2, billing_status = $3, is_paid = $4, allow_overages = $5,
       override_max_members = $6, override_max_teams = $7, override_max_projects = $8,
       override_max_agent_tokens_monthly = $9, override_agent_enabled = $10,
       admin_notes = $11, updated_by = $12, updated_at = NOW()
     WHERE organization_id = $1`,
    [
      orgId, next.planTierId, next.billingStatus, next.isPaid, next.allowOverages,
      next.overrideMaxMembers, next.overrideMaxTeams, next.overrideMaxProjects,
      next.overrideMaxAgentTokensMonthly, next.overrideAgentEnabled,
      next.adminNotes, updatedBy ?? null,
    ],
  );

  if (input.syncLegacyPlan !== false) {
    const tier = await dbOne<{ name: string }>("SELECT name FROM plan_tiers WHERE id = $1", [next.planTierId]);
    if (tier) {
      await dbQuery("UPDATE organizations SET plan = $2, updated_at = NOW() WHERE id = $1", [orgId, tier.name]);
    }
  }

  const all = await listPlatformOrgs();
  return all.find(o => o.id === orgId) ?? null;
}
