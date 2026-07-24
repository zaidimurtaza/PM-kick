import { getCurrentUser, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import { getSprint, getSprintItems, getStory, getUser, getIssues } from "@/lib/store";
import { canAccess } from "@/lib/rbac";
import { NextResponse } from "next/server";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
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

  const { id } = await params;
  const sprint = await getSprint(id);
  if (!sprint || sprint.tenantId !== user.tenantId) {
    return NextResponse.json({ error: "Sprint not found" }, { status: 404 });
  }

  const items = await getSprintItems(id);
  const tenantIssues = await getIssues(user.tenantId);

  const enrichedItems = (await Promise.all(items.map(async item => {
    const story = await getStory(item.storyId);
    if (!story) return null;
    const owner = await getUser(story.ownerId);
    const hasBlocker = tenantIssues.some(
      i => i.linkedStoryId === story.id && i.status === "open" && i.type === "blocker",
    );
    return {
      id: item.id,
      sprintId: item.sprintId,
      storyId: story.id,
      status: item.status,
      title: story.title,
      points: story.points,
      ownerId: story.ownerId,
      ownerName: owner?.name || "Unassigned",
      ownerInitials: owner?.name.split(" ").map(n => n[0]).join("").slice(0, 2) || "?",
      externalTicketId: story.externalTicketId,
      hasBlocker,
      isOwn: story.ownerId === user.id,
    };
  }))).filter(Boolean);

  return NextResponse.json({ sprint, items: enrichedItems });
}
