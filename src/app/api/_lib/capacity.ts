import { getCapacity, getSprintAssignedHours, type Sprint } from "@/lib/store";

/**
 * Shared capacity derivation.
 *
 * `capacities.hours_assigned` has never had a writer, so anything reading it got
 * a structural zero. Every surface that shows a utilization number (Resourcing
 * grid, People roster, member profile) now derives the assigned side from the
 * tasks a person actually owns in the sprint, and the available side from an
 * explicit `capacities` row when one exists — falling back to the member's
 * `weekly_hours` scaled to the sprint length. Callers get `isDefault` so the UI
 * can say which of the two it is rather than presenting a guess as a setting.
 *
 * Colocated under `app/api/_lib` (a private, non-routable folder) because it is
 * shared between route handlers only.
 */

/** Story points → hours, used for work that has no logged time yet. */
export const HOURS_PER_POINT = 6;

/** Working days in a week — turns weekly hours into a per-day rate. */
const WORKING_DAYS_PER_WEEK = 5;

/** Sprint length assumed when a sprint has unusable dates. */
const FALLBACK_SPRINT_WEEKS = 2;

/** Guard against a runaway loop if a sprint carries an absurd end date. */
const MAX_SPRINT_DAYS = 400;

export interface MemberCapacity {
  /** Hours the person can take on: explicit setting, or weekly hours × sprint weeks. */
  hoursAvailable: number;
  /** Hours already committed, derived from the sprint tasks they own. */
  hoursAssigned: number;
  /** assigned / available, as a percentage. */
  utilization: number;
  /** True when `hoursAvailable` was computed, not set by a human. */
  isDefault: boolean;
  /** Open tasks behind `hoursAssigned`. */
  taskCount: number;
  /** Story points behind `hoursAssigned`. */
  points: number;
}

/** The member fields the derivation needs — satisfied by `OrgMember`. */
export interface CapacityMember {
  id: string;
  weeklyHours: number;
}

/**
 * Counts Mon–Fri days in a sprint, inclusive of both endpoints. Calendar days
 * would over-state a sprint that spans a weekend.
 * @param {Sprint} sprint - Sprint with ISO start/end dates
 * @returns {number} Working days, 0 when the dates are unusable
 */
export function sprintWorkingDays(sprint: Pick<Sprint, "startDate" | "endDate">): number {
  const start = new Date(`${sprint.startDate}T00:00:00Z`);
  const end = new Date(`${sprint.endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 0;
  const days = Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1;
  if (days > MAX_SPRINT_DAYS) return 0;
  let working = 0;
  for (let i = 0; i < days; i++) {
    const day = new Date(start.getTime() + i * 86_400_000).getUTCDay();
    if (day !== 0 && day !== 6) working++;
  }
  return working;
}

/**
 * Sprint length in weeks, from its working days.
 * @param {Sprint} sprint - Sprint with ISO start/end dates
 * @returns {number} Weeks (fractional), falling back to two when dates are unusable
 */
export function sprintWeeks(sprint: Pick<Sprint, "startDate" | "endDate">): number {
  const working = sprintWorkingDays(sprint);
  return working > 0 ? working / WORKING_DAYS_PER_WEEK : FALLBACK_SPRINT_WEEKS;
}

/**
 * The available-hours default for a member on a sprint, used when nobody has set
 * an explicit capacity.
 * @param {number} weeklyHours - Member's contracted weekly hours
 * @param {Sprint} sprint - Sprint being planned
 * @returns {number} Whole hours
 */
export function defaultHoursAvailable(weeklyHours: number, sprint: Pick<Sprint, "startDate" | "endDate">): number {
  const hours = (Number.isFinite(weeklyHours) ? weeklyHours : 0) * sprintWeeks(sprint);
  return Math.max(0, Math.round(hours));
}

/**
 * Real capacity for every supplied member on one sprint.
 *
 * Two reads, regardless of team size — the assigned side is one grouped query
 * over the sprint's tasks, the available side one query over `capacities`.
 * @param {string} orgId - Tenant
 * @param {Sprint} sprint - Sprint to derive for
 * @param {CapacityMember[]} members - Members to include
 * @returns {Promise<Map<string, MemberCapacity>>} Keyed by user id
 */
export async function buildSprintCapacity(
  orgId: string,
  sprint: Sprint,
  members: CapacityMember[],
): Promise<Map<string, MemberCapacity>> {
  const [assignedRows, explicitRows] = await Promise.all([
    getSprintAssignedHours(orgId, sprint.id, HOURS_PER_POINT),
    getCapacity(orgId, sprint.id),
  ]);
  const assignedBy = new Map(assignedRows.map(r => [r.user_id, r]));
  const explicitBy = new Map(explicitRows.map(c => [c.userId, c]));

  return new Map(members.map(member => {
    const assigned = assignedBy.get(member.id);
    const explicit = explicitBy.get(member.id);
    const hoursAssigned = Math.round(Number(assigned?.assigned_hours ?? 0));
    const isDefault = explicit === undefined;
    const hoursAvailable = isDefault
      ? defaultHoursAvailable(member.weeklyHours, sprint)
      : Math.round(explicit.hoursAvailable);
    return [member.id, {
      hoursAvailable,
      hoursAssigned,
      utilization: hoursAvailable > 0 ? Math.round((hoursAssigned / hoursAvailable) * 100) : 0,
      isDefault,
      taskCount: Number(assigned?.task_count ?? 0),
      points: Number(assigned?.points ?? 0),
    }] as const;
  }));
}

/** Capacity for a member with no sprint to derive against — an honest zero. */
export const EMPTY_CAPACITY: MemberCapacity = {
  hoursAvailable: 0, hoursAssigned: 0, utilization: 0, isDefault: true, taskCount: 0, points: 0,
};

/**
 * The sprint a capacity view should default to: the active one, else the most
 * recent that has started, else the earliest known.
 *
 * `getSprints` returns start_date DESC, so the old `sprints[sprints.length - 1]`
 * was reading the *oldest* sprint in the org.
 * @param {Sprint[]} sprints - Sprints in any order
 * @returns {Sprint|undefined} Current sprint
 */
export function pickCurrentSprint(sprints: Sprint[]): Sprint | undefined {
  const ascending = sortSprints(sprints);
  const active = ascending.find(s => s.status === "active");
  if (active) return active;
  const today = new Date().toISOString().slice(0, 10);
  const started = ascending.filter(s => s.startDate <= today);
  return started[started.length - 1] ?? ascending[0];
}

/**
 * A window of sprints around the current one — current first, then upcoming,
 * back-filled with recent past sprints when there is nothing ahead.
 * @param {Sprint[]} sprints - Sprints in any order
 * @param {number} count - Window size
 * @returns {Sprint[]} Chronological window
 */
export function selectSprintWindow(sprints: Sprint[], count: number): Sprint[] {
  const ascending = sortSprints(sprints);
  if (ascending.length <= count) return ascending;
  const current = pickCurrentSprint(ascending);
  const index = current ? ascending.findIndex(s => s.id === current.id) : 0;
  const start = Math.min(Math.max(index, 0), ascending.length - count);
  return ascending.slice(start, start + count);
}

/** Chronological copy — never mutates the caller's array. */
function sortSprints(sprints: Sprint[]): Sprint[] {
  return [...sprints].sort((a, b) => a.startDate.localeCompare(b.startDate));
}
