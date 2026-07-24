import { getCurrentUser, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import { getIssue, getComments, getUser, updateIssue, type IssueStatus, type IssueSeverity } from "@/lib/store";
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

  const reporter = await getUser(issue.reporterId);
  const owner = await getUser(issue.ownerId);
  const rawComments = await getComments(user.tenantId, "issue", id);
  const comments = await Promise.all(rawComments.map(async c => {
    const author = await getUser(c.authorId);
    return {
      ...c,
      authorName: author?.name || "Unknown",
      authorInitials: author?.name.split(" ").map(n => n[0]).join("").slice(0, 2) || "?",
    };
  }));

  return NextResponse.json({
    ...issue,
    reporterName: reporter?.name || "Unknown",
    ownerName: owner?.name || "Unassigned",
    ownerId: issue.ownerId,
    comments,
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
  const issue = await getIssue(id);
  if (!issue || issue.tenantId !== user.tenantId) {
    return NextResponse.json({ error: "Issue not found" }, { status: 404 });
  }
  if (!canAccess(user.role, "issues")) {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }
  if (user.role === "viewer") {
    return NextResponse.json({ error: "Viewer cannot edit issues" }, { status: 403 });
  }

  const body = await request.json();
  const patch: Partial<{ status: IssueStatus; severity: IssueSeverity; ownerId: string }> = {};
  if (body.status) patch.status = body.status as IssueStatus;
  if (body.severity) patch.severity = body.severity as IssueSeverity;
  if (body.ownerId) patch.ownerId = body.ownerId;

  let updated;
  try {
    updated = await updateIssue(id, user.tenantId, patch);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Invalid update" }, { status: 400 });
  }
  const owner = updated?.ownerId ? await getUser(updated.ownerId) : null;
  return NextResponse.json({
    ...updated,
    ownerName: owner?.name || "Unassigned",
  });
}
