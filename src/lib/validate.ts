import type { CurrentUser, TeamRole } from '@/lib/types';

/**
 * Request validation, pagination and team-scoped authorization helpers.
 *
 * Deliberately free of any `next/*` import so this logic can be unit-tested
 * directly under the Node test runner. The HTTP-facing wrappers that need the
 * Next runtime live in ./api, which re-exports everything here.
 */

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export const badRequest = (m: string) => new ApiError(400, m);
export const notFound = (m = "Not found") => new ApiError(404, m);
export const forbidden = (m = "Not available for your role") => new ApiError(403, m);

/**
 * Parses a JSON body, turning malformed input into a 400 rather than a 500.
 * @param {Request} request - Incoming request
 * @returns {Promise<Record<string, unknown>>} Parsed object
 */
export async function readJson(request: Request): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw badRequest("Request body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

const MAX_PAGE_SIZE = 100;

/**
 * Reads page/pageSize, clamping both. Unparseable input falls back to the
 * default instead of reaching SQL as `LIMIT NaN`.
 * @param {URLSearchParams} params - Query string
 * @param {number} [defaultSize] - Page size when unspecified
 * @returns {{page: number, pageSize: number, offset: number}} Pagination
 */
export function parsePagination(params: URLSearchParams, defaultSize = 25) {
  const rawPage = Number(params.get("page"));
  const rawSize = Number(params.get("pageSize"));
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const size = Number.isFinite(rawSize) && rawSize >= 1 ? Math.floor(rawSize) : defaultSize;
  const pageSize = Math.min(size, MAX_PAGE_SIZE);
  return { page, pageSize, offset: (page - 1) * pageSize };
}

/**
 * Returns value if it is one of `allowed`, else `fallback`.
 * @template T
 */
export function optionalEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? value as T : fallback;
}

/**
 * Returns value if it is one of `allowed`, else undefined (for optional filters).
 * @template T
 */
export function enumOrUndefined<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? value as T : undefined;
}

/**
 * Validates an enum that the caller must supply correctly.
 * @template T
 * @throws {ApiError} 400 when absent or unrecognised
 */
export function requireEnum<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw badRequest(`${field} must be one of: ${allowed.join(", ")}`);
  }
  return value as T;
}

/**
 * Trims and length-checks a required string field.
 * @throws {ApiError} 400 when empty or oversized
 */
export function requireString(value: unknown, field: string, maxLength = 500): string {
  if (typeof value !== "string" || !value.trim()) throw badRequest(`${field} is required`);
  const trimmed = value.trim();
  if (trimmed.length > maxLength) throw badRequest(`${field} must be ${maxLength} characters or fewer`);
  return trimmed;
}

/**
 * Optional string with a length ceiling; undefined when not supplied.
 */
export function optionalString(value: unknown, field: string, maxLength = 10000): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw badRequest(`${field} must be a string`);
  if (value.length > maxLength) throw badRequest(`${field} must be ${maxLength} characters or fewer`);
  return value;
}

/**
 * Bounded finite number. Rejects NaN/Infinity so they cannot reach NUMERIC columns.
 * @throws {ApiError} 400 when not a finite number in range
 */
export function requireNumber(value: unknown, field: string, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) throw badRequest(`${field} must be a number`);
  if (n < min || n > max) throw badRequest(`${field} must be between ${min} and ${max}`);
  return n;
}

/** Optional bounded number; undefined when not supplied. */
export function optionalNumber(value: unknown, field: string, min: number, max: number): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return requireNumber(value, field, min, max);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validates a UUID before it reaches a uuid column — Postgres raises 22P02 on a
 * malformed one, which surfaces as an opaque 500.
 * @throws {ApiError} 400 when not a UUID
 */
export function requireUuid(value: unknown, field: string): string {
  if (typeof value !== "string" || !UUID_RE.test(value)) throw badRequest(`${field} must be a valid id`);
  return value;
}

/** Optional UUID; undefined when absent, null when explicitly cleared. */
export function optionalUuid(value: unknown, field: string): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  return requireUuid(value, field);
}

/** ISO date (YYYY-MM-DD) validation. */
export function requireDate(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw badRequest(`${field} must be a date in YYYY-MM-DD format`);
  }
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw badRequest(`${field} is not a real date`);
  return value;
}

// ---------------------------------------------------------------------------
// Team-scoped authorization
// ---------------------------------------------------------------------------

/**
 * The team role a user holds, or null if they are not a member. Org admins are
 * treated as leads everywhere — they administer the whole workspace.
 * @param {CurrentUser} user - Session user
 * @param {string} teamId - Team id
 * @returns {TeamRole|null} Effective team role
 */
export function teamRoleFor(user: CurrentUser, teamId: string): TeamRole | null {
  if (user.orgRole === "org_admin") return "lead";
  return user.teams?.find(t => t.id === teamId)?.role ?? null;
}

/**
 * Read access to a team. The workspace model is Linear/Jira-style: any member
 * of the org may BROWSE any team in that org (the slug is always resolved within
 * the caller's tenant before this runs), so a plain member isn't a dead account.
 * A non-member reads as a `viewer`; the write helpers below still require real
 * team membership, so this grants reading, never editing.
 * @param {CurrentUser} user - Session user
 * @param {string} teamId - Team id (already confirmed to be in the caller's org)
 * @returns {TeamRole} The caller's effective role for this team (>= viewer)
 */
export function assertTeamAccess(user: CurrentUser, teamId: string): TeamRole {
  return teamRoleFor(user, teamId) ?? "viewer";
}

/**
 * Asserts the caller may modify this team's work items. Requires real membership
 * as a contributor or lead — a browsing non-member (or a team viewer) is
 * read-only. This is where cross-team write protection lives.
 * @throws {ApiError} 403 when read-only / not a member
 */
export function assertTeamWrite(user: CurrentUser, teamId: string): TeamRole {
  const role = teamRoleFor(user, teamId);
  if (!role || role === "viewer") throw forbidden("You have read-only access to this team");
  return role;
}

/**
 * Asserts the caller may perform team-management actions (sprints, epics,
 * budgets, deletions).
 * @throws {ApiError} 403 when not a lead or org admin
 */
export function assertTeamLead(user: CurrentUser, teamId: string): void {
  if (teamRoleFor(user, teamId) !== "lead") throw forbidden("Requires team lead or admin");
}

// ---------------------------------------------------------------------------
// Rate limiting
// ---------------------------------------------------------------------------

const buckets = new Map<string, { count: number; resetAt: number }>();

/**
 * Fixed-window limiter keyed by caller. In-process only: it protects a single
 * instance and is meant for expensive endpoints (LLM calls, invite email). A
 * multi-instance deployment needs a shared store to be authoritative.
 * @param {string} key - Bucket key, usually `${route}:${userId}`
 * @param {number} limit - Requests allowed per window
 * @param {number} windowMs - Window length
 * @throws {ApiError} 429 when exhausted
 */
export function rateLimit(key: string, limit: number, windowMs: number): void {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (buckets.size > 10_000) {
      for (const [k, v] of buckets) if (now >= v.resetAt) buckets.delete(k);
    }
    return;
  }
  if (bucket.count >= limit) {
    const seconds = Math.ceil((bucket.resetAt - now) / 1000);
    throw new ApiError(429, `Too many requests. Try again in ${seconds}s.`);
  }
  bucket.count += 1;
}
