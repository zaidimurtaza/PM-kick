import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/utils/supabase/server";
import {
  acceptInvitation, getInvitationByToken, getProfileByEmail,
  getUserOrganizations, updateProfileName,
} from "@/lib/db/org.db.service";
import { setActiveOrgId } from "@/lib/auth";

/**
 * Gets invitation details (public — the token is the only credential).
 *
 * The expiry check matters as much here as on POST: this response discloses the
 * invitee's email address and the organization's name, and without it an expired
 * or long-since-rotated token kept leaking both forever.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await getInvitationByToken(token);
  const expired = inv ? new Date(inv.expiresAt) < new Date() : false;
  if (!inv || inv.status !== "pending" || expired) {
    // Same 404 for missing, revoked, accepted and expired — never confirm that a
    // token exists but is stale.
    return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
  }

  // Whether the invited email can be claimed with a fresh password (i.e. there's
  // no existing, signed-in account behind it) — lets the UI show "set a password"
  // vs "sign in".
  const profile = await getProfileByEmail(inv.email);
  let claimable = true;
  if (profile) {
    const orgs = await getUserOrganizations(profile.id);
    if (orgs.length > 0) {
      claimable = false;
    } else {
      try {
        const admin = await createAdminClient();
        const { data } = await admin.auth.admin.getUserById(profile.id);
        // A user who has signed in before owns their password — don't let a
        // token-holder reset it. Only never-signed-in invitees are claimable.
        if (data.user?.last_sign_in_at) claimable = false;
      } catch { /* if we can't tell, fall back to the membership gate on POST */ }
    }
  }

  return NextResponse.json({
    email: inv.email,
    organizationName: inv.organizationName,
    expiresAt: inv.expiresAt,
    claimable,
  });
}

/**
 * Accepts an invitation. Two paths:
 *  - Signed in as the invited email -> apply membership, done.
 *  - Not signed in -> the invitee sets a password here (the token, delivered to
 *    their inbox, is the proof of ownership); we set it via the admin API on
 *    their never-signed-in account (or create the account), apply membership,
 *    and the client then signs in. No magic link required.
 */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  const inv = await getInvitationByToken(token);
  const expired = inv ? new Date(inv.expiresAt) < new Date() : false;
  if (!inv || inv.status !== "pending" || expired) {
    return NextResponse.json({ error: "This invitation is no longer valid." }, { status: 404 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  // ---- Path A: already signed in -------------------------------------------
  if (user?.email) {
    if (user.email.toLowerCase() !== inv.email.toLowerCase()) {
      return NextResponse.json(
        { error: `You're signed in as ${user.email}, but this invite is for ${inv.email}. Sign out and try again.`, mismatch: true },
        { status: 409 },
      );
    }
    try {
      await acceptInvitation(token, user.id, user.email);
      await setActiveOrgId(inv.organizationId);
      return NextResponse.json({ ok: true, next: "/dashboard" });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
    }
  }

  // ---- Path B: not signed in — claim with a new password -------------------
  const body = await request.json().catch(() => ({} as Record<string, unknown>));
  const password = typeof body.password === "string" ? body.password : "";
  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  if (password.length < 8) {
    return NextResponse.json({ error: "Choose a password of at least 8 characters." }, { status: 400 });
  }

  const admin = await createAdminClient();
  const existing = await getProfileByEmail(inv.email);
  let userId: string;

  if (existing) {
    // Guard against hijacking a real, active account with a leaked/guessed token.
    const orgs = await getUserOrganizations(existing.id);
    const { data: got } = await admin.auth.admin.getUserById(existing.id);
    if (orgs.length > 0 || got.user?.last_sign_in_at) {
      return NextResponse.json(
        { error: "This email already has an account. Please sign in to accept.", needsSignIn: true },
        { status: 409 },
      );
    }
    const { error } = await admin.auth.admin.updateUserById(existing.id, {
      password, email_confirm: true, user_metadata: fullName ? { full_name: fullName } : undefined,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    userId = existing.id;
  } else {
    // No account yet (e.g. the invite email was never delivered) — create one.
    const { data, error } = await admin.auth.admin.createUser({
      email: inv.email, password, email_confirm: true,
      user_metadata: fullName ? { full_name: fullName } : undefined,
    });
    if (error || !data.user) return NextResponse.json({ error: error?.message ?? "Could not create account" }, { status: 400 });
    userId = data.user.id;
  }

  if (fullName) {
    try { await updateProfileName(userId, fullName); } catch { /* profile trigger may lag; non-fatal */ }
  }

  try {
    await acceptInvitation(token, userId, inv.email);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to accept" }, { status: 400 });
  }

  // The client now signs in with the password it just set; on that session the
  // user's sole membership (this org) becomes active automatically.
  return NextResponse.json({ ok: true, claimed: true, email: inv.email });
}
