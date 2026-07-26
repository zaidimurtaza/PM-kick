import { forbidden } from "@/lib/validate";
import type { CurrentUser } from "@/lib/types";

/**
 * Parses PLATFORM_ADMIN_EMAILS (comma-separated, case-insensitive).
 * @returns {string[]} Allowed super-admin emails
 */
export function platformAdminEmails(): string[] {
  return (process.env.PLATFORM_ADMIN_EMAILS ?? "")
    .split(",")
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Whether the signed-in user is a platform super-admin (env allowlist).
 * @param {CurrentUser} user - Authenticated user
 * @returns {boolean} True when email matches PLATFORM_ADMIN_EMAILS
 */
export function isPlatformAdmin(user: Pick<CurrentUser, "email">): boolean {
  const email = user.email?.trim().toLowerCase();
  if (!email) return false;
  return platformAdminEmails().includes(email);
}

/**
 * Throws 403 when the caller is not a platform super-admin.
 * @param {CurrentUser} user - Authenticated user
 */
export function assertPlatformAdmin(user: CurrentUser): void {
  if (!isPlatformAdmin(user)) throw forbidden("Platform admin access required");
}
