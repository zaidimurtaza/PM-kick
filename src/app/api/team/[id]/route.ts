import { NextResponse } from "next/server";
import {
  getUsers, getSprints, getIssues, getStoriesByTenant, getEpicsByTenant, getProject,
} from "@/lib/store";
import { canAccess, PERMISSIONS } from "@/lib/rbac";
import { withAuth, forbidden, notFound } from "@/lib/api";
import {
  buildSprintCapacity, pickCurrentSprint, EMPTY_CAPACITY, HOURS_PER_POINT,
} from "../../_lib/capacity";

/**
 * Detailed profile for a team member.
 *
 * Load figures share the Resourcing derivation rather than reading the
 * never-written `capacities.hours_assigned`, so a profile and the resourcing
 * grid can no longer disagree about the same person.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "team")) throw forbidden();

    const { id } = await params;
    // Independent tenant reads run concurrently.
    const [orgUsers, tenantEpics, sprints, allIssues, allStories] = await Promise.all([
      getUsers(user.tenantId),
      getEpicsByTenant(user.tenantId),
      getSprints(user.tenantId),
      getIssues(user.tenantId),
      getStoriesByTenant(user.tenantId),
    ]);

    const member = orgUsers.find(u => u.id === id);
    if (!member) throw notFound("User not found");
    // `own_row_only`: an engineer may open their own profile and nobody else's.
    if (PERMISSIONS.team[user.role] !== "full" && member.id !== user.id) throw forbidden();

    const readableSprints = user.orgRole === "org_admin"
      ? sprints
      : sprints.filter(s => user.teamIds.includes(s.teamId));
    const currentSprint = pickCurrentSprint(readableSprints);
    const capacity = currentSprint
      ? (await buildSprintCapacity(user.tenantId, currentSprint, [member])).get(id)
      : undefined;
    const cell = capacity ?? EMPTY_CAPACITY;

    const issues = allIssues.filter(i => i.ownerId === id);
    const stories = allStories.filter(s => s.ownerId === id && s.status !== "done");

    // Sprint membership comes from `tasks.sprint_id` — the same column the
    // capacity derivation groups over. Reading the legacy `sprint_items` join
    // table here meant the list of work could be empty while the hours above it
    // were not. We already have every tenant task in memory, so this is a filter,
    // not a query.
    const projectCache = new Map<string, Awaited<ReturnType<typeof getProject>>>();
    const assignedStories = await Promise.all(
      allStories
        .filter(s => s.ownerId === id && currentSprint && s.sprintId === currentSprint.id)
        .map(async story => {
          const epic = tenantEpics.find(e => e.id === story.epicId);
          let project = null;
          if (epic?.projectId) {
            if (!projectCache.has(epic.projectId)) {
              projectCache.set(epic.projectId, await getProject(epic.projectId));
            }
            project = projectCache.get(epic.projectId) ?? null;
          }
          const counted = story.status !== "done";
          return {
            id: story.id,
            title: story.title,
            externalTicketId: story.externalTicketId,
            status: story.status,
            points: story.points,
            // Mirrors GREATEST(actual_hours, points * hours_per_point) in SQL.
            hours: counted ? Math.round(Math.max(story.actualHours, story.points * HOURS_PER_POINT)) : 0,
            counted,
            projectId: project?.id,
            projectName: project?.name,
          };
        }),
    );

    return NextResponse.json({
      id: member.id,
      name: member.name,
      email: member.email,
      role: member.role,
      team: member.team,
      teams: member.teams,
      initials: member.name.split(" ").map(n => n[0]).join("").slice(0, 2),
      weeklyHours: member.weeklyHours,
      hoursAssigned: cell.hoursAssigned,
      hoursAvailable: cell.hoursAvailable,
      hoursAvailableIsDefault: cell.isDefault,
      utilization: cell.utilization,
      openSprintTasks: cell.taskCount,
      sprintPoints: cell.points,
      hoursPerPoint: HOURS_PER_POINT,
      issues: issues.slice(0, 20).map(i => ({ id: i.id, title: i.title, type: i.type, status: i.status, severity: i.severity })),
      stories: stories.slice(0, 20).map(s => ({ id: s.id, title: s.title, status: s.status, externalTicketId: s.externalTicketId, points: s.points })),
      sprintAssignments: assignedStories,
      currentSprint: currentSprint?.name || null,
    });
  });
}
