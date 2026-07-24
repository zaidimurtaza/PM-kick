import { getCurrentUser, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import { getUsers } from "@/lib/store";
import { NextResponse } from "next/server";

/**
 * Lists members of the caller's active organization.
 */
export async function GET() {
  let currentUser;
  try {
    currentUser = await getCurrentUser();
  } catch (e) {
    if (e instanceof NeedsOnboardingError) {
      return NextResponse.json({ needsOnboarding: true }, { status: 403 });
    }
    return unauthorizedResponse();
  }

  const users = await getUsers(currentUser.tenantId);
  const allUsers = users.map(u => ({ ...u, tenantName: currentUser.tenantName }));

  return NextResponse.json({ users: allUsers, currentUserId: currentUser.id });
}
