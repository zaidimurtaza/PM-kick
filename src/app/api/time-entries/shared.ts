import { badRequest, forbidden } from "@/lib/api";
import type { CurrentUser, TimeEntry } from "@/lib/types";

/**
 * Helpers shared by the time-entry collection and item routes. They live beside
 * the routes rather than inside them because a `route.ts` may only export HTTP
 * method handlers.
 */

/** Roles that may log or edit time on someone else's behalf. */
const DELEGATE_ROLES: readonly string[] = ["admin", "pm"];

/**
 * Whether the caller may act on other people's time entries.
 * @param {CurrentUser} user - Session user
 * @returns {boolean} True for admin/pm
 */
export function canLogForOthers(user: CurrentUser): boolean {
  return DELEGATE_ROLES.includes(user.role);
}

/**
 * Asserts the caller may track time at all. Viewers are read-only everywhere
 * and must never be able to write to the ledger that drives every budget number.
 * @param {CurrentUser} user - Session user
 * @throws {ApiError} 403 for viewers
 */
export function assertCanTrackTime(user: CurrentUser): void {
  if (user.role === "viewer") throw forbidden("Viewers cannot track time");
}

/**
 * Asserts the caller owns this entry or is an admin/pm.
 * @param {CurrentUser} user - Session user
 * @param {string} ownerId - Entry's user id
 * @throws {ApiError} 403 when neither owner nor delegate
 */
export function assertCanModifyEntry(user: CurrentUser, ownerId: string): void {
  if (ownerId === user.id || canLogForOthers(user)) return;
  throw forbidden("You can only change your own time entries");
}

/**
 * Optional boolean field. Rejects a supplied non-boolean instead of silently
 * coercing the string "false" to true.
 * @param {unknown} value - Raw field
 * @param {string} field - Field name for the error message
 * @returns {boolean|undefined} Parsed value, undefined when absent
 */
export function optionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  throw badRequest(`${field} must be true or false`);
}

/**
 * Shapes a stored entry for the client, resolving display names from maps the
 * caller loaded once rather than with a lookup per row.
 * @param {TimeEntry} entry - Stored entry
 * @param {CurrentUser} user - Session user, for the per-row edit affordance
 * @param {Map<string, string>} userNames - userId → display name
 * @param {Map<string, string>} projectNames - projectId → project name
 * @returns {object} Serialisable row
 */
export function serializeEntry(
  entry: TimeEntry,
  user: CurrentUser,
  userNames: Map<string, string>,
  projectNames: Map<string, string>,
) {
  return {
    id: entry.id,
    userId: entry.userId,
    userName: userNames.get(entry.userId) ?? "Unknown",
    projectId: entry.projectId,
    projectName: projectNames.get(entry.projectId) ?? "Unknown",
    taskId: entry.taskId,
    hours: entry.hours,
    date: entry.date,
    billable: entry.billable,
    note: entry.note,
    costRate: entry.costRate,
    billRate: entry.billRate,
    cost: Number((entry.hours * entry.costRate).toFixed(2)),
    billed: entry.billable ? Number((entry.hours * entry.billRate).toFixed(2)) : 0,
    canEdit: entry.userId === user.id || canLogForOthers(user),
  };
}
