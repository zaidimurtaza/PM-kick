import { assertTeamAccess, assertTeamLead, assertTeamWrite, forbidden, notFound } from "@/lib/api";
import { getTeamBySlug } from "@/lib/store";
import type { CurrentUser, Team, TeamRole } from "@/lib/types";

/** A resolved `[slug]` team plus the caller's effective role inside it. */
export interface TeamScope {
  team: Team;
  role: TeamRole;
}

/**
 * Resolves `[slug]` inside the caller's org. Kept separate from the access
 * checks so "team does not exist" stays a 404 and "you are not in it" stays a
 * 403 — collapsing the two would leak which slugs exist in other orgs.
 * @param {CurrentUser} user - Session user
 * @param {string} slug - Team slug from the URL
 * @returns {Promise<Team>} The team
 * @throws {ApiError} 404 when no such team in this org
 */
async function resolveTeam(user: CurrentUser, slug: string): Promise<Team> {
  const team = await getTeamBySlug(user.tenantId, slug);
  if (!team) throw notFound("Team not found");
  return team;
}

/**
 * Team scope for reads. Every `/api/teams/[slug]/**` GET must go through this:
 * `resolveAppRole` promotes any team lead to a workspace-wide `pm`, so without
 * a per-team membership check one team's lead could read every other backlog.
 * @param {CurrentUser} user - Session user
 * @param {string} slug - Team slug
 * @returns {Promise<TeamScope>} Team and the caller's role in it
 * @throws {ApiError} 404 unknown team, 403 not a member
 */
export async function teamReadScope(user: CurrentUser, slug: string): Promise<TeamScope> {
  const team = await resolveTeam(user, slug);
  return { team, role: assertTeamAccess(user, team.id) };
}

/**
 * Team scope for work-item writes (tasks). Viewers are rejected.
 * @param {CurrentUser} user - Session user
 * @param {string} slug - Team slug
 * @returns {Promise<TeamScope>} Team and the caller's role in it
 * @throws {ApiError} 404 unknown team, 403 not a member or read-only
 */
export async function teamWriteScope(user: CurrentUser, slug: string): Promise<TeamScope> {
  const team = await resolveTeam(user, slug);
  return { team, role: assertTeamWrite(user, team.id) };
}

/**
 * Team scope for planning and destructive actions (epics, sprints, deletes,
 * backlog ordering). Org admins count as leads everywhere.
 * @param {CurrentUser} user - Session user
 * @param {string} slug - Team slug
 * @returns {Promise<TeamScope>} Team, role always `lead`
 * @throws {ApiError} 404 unknown team, 403 not a lead
 */
export async function teamLeadScope(user: CurrentUser, slug: string): Promise<TeamScope> {
  const team = await resolveTeam(user, slug);
  assertTeamLead(user, team.id);
  return { team, role: "lead" };
}

/**
 * Task-edit rule (collaborative model): any writer — Contributor or Lead — may
 * edit and move any task in their team. Viewers and non-members are already
 * rejected upstream by `teamWriteScope`, so this only re-asserts that floor as
 * defense-in-depth. Structure (projects/epics/sprints, backlog rank, delete)
 * stays Lead-only via the dedicated lead-scoped routes, not here.
 * @param {TeamRole} role - Caller's role in the owning team
 * @throws {ApiError} 403 when read-only
 */
export function assertTaskEditable(role: TeamRole): void {
  if (role === "viewer") throw forbidden("You have read-only access to this team");
}
