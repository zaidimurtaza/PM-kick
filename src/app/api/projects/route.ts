import { getCurrentUser, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import {
  getAllProjects, getUser, getEpicsByProject, createProject, getTeams, getProjectTeamMeta,
  type ProjectStatus,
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
  const status = searchParams.get("status") as ProjectStatus | null;
  const ownerId = searchParams.get("ownerId");
  const teamId = searchParams.get("teamId");
  const page = parseInt(searchParams.get("page") || "1");
  const pageSize = parseInt(searchParams.get("pageSize") || "25");
  const sort = searchParams.get("sort") || "name";

  let projects = await getAllProjects(user.tenantId);
  if (status) projects = projects.filter(p => p.status === status);
  if (ownerId) projects = projects.filter(p => p.ownerId === ownerId);
  if (teamId) projects = projects.filter(p => p.teamId === teamId);

  const ownerNames = new Map<string, string>();
  await Promise.all(projects.map(async p => {
    if (!ownerNames.has(p.ownerId)) {
      ownerNames.set(p.ownerId, (await getUser(p.ownerId))?.name || "");
    }
  }));

  projects.sort((a, b) => {
    switch (sort) {
      case "name": return a.name.localeCompare(b.name);
      // Null targets sort last (ISO dates compare lexically; "9999" > any real date).
      case "targetDate": return (a.targetDate ?? "9999").localeCompare(b.targetDate ?? "9999");
      case "status": return a.status.localeCompare(b.status);
      case "owner": return (ownerNames.get(a.ownerId) || "").localeCompare(ownerNames.get(b.ownerId) || "");
      default: return a.name.localeCompare(b.name);
    }
  });

  const total = projects.length;
  const start = (page - 1) * pageSize;
  const hideBudget = user.role === "viewer";
  const rows = await Promise.all(projects.slice(start, start + pageSize).map(async p => {
    const owner = await getUser(p.ownerId);
    const epics = await getEpicsByProject(p.id);
    const meta = await getProjectTeamMeta(p);
    const { budgetTotal, budgetSpent, ...rest } = p;
    return {
      ...rest,
      ...(hideBudget ? {} : { budgetTotal, budgetSpent }),
      ownerName: owner?.name || "Unassigned",
      epicCount: epics.length,
      ...meta,
    };
  }));

  const teams = (await getTeams(user.tenantId)).map(t => ({ id: t.id, name: t.name, slug: t.slug }));

  return NextResponse.json({ rows, total, page, pageSize, teams });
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

  const body = await request.json().catch(() => ({}));
  if (body.view === "timeline") {
    const projects = await Promise.all((await getAllProjects(user.tenantId)).map(async p => {
      const owner = await getUser(p.ownerId);
      return {
        id: p.id,
        name: p.name,
        status: p.status,
        healthColor: p.healthColor,
        ownerName: owner?.name || "Unassigned",
        startDate: p.startDate,
        targetDate: p.targetDate,
        dependencies: p.dependencies,
      };
    }));
    return NextResponse.json({ projects });
  }

  if (body.name) {
    if (!PERMISSIONS.projectsEdit[user.role as keyof typeof PERMISSIONS.projectsEdit]) {
      return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
    }
    if (!body.teamId) {
      return NextResponse.json({ error: "Team is required" }, { status: 400 });
    }
    try {
      const project = await createProject(user.tenantId, {
        name: String(body.name).trim(),
        ownerId: body.ownerId || user.id,
        teamId: String(body.teamId),
        targetDate: body.targetDate,
        description: typeof body.description === "string" ? body.description : "",
        budgetTotal: body.budgetTotal != null ? Number(body.budgetTotal) : 0,
      });
      const owner = await getUser(project.ownerId);
      const meta = await getProjectTeamMeta(project);
      return NextResponse.json({
        ...project,
        ownerName: owner?.name || "Unassigned",
        epicCount: 1,
        ...meta,
      }, { status: 201 });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Invalid team" }, { status: 400 });
    }
  }

  return NextResponse.json({ error: "Invalid request" }, { status: 400 });
}
