import { createAdminClient } from "@/utils/supabase/server";
import { isEmailConfigured as isRelayConfigured, sendEmail } from "./transport";
import { shell, paragraph, button, gap, esc, toPlainText } from "./layout";

/**
 * Invitation email.
 *
 * The link is minted by Supabase Auth's admin `generateLink`, which creates the
 * invited account (or, for an existing one, a magic link) WITHOUT sending mail.
 * We then deliver it through the app's own email relay (transport.ts), the
 * same path every notification uses. Supabase's built-in mailer is only used
 * when the relay is not configured (e.g. a bare local setup).
 *
 * The button points at our /auth/callback with `token_hash` + `type`; the
 * browser client verifies it there, signs the invitee in, and forwards to the
 * /invite/[token] accept page where org + team roles are applied.
 *
 * Sending is BEST-EFFORT and never throws — callers fall back to the copyable
 * invite link.
 */

export interface SendInviteInput {
  /** Invitee email. */
  email: string;
  /** Absolute app origin, e.g. https://pm-kick.vercel.app */
  baseUrl: string;
  /** App path of the accept page, e.g. /invite/abc123 */
  acceptPath: string;
  orgName?: string;
  inviterName?: string;
}

export interface InviteEmailResult {
  sent: boolean;
  /** True when no service-role key is configured (dev / not set up). */
  skipped?: boolean;
  /** Present when the send failed. */
  error?: string;
}

type LinkType = "invite" | "magiclink";

/** Mints a verification link for the invitee without sending any email. */
async function mintLink(email: string, redirectTo: string): Promise<{ tokenHash: string; type: LinkType } | { error: string }> {
  const admin = await createAdminClient();
  for (const type of ["invite", "magiclink"] as const) {
    const { data, error } = await admin.auth.admin.generateLink({ type, email, options: { redirectTo } });
    if (!error && data.properties?.hashed_token) return { tokenHash: data.properties.hashed_token, type };
    // Already-registered users can't be invited again: give them a magic link.
    const alreadyExists = type === "invite" && /already|registered|exist/i.test(error?.message ?? "");
    if (!alreadyExists) return { error: error?.message ?? "Could not create the sign-in link" };
  }
  return { error: "Could not create the sign-in link" };
}

/** Renders the invitation message. Pure. */
function renderInvite(input: SendInviteInput, link: string) {
  const org = input.orgName?.trim() || "a workspace";
  const who = input.inviterName?.trim();
  const subject = who ? `${who} invited you to ${org} on Pulse` : `You're invited to ${org} on Pulse`;
  const html = shell({
    preheader: `Join ${org} on Pulse`,
    eyebrow: "Invitation",
    title: `Join ${org}`,
    subtitle: who ? `${who} invited you to collaborate on Pulse.` : "You've been invited to collaborate on Pulse.",
    blocks: [
      paragraph(`Click below to accept. You'll be signed in as <b>${esc(input.email)}</b> and added to <b>${esc(org)}</b>.`),
      button(link, "Accept invitation"),
      gap(12),
    ],
    footerNote: "If you weren't expecting this, you can ignore this email.",
  });
  return { subject, html, text: `${subject}\n\nAccept the invitation: ${link}\n\n${toPlainText(html)}` };
}

/**
 * Sends (or re-sends) an invitation email. Never throws.
 * @param {SendInviteInput} input - Invitee, app origin, accept path, display names
 * @returns {Promise<InviteEmailResult>} Outcome
 */
export async function sendInviteEmail(input: SendInviteInput): Promise<InviteEmailResult> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { sent: false, skipped: true };

  const { email, baseUrl, acceptPath } = input;
  const redirectTo = `${baseUrl}/auth/callback?next=${encodeURIComponent(acceptPath)}`;

  try {
    if (isRelayConfigured()) {
      const minted = await mintLink(email, redirectTo);
      if ("error" in minted) return { sent: false, error: minted.error };
      const link = `${baseUrl}/auth/callback?token_hash=${encodeURIComponent(minted.tokenHash)}`
        + `&type=${minted.type}&next=${encodeURIComponent(acceptPath)}`;
      const result = await sendEmail({ to: email, ...renderInvite(input, link) });
      return result.ok ? { sent: true } : { sent: false, error: result.error ?? "Email relay failed" };
    }

    // No relay: fall back to Supabase Auth's own mailer.
    const admin = await createAdminClient();
    const { error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
    if (!error) return { sent: true };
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
