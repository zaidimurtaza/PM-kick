import { badRequest } from "@/lib/validate";
import type { EffectiveLimits, OrgUsage } from "@/lib/billing/types";

type LimitKey = "members" | "teams" | "projects" | "agentTokens";

/**
 * Returns true when usage is within limit, or limit is null (unlimited).
 * @param {number|null} limit - Max allowed
 * @param {number} current - Current usage
 * @returns {boolean} Within limit
 */
function withinLimit(limit: number | null, current: number): boolean {
  if (limit == null) return true;
  return current < limit;
}

/**
 * Checks whether an org may perform an action that consumes a limit slot.
 * Paid orgs with allowOverages=true never hard-block (soft limit only).
 * @param {EffectiveLimits} limits - Resolved limits
 * @param {OrgUsage} usage - Current usage
 * @param {LimitKey} key - Which limit to check
 * @param {number} [delta=1] - How much the action would add
 * @throws {ApiError} 403 when hard limit exceeded
 */
export function assertWithinLimit(
  limits: EffectiveLimits,
  usage: OrgUsage,
  key: LimitKey,
  delta = 1,
): void {
  if (limits.billingStatus === "suspended") {
    throw badRequest("This workspace is suspended. Contact support.");
  }
  if (limits.allowOverages) return;

  const checks: Record<LimitKey, { limit: number | null; used: number; label: string }> = {
    members: { limit: limits.maxMembers, used: usage.memberCount, label: "members" },
    teams: { limit: limits.maxTeams, used: usage.teamCount, label: "teams" },
    projects: { limit: limits.maxProjects, used: usage.projectCount, label: "projects" },
    agentTokens: { limit: limits.maxAgentTokensMonthly, used: usage.agentTokensThisMonth, label: "agent tokens this month" },
  };

  const { limit, used, label } = checks[key];
  if (limit != null && used + delta > limit) {
    throw badRequest(
      `${limits.planTierName} plan limit reached: ${used}/${limit} ${label}. Upgrade or ask an admin to enable overages.`,
    );
  }
}

/**
 * Agent-specific gate: disabled tier or token quota exhausted.
 * @param {EffectiveLimits} limits - Resolved limits
 * @param {OrgUsage} usage - Current usage
 * @throws {ApiError} 403 when agent use is blocked
 */
export function assertAgentAllowed(limits: EffectiveLimits, usage: OrgUsage): void {
  if (limits.billingStatus === "suspended") {
    throw badRequest("This workspace is suspended. Contact support.");
  }
  if (!limits.agentEnabled) {
    throw badRequest("Agent is not enabled on this workspace plan.");
  }
  assertWithinLimit(limits, usage, "agentTokens", 0);
}
