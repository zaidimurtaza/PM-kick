import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { createOrganization, getProfile } from "@/lib/db/org.db.service";
import { createTeam } from "@/lib/db/work.db.service";
import { setActiveOrgId, getCurrentUser, unauthorizedResponse } from "@/lib/auth";

/**
 * Creates organization for authenticated user (onboarding step).
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return unauthorizedResponse();

  const body = await request.json().catch(() => ({}));
  if (!body.name?.trim()) {
    return NextResponse.json({ error: "Organization name is required" }, { status: 400 });
  }

  const org = await createOrganization(body.name.trim(), user.id);
  await setActiveOrgId(org.id);

  if (body.teamName?.trim()) {
    await createTeam(org.id, body.teamName.trim(), user.id);
  } else {
    await createTeam(org.id, "Engineering", user.id);
  }

  const profile = await getProfile(user.id);
  return NextResponse.json({ organization: org, profile }, { status: 201 });
}

/**
 * Returns onboarding status.
 */
export async function GET() {
  try {
    const user = await getCurrentUser();
    return NextResponse.json({ complete: true, organizationId: user.tenantId });
  } catch (e) {
    if (e instanceof Error && e.name === "NeedsOnboardingError") {
      return NextResponse.json({ complete: false });
    }
    return unauthorizedResponse();
  }
}
