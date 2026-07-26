import { NextResponse } from "next/server";
import { getCurrentUser, forbiddenResponse, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import {
  getTeams, getEpicActualSpend, getEpicsByTeam, getTasksByTeam,
  getPortfolioHealthSummary, getAllProjects,
} from "@/lib/store";
import { getUpcomingForUser } from "@/lib/db/calendar.db.service";
import { canAccess } from "@/lib/rbac";

/**
 * Dashboard overview — cross-team snapshot.
 */
export async function GET() {
  let user;
  try {
    user = await getCurrentUser();
  } catch (e) {
    if (e instanceof NeedsOnboardingError) {
      return NextResponse.json({ needsOnboarding: true }, { status: 403 });
    }
    return unauthorizedResponse();
  }

  if (!canAccess(user.role, "dashboard")) return forbiddenResponse();

  const teamList = await getTeams(user.tenantId);
  const teams = await Promise.all(teamList.map(async t => {
    const epics = await getEpicsByTeam(t.id);
    const tasks = await getTasksByTeam(t.id);
    const inProgress = tasks.filter(tk => tk.status === "in_progress").length;
    const budgetAllocated = epics.reduce((s, e) => s + (e.budgetAllocated ?? 0), 0);
    const budgetActual = (await Promise.all(epics.map(e => getEpicActualSpend(e.id))))
      .reduce((s, v) => s + v, 0);
    return {
      ...t,
      epicCount: epics.length,
      taskCount: tasks.length,
      inProgress,
      // Budget figures are hidden from viewers everywhere in the app.
      ...(user.role === "viewer" ? {} : { budgetAllocated, budgetActual }),
    };
  }));

  const health = await getPortfolioHealthSummary(user.tenantId);
  const projects = (await getAllProjects(user.tenantId)).length;
  const upcomingEvents = await getUpcomingForUser(user.tenantId, user.id);

  return NextResponse.json({ teams, health, projectCount: projects, upcomingEvents });
}
