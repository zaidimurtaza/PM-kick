import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { getCurrentUser, unauthorizedResponse } from "@/lib/auth";
import { isPlatformAdmin } from "@/lib/platform-admin";

/**
 * Returns authenticated user with org context.
 */
export async function GET() {
  try {
    // getCurrentUser now returns the full team list (id/name/slug/role), so no
    // extra query is needed here.
    const user = await getCurrentUser();
    return NextResponse.json({
      ...user,
      tenantName: user.tenantName ?? "",
      isPlatformAdmin: isPlatformAdmin(user),
    });
  } catch (e) {
    if (e instanceof Error && e.name === "NeedsOnboardingError") {
      return NextResponse.json({ needsOnboarding: true }, { status: 200 });
    }
    return unauthorizedResponse();
  }
}

/**
 * Signs out current user.
 */
export async function DELETE() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  return NextResponse.json({ ok: true });
}
