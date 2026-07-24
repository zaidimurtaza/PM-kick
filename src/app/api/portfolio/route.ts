import { getCurrentUser, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import {
  getAllProjects, getUser, getEpicsByProject, getStoriesByEpic,
  getPortfolioHealthSummary, getProjectTeamMeta, type HealthColor,
} from "@/lib/store";
import { canAccess } from "@/lib/rbac";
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
  const health = searchParams.get("health") as HealthColor | null;
  const ownerId = searchParams.get("ownerId");
  const page = parseInt(searchParams.get("page") || "1");
  const pageSize = parseInt(searchParams.get("pageSize") || "12");

  let projects = await getAllProjects(user.tenantId);
  if (health) projects = projects.filter(p => p.healthColor === health);
  if (ownerId) projects = projects.filter(p => p.ownerId === ownerId);

  const total = projects.length;
  const start = (page - 1) * pageSize;
  const allProjects = projects;
  const rows = await Promise.all(projects.slice(start, start + pageSize).map(async p => {
    const owner = await getUser(p.ownerId);
    const epics = await getEpicsByProject(p.id);
    const storyCounts = await Promise.all(epics.map(async e => {
      const stories = await getStoriesByEpic(e.id);
      return { total: stories.length, done: stories.filter(s => s.status === "done").length };
    }));
    const totalStories = storyCounts.reduce((acc, s) => acc + s.total, 0);
    const doneStories = storyCounts.reduce((acc, s) => acc + s.done, 0);
    const progress = totalStories > 0 ? Math.round((doneStories / totalStories) * 100) : 0;
    const hideBudget = user.role === "viewer";
    const meta = await getProjectTeamMeta(p);
    return {
      id: p.id,
      name: p.name,
      status: p.status,
      healthColor: p.healthColor,
      ownerId: p.ownerId,
      ownerName: owner?.name || "Unassigned",
      ownerInitials: owner?.name.split(" ").map(n => n[0]).join("").slice(0, 2) || "?",
      targetDate: p.targetDate,
      startDate: p.startDate,
      description: p.description,
      epicCount: epics.length,
      progress,
      dependencyNames: p.dependencies.map(depId => {
        const dep = allProjects.find(x => x.id === depId);
        return dep?.name || depId;
      }),
      ...meta,
      ...(hideBudget ? {} : { budgetTotal: p.budgetTotal, budgetSpent: p.budgetSpent }),
    };
  }));

  const healthSummary = await getPortfolioHealthSummary(user.tenantId);
  return NextResponse.json({ rows, total, page, pageSize, healthSummary });
}
