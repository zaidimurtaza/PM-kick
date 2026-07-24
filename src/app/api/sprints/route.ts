import { getCurrentUser, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import { getSprints } from "@/lib/store";
import { canAccess } from "@/lib/rbac";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  let user;
  try {
    user = await getCurrentUser();
  } catch (e) {
    if (e instanceof NeedsOnboardingError) {
      return NextResponse.json({ needsOnboarding: true }, { status: 403 });
    }
    return unauthorizedResponse();
  }

  if (!canAccess(user.role, "sprintBoard")) {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const team = searchParams.get("team") || undefined;

  let allSprints = await getSprints(user.tenantId);
  if (team) allSprints = allSprints.filter(s => s.team === team);

  return NextResponse.json({ sprints: allSprints });
}
