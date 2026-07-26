/** Client-safe nav permissions */

export type Role = "pm" | "engineer" | "viewer" | "admin";

const ALL_ROLES: Role[] = ["pm", "engineer", "viewer", "admin"];

/**
 * Which roles may see each nav destination. `canSeeNav` returns false for an
 * unknown key, so a page is hidden from all navigation simply by having no entry
 * here. Issues and Resourcing are intentionally omitted: the product keeps its
 * primary nav minimal and those pages are reachable by direct URL only.
 *
 * `files` stays because Files is surfaced contextually inside each team
 * (TEAM_NAV_ITEMS), not as a global item.
 *
 * Mirrors `PERMISSIONS` in `@/lib/rbac`: a role appears here when its rbac entry
 * is anything other than `false` (read-only counts as visible).
 */
const NAV_ACCESS: Record<string, Role[] | "all"> = {
  agent: "all",
  "my-work": "all",
  calendar: ALL_ROLES,
  dashboard: ALL_ROLES,
  projects: ALL_ROLES,
  portfolio: ALL_ROLES,
  teams: ALL_ROLES,
  files: ALL_ROLES,
  // Members (viewers) browse the workspace read-only, so these are visible to all.
  sprints: ALL_ROLES,
  reports: ALL_ROLES,
  people: ALL_ROLES,
  financials: ["pm", "admin"],
  settings: ["admin"],
};

/**
 * Whether a role can see a sidebar nav item.
 * @param {Role} role - User role
 * @param {string} navKey - Nav item key
 * @returns {boolean} Visible in sidebar
 */
export function canSeeNav(role: Role, navKey: string): boolean {
  const access = NAV_ACCESS[navKey];
  if (!access) return false;
  if (access === "all") return true;
  return access.includes(role);
}

/**
 * Whether role can create tasks.
 * @param {Role} role - User role
 * @returns {boolean} Can create tasks
 */
export function canCreateTasks(role: Role): boolean {
  return role === "pm" || role === "admin" || role === "engineer";
}

/**
 * Whether role can approve epic budget.
 * @param {Role} role - User role
 * @returns {boolean} Can approve budget
 */
export function canApproveBudget(role: Role): boolean {
  return role === "pm" || role === "admin";
}

/**
 * @deprecated Issues merged into task model in nav — kept for legacy routes
 */
export function canEditIssues(role: Role): boolean {
  return role === "pm" || role === "admin" || role === "engineer";
}

export function canEditStories(role: Role): boolean {
  return role === "pm" || role === "admin" || role === "engineer";
}
