import { getCurrentUser, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import { getStory, createComment, getComments, getUser } from "@/lib/store";
import { PERMISSIONS } from "@/lib/rbac";
import { NextResponse } from "next/server";

/**
 * Check if role can comment on backlog/story records.
 * @param {string} role - User role
 * @returns {boolean} Whether commenting is allowed
 */
function canCommentOnStory(role: string) {
  const perm = PERMISSIONS.backlogEdit[role as keyof typeof PERMISSIONS.backlogEdit];
  return perm === "full" || perm === "comment_only";
}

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

  const rawComments = await getComments(user.tenantId, "story", id);
  const comments = await Promise.all(rawComments.map(async c => {
    const author = await getUser(c.authorId);
    return {
      ...c,
      authorName: author?.name || "Unknown",
      authorInitials: author?.name.split(" ").map(n => n[0]).join("").slice(0, 2) || "?",
    };
  }));

  return NextResponse.json({ comments });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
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

  if (!canCommentOnStory(user.role)) {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }

  const body = await request.json();
  if (!body.body?.trim()) {
    return NextResponse.json({ error: "Comment body is required" }, { status: 400 });
  }

  const comment = await createComment(user.tenantId, {
    objectType: "story",
    objectId: id,
    authorId: user.id,
    body: body.body,
  });

  return NextResponse.json({
    ...comment,
    authorName: user.name,
    authorInitials: user.name.split(" ").map(n => n[0]).join("").slice(0, 2),
  }, { status: 201 });
}
