import { NextResponse } from "next/server";
import { getCurrentUser, forbiddenResponse, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import { isOrgAdmin } from "@/lib/rbac";
import { createInvitation, listInvitations } from "@/lib/db/org.db.service";
import { sendInviteEmail } from "@/lib/email/email.service";
import { rateLimit, toErrorResponse } from "@/lib/api";

/**
 * Lists or creates org invitations.
 */
export async function GET() {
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
  const rows = await listInvitations(user.tenantId);
  return NextResponse.json({ invitations: rows });
}

/**
 * Invites user to organization with optional team roles.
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

  // Each accepted invitation sends mail through a third-party provider; cap how
  // fast one admin can drive that (and how fast an address can be spammed).
  try {
    rateLimit(`invitations:create:${user.id}`, 10, 60_000);
  } catch (e) {
    return toErrorResponse(e);
  }

  const body = await request.json();
  if (!body.email?.trim()) {
    return NextResponse.json({ error: "Email is required" }, { status: 400 });
  }

  let invitation;
  try {
    invitation = await createInvitation({
      organizationId: user.tenantId,
      email: body.email.trim(),
      orgRole: body.orgRole === "org_admin" ? "org_admin" : "member",
      teamRoles: Array.isArray(body.teamRoles) ? body.teamRoles : [],
      invitedBy: user.id,
    });
  } catch {
    return NextResponse.json({ error: "Invalid invitation payload" }, { status: 400 });
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const acceptPath = `/invite/${invitation.token}`;
  const inviteUrl = `${baseUrl}${acceptPath}`;
  // Supabase verifies the emailed link, then redirects here; /auth/callback
  // establishes the session and forwards to the accept page.
  const redirectTo = `${baseUrl}/auth/callback?next=${encodeURIComponent(acceptPath)}`;

  // Best-effort email — a failure here must not fail the invitation, which is
  // already persisted and usable via the copyable link.
  const emailResult = await sendInviteEmail({ email: invitation.email, redirectTo });

  return NextResponse.json({
    invitation: {
      id: invitation.id,
      email: invitation.email,
      inviteUrl,
      emailSent: emailResult.sent,
      emailSkipped: emailResult.skipped ?? false,
    },
  }, { status: 201 });
}
