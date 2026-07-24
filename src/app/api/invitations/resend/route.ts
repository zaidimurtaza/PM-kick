import { NextResponse } from "next/server";
import { getCurrentUser, forbiddenResponse, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import { isOrgAdmin } from "@/lib/rbac";
import { listInvitations } from "@/lib/db/org.db.service";
import { sendInviteEmail } from "@/lib/email/email.service";
import { rateLimit, toErrorResponse } from "@/lib/api";

/**
 * Re-sends the invitation email for a pending invite in the caller's org.
 */
export async function POST(request: Request) {
  let user;
  try {
    user = await getCurrentUser();
  } catch (e) {
    if (e instanceof NeedsOnboardingError) {
      return NextResponse.json({ needsOnboarding: true }, { status: 403 });
    }
    return unauthorizedResponse();
  }
  if (!isOrgAdmin(user.orgRole)) return forbiddenResponse();

  // Unbounded, this is a free mail cannon aimed at any invited address.
  try {
    rateLimit(`invitations:resend:${user.id}`, 5, 60_000);
  } catch (e) {
    return toErrorResponse(e);
  }

  const body = await request.json().catch(() => ({}));
  if (!body.id) return NextResponse.json({ error: "Invitation id required" }, { status: 400 });

  // Scope the lookup to the caller's org — never trust the id alone.
  const invitations = await listInvitations(user.tenantId);
  const invite = invitations.find(i => i.id === body.id && i.status === "pending");
  if (!invite) return NextResponse.json({ error: "Pending invitation not found" }, { status: 404 });

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const acceptPath = `/invite/${invite.token}`;
  const redirectTo = `${baseUrl}/auth/callback?next=${encodeURIComponent(acceptPath)}`;

  const result = await sendInviteEmail({ email: invite.email, redirectTo });

  if (result.skipped) {
    return NextResponse.json({ error: "Email is not configured on the server" }, { status: 400 });
  }
  if (!result.sent) {
    return NextResponse.json({ error: result.error ?? "Failed to send email" }, { status: 502 });
  }
  return NextResponse.json({ ok: true, emailSent: true });
}
