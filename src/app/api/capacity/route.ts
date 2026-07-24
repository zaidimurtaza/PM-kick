import { NextResponse } from "next/server";
import {
  getSprints, getUsers, getUserSprintTasks, upsertCapacity, getSprint,
  type OrgMember, type Sprint,
} from "@/lib/store";
import { canAccess, PERMISSIONS } from "@/lib/rbac";
import {
  withAuth, readJson, requireUuid, requireNumber, forbidden, notFound, assertTeamLead,
} from "@/lib/api";
import {
  buildSprintCapacity, selectSprintWindow, sprintWeeks, EMPTY_CAPACITY, HOURS_PER_POINT,
  type MemberCapacity,
} from "../_lib/capacity";

/** Sprint columns rendered in the resourcing grid when no sprint is requested. */
const SPRINT_WINDOW = 3;

/** Capacity a single person may be given for one sprint. */
const MAX_HOURS_AVAILABLE = 2000;

interface SprintAssignment {
  storyId: string;
  title: string;
  points: number;
  status: string;
  /** Estimated hours for this task; 0 for done work, which never counts as load. */
  hours: number;
  /** Whether this task contributes to `hoursAssigned`. */
  counted: boolean;
}

/**
 * Resourcing grid. Both halves of every cell are real: assigned hours come from
 * the sprint tasks a person owns, available hours from an explicit `capacities`
 * row when one exists and otherwise from their `weekly_hours` scaled to the
 * sprint. `isDefault` tells the client which, so it can stop presenting a
 * computed number as a decision somebody made.
 *
 * Query: `?sprintId=` narrows to one sprint; omitted, a window around the
 * current sprint is returned.
 */
export async function GET(request: Request) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "resourcing")) throw forbidden();

    const url = new URL(request.url);
    const requestedSprintId = url.searchParams.get("sprintId");

    const [allSprints, allMembers] = await Promise.all([
      getSprints(user.tenantId),
      getUsers(user.tenantId),
    ]);

    // A sprint belongs to a team; someone outside that team has no business
    // reading its staffing. Org admins see the whole workspace.
    const readableSprints = user.orgRole === "org_admin"
      ? allSprints
      : allSprints.filter(s => user.teamIds.includes(s.teamId));

    let sprints: Sprint[];
    if (requestedSprintId) {
      requireUuid(requestedSprintId, "sprintId");
      const match = readableSprints.find(s => s.id === requestedSprintId);
      if (!match) throw notFound("Sprint not found");
      sprints = [match];
    } else {
      sprints = selectSprintWindow(readableSprints, SPRINT_WINDOW);
    }

    // `own_row_only`: an engineer sees their own capacity and nobody else's.
    const scope = PERMISSIONS.resourcing[user.role];
    const members = scope === "full" ? allMembers : allMembers.filter(m => m.id === user.id);

    const perSprint = await Promise.all(
      sprints.map(async sprint => {
        const capacity = await buildSprintCapacity(user.tenantId, sprint, members);
        return { sprint, capacity, assignments: await loadAssignments(user.tenantId, sprint, members, capacity) };
      }),
    );

    const rows = members.map(member => ({
      userId: member.id,
      userName: member.name,
      email: member.email,
      role: member.role,
      team: member.team,
      teams: member.teams,
      weeklyHours: member.weeklyHours,
      initials: initialsOf(member.name),
      sprints: perSprint.map(({ sprint, capacity, assignments }) => ({
        sprintId: sprint.id,
        sprintName: sprint.name,
        ...(capacity.get(member.id) ?? EMPTY_CAPACITY),
        assignments: assignments.get(member.id) ?? [],
      })),
    }));

    return NextResponse.json({
      sprints: sprints.map(s => ({
        sprintId: s.id,
        sprintName: s.name,
        teamId: s.teamId,
        teamName: s.team,
        startDate: s.startDate,
        endDate: s.endDate,
        status: s.status,
        weeks: Math.round(sprintWeeks(s) * 10) / 10,
      })),
      rows,
      canEdit: scope === "full",
      currentUserId: user.id,
      hoursPerPoint: HOURS_PER_POINT,
    });
  });
}

/**
 * Sets a person's available hours for a sprint. Assigned hours are never
 * written — they are derived from the work itself.
 *
 * Body: `{ userId, sprintId, hoursAvailable }`. Requires the `full` resourcing
 * scope (admin/PM) *and* lead standing on the sprint's team, so a lead of one
 * team cannot re-plan another team's sprint.
 */
export async function PATCH(request: Request) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "resourcing")) throw forbidden();
    if (PERMISSIONS.resourcing[user.role] !== "full") {
      throw forbidden("Only admins and PMs can change available hours");
    }

    const body = await readJson(request);
    const userId = requireUuid(body.userId, "userId");
    const sprintId = requireUuid(body.sprintId, "sprintId");
    const hoursAvailable = requireNumber(body.hoursAvailable, "hoursAvailable", 0, MAX_HOURS_AVAILABLE);

    const sprint = await getSprint(sprintId);
    if (!sprint || sprint.tenantId !== user.tenantId) throw notFound("Sprint not found");
    assertTeamLead(user, sprint.teamId);

    const members = await getUsers(user.tenantId);
    const member = members.find(m => m.id === userId);
    if (!member) throw notFound("User is not a member of this organization");

    await upsertCapacity(user.tenantId, { userId, sprintId, hoursAvailable });

    // Re-derive rather than echo the input: the utilization the client shows
    // next must be the same number a reload would produce.
    const capacity = await buildSprintCapacity(user.tenantId, sprint, [member]);
    const assignments = await loadAssignments(user.tenantId, sprint, [member], capacity);
    return NextResponse.json({
      userId,
      sprintId,
      sprintName: sprint.name,
      ...(capacity.get(userId) ?? EMPTY_CAPACITY),
      assignments: assignments.get(userId) ?? [],
    });
  });
}

/**
 * The tasks behind each member's sprint load, for the drill-down.
 *
 * Only queried for people the grouped capacity query already showed to own open
 * sprint work, so a sprint nobody is staffed on costs one query, not one per
 * member.
 * @param {string} orgId - Tenant
 * @param {Sprint} sprint - Sprint to drill into
 * @param {OrgMember[]} members - Members in scope
 * @param {Map<string, MemberCapacity>} capacity - Derived cells for this sprint
 * @returns {Promise<Map<string, SprintAssignment[]>>} Keyed by user id
 */
async function loadAssignments(
  orgId: string,
  sprint: Sprint,
  members: OrgMember[],
  capacity: Map<string, MemberCapacity>,
): Promise<Map<string, SprintAssignment[]>> {
  const staffed = members.filter(m => (capacity.get(m.id)?.taskCount ?? 0) > 0);
  const entries = await Promise.all(staffed.map(async member => {
    const tasks = await getUserSprintTasks(orgId, member.id, sprint.id);
    return [member.id, tasks.map(t => {
      const points = Number(t.points ?? 0);
      const counted = t.status !== "done";
      return {
        storyId: t.id,
        title: t.title,
        points,
        status: t.status,
        hours: counted ? Math.round(points * HOURS_PER_POINT) : 0,
        counted,
      };
    })] as const;
  }));
  return new Map(entries);
}

/** Two-letter initials from a display name. */
function initialsOf(name: string): string {
  return name.split(" ").map(n => n[0]).join("").slice(0, 2);
}
