/** Billing status for an organization. */
export type BillingStatus = "free" | "trial" | "paid" | "suspended";

/** Universal plan tier definition. NULL limits = unlimited. */
export interface PlanTier {
  id: string;
  name: string;
  description: string;
  maxMembers: number | null;
  maxTeams: number | null;
  maxProjects: number | null;
  maxAgentTokensMonthly: number | null;
  agentEnabled: boolean;
  sortOrder: number;
}

/** Per-org billing record with optional limit overrides. */
export interface OrgBilling {
  organizationId: string;
  planTierId: string;
  billingStatus: BillingStatus;
  isPaid: boolean;
  allowOverages: boolean;
  overrideMaxMembers: number | null;
  overrideMaxTeams: number | null;
  overrideMaxProjects: number | null;
  overrideMaxAgentTokensMonthly: number | null;
  overrideAgentEnabled: boolean | null;
  adminNotes: string;
  updatedAt: string;
}

/** Resolved limits after applying tier + org overrides. */
export interface EffectiveLimits {
  planTierId: string;
  planTierName: string;
  billingStatus: BillingStatus;
  isPaid: boolean;
  allowOverages: boolean;
  maxMembers: number | null;
  maxTeams: number | null;
  maxProjects: number | null;
  maxAgentTokensMonthly: number | null;
  agentEnabled: boolean;
}

/** Current usage counters for limit checks. */
export interface OrgUsage {
  memberCount: number;
  teamCount: number;
  projectCount: number;
  agentTokensThisMonth: number;
}

/** Org row for the platform admin dashboard. */
export interface PlatformOrgSummary {
  id: string;
  name: string;
  slug: string;
  legacyPlan: string;
  billing: OrgBilling;
  tier: PlanTier;
  limits: EffectiveLimits;
  usage: OrgUsage;
  createdAt: string;
}
