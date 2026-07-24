import { createAdminClient } from "@/utils/supabase/server";

/**
 * Invitation email — sent through Supabase Auth (no third-party provider).
 *
 * Supabase has no generic "send email" API; its only mechanism is Auth-triggered
 * mail. So we use the admin API:
 *   - New address        -> inviteUserByEmail (the "Invite user" template)
 *   - Existing account   -> signInWithOtp magic link (the "Magic Link" template)
 * Both deliver a link that routes through /auth/callback to our /invite/[token]
 * accept page, where org + team roles are applied.
 *
 * Requires SUPABASE_SERVICE_ROLE_KEY (already set) and, in the Supabase
 * dashboard: an SMTP sender (Auth → SMTP) and the app origin added to Auth →
 * URL Configuration → Redirect URLs. Sending is BEST-EFFORT and never throws —
 * callers fall back to the copyable invite link.
 */

export interface SendInviteInput {
  /** Invitee email. */
  email: string;
  /** Fully-qualified URL Supabase redirects to after the link is verified. */
  redirectTo: string;
}

export interface InviteEmailResult {
  sent: boolean;
  /** True when no service-role key is configured (dev / not set up). */
  skipped?: boolean;
  /** Present when Supabase rejected the send. */
  error?: string;
}

/**
 * Sends (or re-sends) an invitation email via Supabase Auth. Never throws.
 * @param {SendInviteInput} input - Invitee email + post-verify redirect
 * @returns {Promise<InviteEmailResult>} Outcome
 */
export async function sendInviteEmail({ email, redirectTo }: SendInviteInput): Promise<InviteEmailResult> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { sent: false, skipped: true };
  }

  try {
    const admin = await createAdminClient();

    const { error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
    if (!error) return { sent: true };

    // Already-registered users can't be invited again — send them a magic link
    // to the same accept page instead.
    const alreadyExists = /already|registered|exist/i.test(error.message ?? "");
    if (!alreadyExists) return { sent: false, error: error.message };

    const { error: otpError } = await admin.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: redirectTo, shouldCreateUser: false },
    });
    if (otpError) return { sent: false, error: otpError.message };
    return { sent: true };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : "unknown error" };
  }
}

/** True when a service-role key is configured (live sending will be attempted). */
export function isEmailConfigured(): boolean {
  return !!process.env.SUPABASE_SERVICE_ROLE_KEY;
}
