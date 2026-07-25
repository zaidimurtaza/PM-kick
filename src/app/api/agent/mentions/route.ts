import { NextResponse } from "next/server";
import {
  getAllProjects, getEpicsByTenant, getSprints, getStoriesByTenant, getTeams, getUsers,
} from "@/lib/store";
import { withAuth, forbidden } from "@/lib/api";
import { canAccess } from "@/lib/rbac";
import type { CurrentUser } from "@/lib/types";

/**
 * Entity picker behind the composer's "/" menu. Distinct from /api/search:
 * that powers navigation (it returns hrefs), this powers *referencing* — it
 * returns the label the agent resolves by (task key, sprint name, person name)
 * so a picked chip round-trips into something the tools can look up.
 */

export type MentionKind = "task" | "sprint" | "epic" | "project" | "person" | "team";

interface Mention {
  kind: MentionKind;
  id: string;
  /** What gets inserted into the message — must be resolvable by the tools. */
  label: string;
  /** Secondary line in the picker. */
  hint?: string;
}

/** Teams the caller may see, or null for org-wide visibility. */
function visibleTeamIds(user: CurrentUser): Set<string> | null {
  if (user.orgRole === "org_admin" || user.role === "admin") return null;
  return new Set(user.teamIds ?? []);
}

const PER_KIND = 6;

/**
 * GET /api/agent/mentions?q=&kind= — entities matching `q`, scoped to what the
 * caller may see. `kind` narrows to one type when the user picked a category.
 * @param {Request} request - Query carries `q` and optional `kind`
 * @returns {Promise<Response>} JSON `{ mentions }`
 */
export async function GET(request: Request) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "agent")) throw forbidden();

    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") ?? "").trim().toLowerCase();
    const kind = searchParams.get("kind") as MentionKind | null;

    const orgId = user.tenantId;
    const teamIds = visibleTeamIds(user);
    const inScope = (teamId: string) => !teamIds || teamIds.has(teamId);
    const matches = (...fields: (string | null | undefined)[]) =>
      !q || fields.some(f => f?.toLowerCase().includes(q));

    const want = (k: MentionKind) => !kind || kind === k;
    const out: Mention[] = [];

    const teams = await getTeams(orgId);
    const teamName = new Map(teams.map(t => [t.id, t.name]));

    if (want("task")) {
      const tasks = (await getStoriesByTenant(orgId)).filter(s => inScope(s.teamId));
      out.push(...tasks
        .filter(s => matches(s.title, s.taskKey))
        .slice(0, PER_KIND)
        .map(s => ({
          kind: "task" as const, id: s.id, label: s.taskKey,
          hint: `${s.title} · ${s.status.replace(/_/g, " ")}`,
        })));
    }

    if (want("sprint")) {
      const sprints = (await getSprints(orgId)).filter(s => inScope(s.teamId));
      out.push(...sprints
        .filter(s => matches(s.name, s.goal))
        .slice(0, PER_KIND)
        .map(s => ({
          kind: "sprint" as const, id: s.id, label: s.name,
          hint: `${s.team} · ${s.status}${s.status === "active" ? " · current" : ""}`,
        })));
    }

    if (want("epic")) {
      const epics = (await getEpicsByTenant(orgId)).filter(e => inScope(e.teamId));
      out.push(...epics
        .filter(e => matches(e.title))
        .slice(0, PER_KIND)
        .map(e => ({
          kind: "epic" as const, id: e.id, label: e.title,
          hint: `${teamName.get(e.teamId) ?? ""} · ${e.status} · ${e.lane}`,
        })));
    }

    if (want("project")) {
      const projects = (await getAllProjects(orgId)).filter(p => inScope(p.teamId));
      out.push(...projects
        .filter(p => matches(p.name))
        .slice(0, PER_KIND)
        .map(p => ({
          kind: "project" as const, id: p.id, label: p.name,
          hint: `${teamName.get(p.teamId) ?? ""} · ${p.status}`,
        })));
    }

    if (want("person") && canAccess(user.role, "team")) {
      const members = await getUsers(orgId);
      out.push(...members
        .filter(m => matches(m.name, m.email))
        .slice(0, PER_KIND)
        .map(m => ({ kind: "person" as const, id: m.id, label: m.name, hint: m.email })));
    }

    if (want("team")) {
      out.push(...teams
        .filter(t => inScope(t.id) && matches(t.name, t.slug))
        .slice(0, PER_KIND)
        .map(t => ({ kind: "team" as const, id: t.id, label: t.name, hint: `team · ${t.slug}` })));
    }

    return NextResponse.json({ mentions: out.slice(0, 24) });
  });
}
