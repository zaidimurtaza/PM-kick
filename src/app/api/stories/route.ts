import { getCurrentUser, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import {
  getStoriesByTenant, getUser, getEpicsByTenant, getCommentCount, createTask,
  getEpicsByProject, getProject, type StoryStatus,
} from "@/lib/store";
import { canAccess, PERMISSIONS } from "@/lib/rbac";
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

  if (!canAccess(user.role, "portfolio")) {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId");
  const status = searchParams.get("status") as StoryStatus | null;
  const page = parseInt(searchParams.get("page") || "1");
  const pageSize = parseInt(searchParams.get("pageSize") || "50");

  let allStories = await getStoriesByTenant(user.tenantId);
  if (projectId) {
    const epics = await getEpicsByProject(projectId);
    const epicIds = new Set(epics.map(e => e.id));
    allStories = allStories.filter(s => epicIds.has(s.epicId));
  }
  if (status) allStories = allStories.filter(s => s.status === status);

  const total = allStories.length;
  const start = (page - 1) * pageSize;
  const paged = allStories.slice(start, start + pageSize);

  const epics = await getEpicsByTenant(user.tenantId);
  const epicMap = new Map(epics.map(e => [e.id, e]));

  const rows = await Promise.all(paged.map(async s => {
    const owner = await getUser(s.ownerId);
    const epic = epicMap.get(s.epicId);
    return {
      ...s,
      ownerName: owner?.name || "Unassigned",
      ownerInitials: owner?.name.split(" ").map(n => n[0]).join("").slice(0, 2) || "?",
      epicTitle: epic?.title || "",
      projectId: epic?.projectId || "",
      commentCount: await getCommentCount(user.tenantId, "story", s.id),
    };
  }));

  return NextResponse.json({ rows, total, page, pageSize });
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

  if (!canAccess(user.role, "portfolio")) {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }
  const backlogPerm = PERMISSIONS.backlogEdit[user.role as keyof typeof PERMISSIONS.backlogEdit];
  if (backlogPerm !== "full") {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }

  const body = await request.json();
  if (!body.title?.trim() || !body.projectId) {
    return NextResponse.json({ error: "Title and projectId are required" }, { status: 400 });
  }

  const project = await getProject(body.projectId);
  if (!project || project.tenantId !== user.tenantId) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const epics = await getEpicsByProject(body.projectId);
  const epic = epics[0];
  if (!epic) {
    return NextResponse.json({ error: "No epic found for project" }, { status: 400 });
  }

  try {
    const story = await createTask(user.tenantId, {
      title: body.title.trim(),
      teamId: epic.teamId,
      epicId: epic.id,
      ownerId: body.ownerId || user.id,
      points: body.points ? Number(body.points) : undefined,
      priority: body.priority ? Number(body.priority) : undefined,
    });
    const owner = await getUser(story.ownerId);
    return NextResponse.json({ ...story, ownerName: owner?.name || "Unassigned" }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
  }
}
