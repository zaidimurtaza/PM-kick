import { NextResponse } from "next/server";
import { getCurrentUser, forbiddenResponse, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import {
  getTeams, createTeam, getTasksByTeam, getEpicsByTeam, getSprintsByTeam,
} from "@/lib/store";
import { getOrgLimitsAndUsage } from "@/lib/db/billing.db.service";
import { assertWithinLimit } from "@/lib/billing/limits.service";
import { canAccess } from "@/lib/rbac";

/**
 * Lists teams or creates a new team.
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

  if (!canAccess(user.role, "teams") && !canAccess(user.role, "portfolio")) return forbiddenResponse();

  const teamList = await getTeams(user.tenantId);
  const teams = await Promise.all(teamList.map(async t => {
    const [epics, tasks, sprints] = await Promise.all([
      getEpicsByTeam(t.id),
      getTasksByTeam(t.id),
      getSprintsByTeam(t.id),
    ]);
    return {
      ...t,
      epicCount: epics.length,
      taskCount: tasks.length,
      activeSprint: sprints.find(s => s.status === "active")?.name ?? null,
    };
  }));

  return NextResponse.json({ teams });
}

/**
 * Creates a team in the tenant workspace.
 */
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

  if (user.role !== "admin" && user.role !== "pm") return forbiddenResponse();
  const body = await request.json();
  if (!body.name?.trim()) return NextResponse.json({ error: "Name required" }, { status: 400 });

  const { limits, usage } = await getOrgLimitsAndUsage(user.tenantId);
  try {
    assertWithinLimit(limits, usage, "teams");
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Team limit reached";
    return NextResponse.json({ error: msg }, { status: 403 });
  }

  const team = await createTeam(user.tenantId, body.name.trim(), user.id);
  return NextResponse.json({ team }, { status: 201 });
}
