import { NextResponse } from "next/server";
import { getUsers, getSprints, getIssues, getStoriesByTenant } from "@/lib/store";
import { canAccess, PERMISSIONS } from "@/lib/rbac";
import { withAuth, forbidden } from "@/lib/api";
import {
  buildSprintCapacity, pickCurrentSprint, EMPTY_CAPACITY, type MemberCapacity,
} from "../_lib/capacity";

/**
 * People roster with each member's real current-sprint load.
 *
 * Utilization used to read `capacities.hours_assigned`, a column with no writer,
 * so every row was 0%. It now shares the Resourcing derivation: assigned hours
 * come from the sprint tasks a person owns, available hours from an explicit
 * capacity row or their weekly hours scaled to the sprint (`hoursAvailableIsDefault`).
 */
export async function GET() {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "team")) throw forbidden();

    const tenantId = user.tenantId;
    // These four reads are independent — run them concurrently, not in series.
    const [allUsers, sprints, issues, stories] = await Promise.all([
      getUsers(tenantId),
      getSprints(tenantId),
      getIssues(tenantId),
      getStoriesByTenant(tenantId),
    ]);
    // `own_row_only`: an engineer sees their own row and nobody else's.
    const visibleUsers = PERMISSIONS.team[user.role] === "full"
      ? allUsers
      : allUsers.filter(u => u.id === user.id);

    const readableSprints = user.orgRole === "org_admin"
      ? sprints
      : sprints.filter(s => user.teamIds.includes(s.teamId));
    const currentSprint = pickCurrentSprint(readableSprints);
    const capacity: Map<string, MemberCapacity> = currentSprint
      ? await buildSprintCapacity(tenantId, currentSprint, visibleUsers)
      : new Map();

    const rows = visibleUsers.map(u => {
      const cell = capacity.get(u.id) ?? EMPTY_CAPACITY;
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        team: u.team,
        teams: u.teams,
        initials: u.name.split(" ").map(n => n[0]).join("").slice(0, 2),
        weeklyHours: u.weeklyHours,
        hoursAssigned: cell.hoursAssigned,
        hoursAvailable: cell.hoursAvailable,
        hoursAvailableIsDefault: cell.isDefault,
        utilization: cell.utilization,
        issueCount: issues.filter(i => i.ownerId === u.id).length,
        storyCount: stories.filter(s => s.ownerId === u.id && s.status !== "done").length,
      };
    });

    return NextResponse.json({
      rows,
      currentUserId: user.id,
      currentSprint: currentSprint ? { id: currentSprint.id, name: currentSprint.name } : null,
    });
  });
}
