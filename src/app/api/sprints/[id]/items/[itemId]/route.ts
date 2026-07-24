import { getCurrentUser, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import { updateSprintItem, getSprint, type StoryStatus } from "@/lib/store";
import { canAccess } from "@/lib/rbac";
import { NextResponse } from "next/server";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; itemId: string }> }) {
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

  const { id, itemId } = await params;
  const sprint = await getSprint(id);
  if (!sprint || sprint.tenantId !== user.tenantId) {
    return NextResponse.json({ error: "Sprint not found" }, { status: 404 });
  }

  const body = await request.json();
  if (!body.status) {
    return NextResponse.json({ error: "Status is required" }, { status: 400 });
  }

  const updated = await updateSprintItem(itemId, sprint.id, { status: body.status as StoryStatus });
  if (!updated) {
    return NextResponse.json({ error: "Sprint item not found" }, { status: 404 });
  }

  return NextResponse.json(updated);
}
