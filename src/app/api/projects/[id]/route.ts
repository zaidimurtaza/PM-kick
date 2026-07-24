import { getCurrentUser, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import {
  getProject, getUser, getEpicsByProject, getStoriesByEpic, getTeam, getProjectTeamMeta, updateProject,
} from "@/lib/store";
import { canAccess, PERMISSIONS } from "@/lib/rbac";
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
  const project = await getProject(id);
  if (!project || project.tenantId !== user.tenantId) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }
  if (!canAccess(user.role, "portfolio")) {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }

  // Independent reads run concurrently instead of one-after-another.
  const [owner, epics, meta, dependencyNames] = await Promise.all([
    getUser(project.ownerId),
    getEpicsByProject(id),
    getProjectTeamMeta(project),
    Promise.all(project.dependencies.map(async depId => (await getProject(depId))?.name || depId)),
  ]);

  const epicDetails = await Promise.all(epics.map(async e => {
    const [sts, epicTeam] = await Promise.all([getStoriesByEpic(e.id), getTeam(e.teamId)]);
    return {
      ...e,
      storyCount: sts.length,
      doneCount: sts.filter(s => s.status === "done").length,
      teamName: epicTeam?.name ?? "Unknown",
      teamSlug: epicTeam?.slug ?? "",
    };
  }));
  const totalStories = epicDetails.reduce((acc, e) => acc + e.storyCount, 0);
  const doneStories = epicDetails.reduce((acc, e) => acc + e.doneCount, 0);
  const progress = totalStories > 0 ? Math.round((doneStories / totalStories) * 100) : 0;
  const hideBudget = user.role === "viewer";

  return NextResponse.json({
    id: project.id,
    name: project.name,
    status: project.status,
    healthColor: project.healthColor,
    ownerName: owner?.name || "Unassigned",
    startDate: project.startDate,
    targetDate: project.targetDate,
    description: project.description,
    epics: epicDetails,
    progress,
    ...meta,
    dependencyNames,
    ...(hideBudget ? {} : { budgetTotal: project.budgetTotal, budgetSpent: project.budgetSpent }),
  });
}

/**
 * Updates project fields (name, status, health, dates, description, budget).
 */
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

  if (!canAccess(user.role, "portfolio")) {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }
  if (!PERMISSIONS.projectsEdit[user.role as keyof typeof PERMISSIONS.projectsEdit]) {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }

  const { id } = await params;
  const body = await request.json();
  const updates: Parameters<typeof updateProject>[2] = {};
  if (body.name !== undefined) updates.name = String(body.name).trim();
  if (body.status !== undefined) updates.status = body.status;
  if (body.healthColor !== undefined) updates.healthColor = body.healthColor;
  // Empty string / null clears the target date; a value sets it.
  if (body.targetDate !== undefined) updates.targetDate = body.targetDate ? String(body.targetDate) : null;
  if (body.description !== undefined) updates.description = body.description;
  if (body.budgetTotal !== undefined) updates.budgetTotal = Number(body.budgetTotal);

  // updateProject is org-scoped and returns null when the project isn't in this
  // tenant — that's our 404, so no separate pre-fetch is needed.
  const updated = await updateProject(id, user.tenantId, updates);
  if (!updated) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const [owner, meta] = await Promise.all([getUser(updated.ownerId), getProjectTeamMeta(updated)]);
  const hideBudget = user.role === "viewer";

  return NextResponse.json({
    ...updated,
    ownerName: owner?.name || "Unassigned",
    ...meta,
    ...(hideBudget ? {} : { budgetTotal: updated.budgetTotal, budgetSpent: updated.budgetSpent }),
  });
}
