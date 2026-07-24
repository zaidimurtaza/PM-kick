import {
  getAllProjects, getStoriesByTenant, getIssues, getStoryByExternalTicketId,
  getStoryByKey, getTeams, getUsers,
} from "@/lib/store";
import { dbQuery } from "@/lib/db/query";
import { canAccess } from "@/lib/rbac";
import { withAuth, forbidden } from "@/lib/api";
import type { CurrentUser } from "@/lib/types";
import { NextResponse } from "next/server";

type ResultType = "project" | "task" | "issue" | "person" | "file";
interface SearchResult {
  type: ResultType;
  id: string;
  key?: string;
  title: string;
  href: string;
}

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
 * Cross-entity quick search powering the command palette and search box. Results
 * are gated by role and confined to the caller's teams. Tasks resolve by title,
 * external ticket, and human key (ENG-12) and deep-link to the team task route;
 * people and files are also surfaced within scope.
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

    // Team slug lookup for deep-linking tasks/files into the team routes.
    const teams = await getTeams(user.tenantId);
    const slugById = new Map(teams.map(t => [t.id, t.slug]));
    const taskHref = (teamId: string, id: string) => `/teams/${slugById.get(teamId) ?? ""}/tasks/${id}`;

    const allProjects = (await getAllProjects(user.tenantId)).filter(p => inScope(p.teamId));
    const projects: SearchResult[] = allProjects
      .filter(p => p.name.toLowerCase().includes(qLower))
      .slice(0, 5)
      .map(p => ({ type: "project", id: p.id, key: p.id, title: p.name, href: `/projects/${p.id}` }));

    // Tasks live on team boards; a role with no backlog access sees none.
    const canSeeTasks = canAccess(user.role, "teams");
    const allStories = canSeeTasks
      ? (await getStoriesByTenant(user.tenantId)).filter(s => inScope(s.teamId))
      : [];
    const tasks: SearchResult[] = allStories
      .filter(s =>
        s.title.toLowerCase().includes(qLower)
        || s.externalTicketId.toLowerCase().includes(qLower)
        || s.taskKey.toLowerCase().includes(qLower))
      .slice(0, 5)
      .map(s => ({ type: "task", id: s.id, key: s.taskKey || s.externalTicketId, title: s.title, href: taskHref(s.teamId, s.id) }));

    // Exact key/ticket lookup so "ENG-12" resolves even past the substring slice.
    let exactTaskId: string | null = null;
    if (canSeeTasks) {
      const exact = (await getStoryByKey(user.tenantId, q)) ?? (await getStoryByExternalTicketId(user.tenantId, q));
      if (exact && inScope(exact.teamId)) {
        exactTaskId = exact.id;
        if (!tasks.find(t => t.id === exact.id)) {
          tasks.unshift({ type: "task", id: exact.id, key: exact.taskKey || exact.externalTicketId, title: exact.title, href: taskHref(exact.teamId, exact.id) });
        }
      }
    }

    let issues: SearchResult[] = [];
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
        .map(i => ({ type: "issue", id: i.id, key: issueKey(i.id, i.type), title: i.title, href: `/issues/${i.id}` }));
    }

    // People — members of the caller's teams (admins see the whole org).
    let people: SearchResult[] = [];
    if (canAccess(user.role, "team")) {
      const members = await getUsers(user.tenantId);
      const callerTeamNames = teamIds
        ? new Set(teams.filter(t => teamIds.has(t.id)).map(t => t.name))
        : null;
      people = members
        .filter(m => m.name.toLowerCase().includes(qLower))
        .filter(m => !callerTeamNames || m.id === user.id || m.teams.some(tn => callerTeamNames.has(tn)))
        .slice(0, 5)
        .map(m => ({ type: "person", id: m.id, title: m.name, href: "/people" }));
    }

    // Files — matched by name, scoped through their team (or their project's team).
    let files: SearchResult[] = [];
    if (canAccess(user.role, "files")) {
      const projById = new Map(allProjects.map(p => [p.id, p]));
      const rows = await dbQuery<{ id: string; name: string; team_id: string | null; project_id: string | null }>(
        `SELECT id, name, team_id, project_id FROM file_nodes
         WHERE organization_id = $1 AND kind = 'file' AND name ILIKE $2
         ORDER BY name LIMIT 20`,
        [user.tenantId, `%${q}%`],
      );
      const teamOf = (r: { team_id: string | null; project_id: string | null }) =>
        r.team_id ?? projById.get(r.project_id ?? "")?.teamId;
      files = rows
        .filter(r => {
          const teamId = teamOf(r);
          if (!teamId) return !teamIds; // no team/project → org-admin only
          return inScope(teamId);
        })
        .slice(0, 5)
        .map(r => {
          const teamId = teamOf(r);
          const href = r.project_id
            ? `/files?project=${r.project_id}&file=${r.id}`
            : teamId
              ? `/teams/${slugById.get(teamId) ?? ""}/files?file=${r.id}`
              : `/files?file=${r.id}`;
          return { type: "file", id: r.id, title: r.name, href };
        });
    }

    // Surface an exact task match first so Enter-to-jump lands on it.
    const merged: SearchResult[] = [...projects, ...tasks, ...issues, ...people, ...files];
    const ordered = exactTaskId
      ? [
          ...merged.filter(r => r.type === "task" && r.id === exactTaskId),
          ...merged.filter(r => !(r.type === "task" && r.id === exactTaskId)),
        ]
      : merged;

    return NextResponse.json({ results: ordered.slice(0, 12) });
  });
}
