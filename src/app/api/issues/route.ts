import { getCurrentUser, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import {
  getIssues, getUser, getProject, getStory, createIssue,
  type IssueType, type IssueSeverity, type IssueStatus, type Issue,
} from "@/lib/store";
import { canAccess } from "@/lib/rbac";
import { NextResponse } from "next/server";

// Linked project/task ids are validated as in-org when the issue is written
// (assertIssueRefsInOrg), so resolving them by id here cannot cross tenants.
async function enrichIssues(rows: Issue[]) {
  return Promise.all(rows.map(async i => {
    const reporter = await getUser(i.reporterId);
    const owner = await getUser(i.ownerId);
    const project = i.linkedProjectId ? await getProject(i.linkedProjectId) : null;
    const story = i.linkedStoryId ? await getStory(i.linkedStoryId) : null;
    return {
      ...i,
      reporterName: reporter?.name || "Unknown",
      ownerName: owner?.name || "Unassigned",
      ownerInitials: owner?.name.split(" ").map(n => n[0]).join("").slice(0, 2) || "?",
      linkedProjectName: project?.name || null,
      linkedStoryTitle: story?.title || null,
    };
  }));
}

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

  if (!canAccess(user.role, "issues")) {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type") as IssueType | null;
  const severity = searchParams.get("severity") as IssueSeverity | null;
  const status = searchParams.get("status") as IssueStatus | null;
  const ownerId = searchParams.get("ownerId") || undefined;
  const linkedStoryId = searchParams.get("linkedStoryId") || undefined;
  const page = parseInt(searchParams.get("page") || "1");
  const pageSize = parseInt(searchParams.get("pageSize") || "50");

  let rows = await getIssues(user.tenantId, {
    type: type || undefined,
    severity: severity || undefined,
    status: status || undefined,
    ownerId,
  });
  if (linkedStoryId) rows = rows.filter(i => i.linkedStoryId === linkedStoryId);

  if (user.role === "viewer") {
    rows = rows.filter(i => i.type === "complaint" || i.type === "request");
  }

  const total = rows.length;
  const start = (page - 1) * pageSize;
  const paged = rows.slice(start, start + pageSize);
  const enriched = await enrichIssues(paged);

  return NextResponse.json({ rows: enriched, total, page, pageSize });
}

export async function POST(request: Request) {
  let user;
  try {
    user = await getCurrentUser();
  } catch (e) {
    if (e instanceof NeedsOnboardingError) {
      return NextResponse.json({ needsOnboarding: true }, { status: 403 });
    }
    return unauthorizedResponse();
  }

  if (!canAccess(user.role, "issues")) {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }

  const body = await request.json();

  if (user.role === "viewer" && body.type !== "complaint" && body.type !== "request") {
    return NextResponse.json({ error: "Viewer role can only file complaint or request issues" }, { status: 403 });
  }

  try {
    const issue = await createIssue(user.tenantId, {
      type: body.type,
      title: body.title,
      severity: body.severity || "medium",
      reporterId: user.id,
      ownerId: body.ownerId || user.id,
      linkedProjectId: body.linkedProjectId || null,
      linkedStoryId: body.linkedStoryId || null,
      stepsToReproduce: body.stepsToReproduce,
      customerName: body.customerName,
      category: body.category,
    });
    return NextResponse.json(issue, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
  }
}
