import { getAllProjects, getStoriesByTenant, getIssues, getStoryByExternalTicketId } from "@/lib/store";
import { canAccess } from "@/lib/rbac";
import { withAuth, forbidden } from "@/lib/api";
import type { CurrentUser } from "@/lib/types";
import { NextResponse } from "next/server";

function issueKey(id: string, type: string) {
  const num = id.split("-")[1] || id;
  const prefixes: Record<string, string> = { bug: "BUG", request: "REQ", complaint: "CMP", blocker: "BLK" };
  return `${prefixes[type] || "ISS"}-${num}`;
}

/**
 * Team ids the caller may see, or null when they see the whole organization.
 * @param {CurrentUser} user - Session user
 * @returns {Set<string>|null} Allowed team ids
 */
function visibleTeamIds(user: CurrentUser): Set<string> | null {
  if (user.orgRole === "org_admin" || user.role === "admin") return null;
  return new Set(user.teamIds ?? []);
}

/**
 * Cross-entity quick search powering the command palette. Results are gated by
 * role and confined to the caller's teams — it previously ran with no
 * `canAccess` check and returned projects and tasks from every team in the org.
 * @param {Request} request - Query string carries `q`
 * @returns {Promise<Response>} JSON `{ results }`
 */
export async function GET(request: Request) {
  return withAuth(async (user) => {
    // Search surfaces project/task/issue records; the portfolio permission is the
    // broadest read gate over that data.
    if (!canAccess(user.role, "portfolio")) throw forbidden();

    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim() || "";
    const qLower = q.toLowerCase();
    if (q.length < 2) return NextResponse.json({ results: [] });

    const teamIds = visibleTeamIds(user);
    const inScope = (teamId: string) => !teamIds || teamIds.has(teamId);

    const allProjects = (await getAllProjects(user.tenantId)).filter(p => inScope(p.teamId));
    const projects = allProjects
      .filter(p => p.name.toLowerCase().includes(qLower))
      .slice(0, 5)
      .map(p => ({ type: "project" as const, id: p.id, key: p.id, title: p.name, href: `/projects/${p.id}` }));

    // Tasks live on team boards; a role with no backlog access sees none.
    const canSeeTasks = canAccess(user.role, "teams");
    const allStories = canSeeTasks
      ? (await getStoriesByTenant(user.tenantId)).filter(s => inScope(s.teamId))
      : [];
    const stories = allStories
      .filter(s => s.title.toLowerCase().includes(qLower) || s.externalTicketId.toLowerCase().includes(qLower))
      .slice(0, 5)
      .map(s => ({ type: "story" as const, id: s.id, key: s.externalTicketId, title: s.title, href: `/stories/${s.id}` }));

    let issues: { type: "issue"; id: string; key: string; title: string; href: string }[] = [];
    if (canAccess(user.role, "issues")) {
      let issueRows = await getIssues(user.tenantId);
      if (user.role === "viewer") {
        issueRows = issueRows.filter(i => i.type === "complaint" || i.type === "request");
      }
      if (teamIds) {
        // Issues carry no team column — admit them through a visible link or the
        // caller's own involvement.
        const projectIds = new Set(allProjects.map(p => p.id));
        const storyIds = new Set(allStories.map(s => s.id));
        issueRows = issueRows.filter(i =>
          (i.linkedProjectId && projectIds.has(i.linkedProjectId))
          || (i.linkedStoryId && storyIds.has(i.linkedStoryId))
          || i.ownerId === user.id
          || i.reporterId === user.id);
      }
      issues = issueRows
        .filter(i => {
          const key = issueKey(i.id, i.type);
          return i.title.toLowerCase().includes(qLower) || key.toLowerCase().includes(qLower);
        })
        .slice(0, 5)
        .map(i => ({ type: "issue" as const, id: i.id, key: issueKey(i.id, i.type), title: i.title, href: `/issues/${i.id}` }));
    }

    // Exact ticket-key lookup, still subject to the same scope check.
    if (canSeeTasks) {
      const ticketStory = await getStoryByExternalTicketId(user.tenantId, q);
      if (ticketStory && inScope(ticketStory.teamId) && !stories.find(s => s.id === ticketStory.id)) {
        stories.unshift({ type: "story", id: ticketStory.id, key: ticketStory.externalTicketId, title: ticketStory.title, href: `/stories/${ticketStory.id}` });
      }
    }

    return NextResponse.json({ results: [...projects, ...stories, ...issues].slice(0, 12) });
  });
}
