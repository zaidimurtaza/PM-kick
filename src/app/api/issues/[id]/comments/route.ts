import { getCurrentUser, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import { getIssue, createComment, getComments, getUser } from "@/lib/store";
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

  const { id } = await params;
  const issue = await getIssue(id);
  if (!issue || issue.tenantId !== user.tenantId) {
    return NextResponse.json({ error: "Issue not found" }, { status: 404 });
  }

  if (user.role === "viewer" && issue.type !== "complaint" && issue.type !== "request") {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }

  const rawComments = await getComments(user.tenantId, "issue", id);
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
  const issue = await getIssue(id);
  if (!issue || issue.tenantId !== user.tenantId) {
    return NextResponse.json({ error: "Issue not found" }, { status: 404 });
  }

  if (!canAccess(user.role, "issues")) {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }

  const body = await request.json();
  if (!body.body?.trim()) {
    return NextResponse.json({ error: "Comment body is required" }, { status: 400 });
  }

  const comment = await createComment(user.tenantId, {
    objectType: "issue",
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
