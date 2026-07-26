import type { OrgRole, Role, TeamRole } from "./types";

// A plain org member resolves to `viewer`. In the Linear/Jira model a member can
// BROWSE the workspace read-only — so viewers get read access to the shared work
// surfaces (teams/board/sprints/reports/team roster). Editing is still gated by
// the team write helpers and the `*Edit` keys below; money (financials) and admin
// (settings) stay restricted.
export const PERMISSIONS = {
  portfolio: { admin: "full", pm: "full", engineer: "full", viewer: "read_only_no_budget" },
  projectsEdit: { admin: true, pm: true, engineer: false, viewer: false },
  backlogEdit: { admin: "full", pm: "full", engineer: "comment_only", viewer: false },
  sprintBoard: { admin: "full", pm: "full", engineer: "full_own_highlighted", viewer: "read_only" },
  issues: { admin: "full", pm: "full", engineer: "full", viewer: "read_only" },
  resourcing: { admin: "full", pm: "full", engineer: "own_row_only", viewer: "read_only" },
  financials: { admin: "full", pm: "full", engineer: false, viewer: false },
  reports: { admin: "full", pm: "full", engineer: "own_team_only", viewer: "read_only" },
  team: { admin: "full", pm: "full", engineer: "own_row_only", viewer: "read_only" },
  agent: { admin: "all_in_scope", pm: "all_in_scope", engineer: "own_tasks_backlog", viewer: "read_only" },
  dashboard: { admin: "full", pm: "full", engineer: "full", viewer: "read_only" },
  calendar: { admin: "full", pm: "full", engineer: "full", viewer: "read_only" },
  teams: { admin: "full", pm: "full", engineer: "full", viewer: "read_only" },
  settings: { admin: true, pm: false, engineer: false, viewer: false },
  files: { admin: "full", pm: "full", engineer: "full", viewer: "read_only" },
} as const;

/**
 * Resolves effective app role from org + team memberships.
 * @param {OrgRole} orgRole - Organization role
 * @param {TeamRole[]} teamRoles - Team roles in active org
 * @returns {Role} Effective role for permissions
 */
export function resolveAppRole(orgRole: OrgRole, teamRoles: TeamRole[]): Role {
  if (orgRole === "org_admin") return "admin";
  if (teamRoles.includes("lead")) return "pm";
  if (teamRoles.includes("contributor")) return "engineer";
  return "viewer";
}

/**
 * Whether role can access a page key.
 * @param {Role} role - Effective role
 * @param {keyof typeof PERMISSIONS} page - Page key
 * @returns {boolean} Allowed
 */
export function canAccess(role: Role, page: keyof typeof PERMISSIONS): boolean {
  const perm = PERMISSIONS[page][role];
  return perm !== false && perm !== undefined;
}

/**
 * Whether user can mutate entity in team.
 * @param {Role} role - Effective role
 * @returns {boolean} Can write
 */
export function canWriteWork(role: Role): boolean {
  return role === "admin" || role === "pm" || role === "engineer";
}

/**
 * Whether user can manage org settings and invites.
 * @param {OrgRole} orgRole - Org role
 * @returns {boolean} Is org admin
 */
export function isOrgAdmin(orgRole: OrgRole): boolean {
  return orgRole === "org_admin";
}
