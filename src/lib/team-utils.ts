/**
 * URL slug for a team display name.
 * @param {string} name - Team name
 * @returns {string} URL-safe slug
 */
export function teamSlug(name: string): string {
  return name.toLowerCase().replace(/\s+/g, "-");
}

/**
 * Base path for team-scoped routes.
 * @param {string} slug - Team slug
 * @returns {string} Path prefix
 */
export function teamBasePath(slug: string): string {
  return `/teams/${slug}`;
}

/**
 * Sub-navigation rendered under each team in the sidebar. `navKey` is the
 * permission key checked with `canSeeNav` — it must exist in NAV_ACCESS or the
 * item disappears for every role.
 */
export const TEAM_NAV_ITEMS = [
  { key: "projects", label: "Projects", path: "projects", navKey: "projects" },
  { key: "epics", label: "Epics", path: "epics", navKey: "teams" },
  { key: "sprints", label: "Sprints", path: "sprints", navKey: "sprints" },
  { key: "tasks", label: "Tasks", path: "tasks", navKey: "teams" },
  { key: "calendar", label: "Calendar", path: "calendar", navKey: "calendar" },
  { key: "files", label: "Files", path: "files", navKey: "files" },
] as const;
