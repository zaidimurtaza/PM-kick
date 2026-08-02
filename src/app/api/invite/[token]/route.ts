import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { acceptInvitation, getInvitationByToken } from "@/lib/db/org.db.service";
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

  return NextResponse.json({
    email: inv.email,
    organizationName: inv.organizationName,
    expiresAt: inv.expiresAt,
  });
}

/**
 * Accepts an invitation. Requires an active session for the invited email —
 * the invitee always signs in first (using "Forgot password" to set one if
 * they never had one; the invite's auth.users row is created passwordless).
 * Never issues or resets a password itself, so there's no token-based
 * password-claim path to go stale or get hijacked.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  const inv = await getInvitationByToken(token);
  const expired = inv ? new Date(inv.expiresAt) < new Date() : false;
  if (!inv || inv.status !== "pending" || expired) {
    return NextResponse.json({ error: "This invitation is no longer valid." }, { status: 404 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user?.email) {
    return NextResponse.json({ error: "Sign in to accept this invitation.", needsSignIn: true }, { status: 401 });
  }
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
