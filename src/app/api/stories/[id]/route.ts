import { getCurrentUser, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import { getStory, updateStory, getUser, getEpicsByTenant, getProject, getComments } from "@/lib/store";
import { getOrgMemberRole } from "@/lib/db/org.db.service";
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

  const { id } = await params;
  const story = await getStory(id);
  if (!story || story.tenantId !== user.tenantId) {
    return NextResponse.json({ error: "Story not found" }, { status: 404 });
  }

  const owner = await getUser(story.ownerId);
  const epics = await getEpicsByTenant(user.tenantId);
  const epic = epics.find(e => e.id === story.epicId);
  const project = epic?.projectId ? await getProject(epic.projectId) : null;
  const rawComments = await getComments(user.tenantId, "story", id);
  const storyComments = await Promise.all(rawComments.map(async c => {
    const author = await getUser(c.authorId);
    return {
      ...c,
      authorName: author?.name || "Unknown",
      authorInitials: author?.name.split(" ").map(n => n[0]).join("").slice(0, 2) || "?",
    };
  }));

  return NextResponse.json({
    ...story,
    ownerName: owner?.name || "Unassigned",
    epicTitle: epic?.title || "Unknown epic",
    projectId: project?.id || "",
    projectName: project?.name || "Unknown project",
    comments: storyComments,
  });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  let user;
  try {
    user = await getCurrentUser();
  } catch (e) {
    if (e instanceof NeedsOnboardingError) {
      return NextResponse.json({ needsOnboarding: true }, { status: 403 });
    }
    return unauthorizedResponse();
  }

  const { id } = await params;
  const story = await getStory(id);
  if (!story || story.tenantId !== user.tenantId) {
    return NextResponse.json({ error: "Story not found" }, { status: 404 });
  }

  const canEdit = user.role === "pm" || user.role === "admin";
  if (!canEdit) {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }

  const body = await request.json();
  const patch: Partial<typeof story> = {};
  if (body.ownerId !== undefined) {
    const memberRole = await getOrgMemberRole(user.tenantId, String(body.ownerId));
    if (!memberRole) {
      return NextResponse.json({ error: "Owner is not a member of this organization" }, { status: 400 });
    }
    patch.ownerId = body.ownerId;
  }
  if (body.status !== undefined) patch.status = body.status;
  if (body.priority !== undefined) patch.priority = body.priority;
  if (body.points !== undefined) patch.points = body.points;

  const updated = await updateStory(id, user.tenantId, patch);
  const owner = updated?.ownerId ? await getUser(updated.ownerId) : null;
  return NextResponse.json({ ...updated, ownerName: owner?.name || "Unassigned" });
}
