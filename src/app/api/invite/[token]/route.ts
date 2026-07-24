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
 * Accepts invitation for logged-in user.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) {
    return NextResponse.json({ error: "Sign in to accept invitation" }, { status: 401 });
  }

  try {
    await acceptInvitation(token, user.id, user.email);
    const inv = await getInvitationByToken(token);
    if (inv) await setActiveOrgId(inv.organizationId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
  }
}
