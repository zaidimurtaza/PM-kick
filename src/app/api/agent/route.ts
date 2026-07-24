import {
  getAgentSnapshot, updateStory, getStory, getUsers, getIssues, getSprints, getCapacity,
  getStoryByExternalTicketId, getUserByName, getAllProjects, getStoriesByTenant,
} from "@/lib/store";
import { canAccess } from "@/lib/rbac";
import { withAuth, readJson, requireString, forbidden, rateLimit } from "@/lib/api";
import type { CurrentUser, Project, Story, Issue, Sprint, Capacity } from "@/lib/types";
import { NextResponse } from "next/server";

/**
 * Per-collection row ceiling and total serialized size for the snapshot inlined
 * into the system prompt. Without these the prompt was `JSON.stringify` of the
 * entire organization — unbounded, and guaranteed to overflow the model context
 * (and the per-request bill) once a workspace has real data.
 */
const MAX_ROWS_PER_COLLECTION = 60;
const MAX_SNAPSHOT_CHARS = 40_000;

/** Requests per user per minute against the metered LLM providers. */
const AGENT_RATE_LIMIT = 10;
const AGENT_RATE_WINDOW_MS = 60_000;

type Snapshot = {
  projectCount: number;
  openIssues: number;
  activeSprints: number;
  scope: string;
  truncated: boolean;
  issues: Issue[];
  sprints: Sprint[];
  projects: Project[];
  stories: Story[];
  capacity: Capacity[];
};

/**
 * Whether the caller sees the whole organization or only their own teams.
 * Engineers and viewers are confined to teams they belong to; org admins and
 * team leads keep the cross-team view the agent page advertises.
 * @param {CurrentUser} user - Session user
 * @returns {Set<string>|null} Allowed team ids, or null for org-wide
 */
function visibleTeamIds(user: CurrentUser): Set<string> | null {
  if (user.role === "admin" || user.role === "pm") return null;
  return new Set(user.teamIds ?? []);
}

/**
 * Strips money fields from a project for roles that `PERMISSIONS.financials`
 * denies. The prompt used to assert the snapshot was already role-filtered while
 * handing every engineer and viewer the org's budgets.
 * @param {Project} p - Project row
 * @param {boolean} withBudget - Caller may see financials
 */
function scrubProject(p: Project, withBudget: boolean) {
  const { budgetTotal, budgetSpent, ...rest } = p;
  return withBudget ? { ...rest, budgetTotal, budgetSpent } : rest;
}

/**
 * Strips per-task cost for roles denied financials.
 * @param {Story} s - Task row
 * @param {boolean} withBudget - Caller may see financials
 */
function scrubStory(s: Story, withBudget: boolean) {
  const { actualCost, ...rest } = s;
  return withBudget ? { ...rest, actualCost } : rest;
}

/**
 * Builds the LLM context: org counts plus work rows, filtered to what this
 * caller is allowed to see and capped in size.
 * @param {CurrentUser} user - Session user
 * @returns {Promise<Snapshot>} Role-filtered, bounded snapshot
 */
async function buildSnapshot(user: CurrentUser): Promise<Snapshot> {
  const orgId = user.tenantId;
  const [base, allIssues, allSprints, allProjects, allStories, allCapacity] = await Promise.all([
    getAgentSnapshot(orgId),
    getIssues(orgId),
    getSprints(orgId),
    getAllProjects(orgId),
    getStoriesByTenant(orgId),
    getCapacity(orgId),
  ]);

  const teamIds = visibleTeamIds(user);
  const withBudget = canAccess(user.role, "financials");

  let projects = allProjects;
  let stories = allStories;
  let sprints = allSprints;
  let issues = allIssues;
  let capacity = allCapacity;

  if (teamIds) {
    projects = allProjects.filter(p => teamIds.has(p.teamId));
    stories = allStories.filter(s => teamIds.has(s.teamId));
    sprints = allSprints.filter(s => teamIds.has(s.teamId));
    const projectIds = new Set(projects.map(p => p.id));
    const storyIds = new Set(stories.map(s => s.id));
    // Issues carry no team column, so admit them via a visible link or the
    // caller's own involvement rather than leaking every org issue.
    issues = allIssues.filter(i =>
      (i.linkedProjectId && projectIds.has(i.linkedProjectId))
      || (i.linkedStoryId && storyIds.has(i.linkedStoryId))
      || i.ownerId === user.id
      || i.reporterId === user.id);
    const sprintIds = new Set(sprints.map(s => s.id));
    capacity = allCapacity.filter(c => sprintIds.has(c.sprintId));
  }
  if (user.role === "viewer") {
    issues = issues.filter(i => i.type === "complaint" || i.type === "request");
  }

  const cap = <T,>(rows: T[]) => rows.slice(0, MAX_ROWS_PER_COLLECTION);
  const truncated = [projects, stories, sprints, issues, capacity]
    .some(rows => rows.length > MAX_ROWS_PER_COLLECTION);

  return {
    ...base,
    // Counts come from org-wide aggregates; correct them to what this caller sees.
    projectCount: projects.length,
    openIssues: issues.filter(i => i.status === "open" || i.status === "in_progress").length,
    activeSprints: sprints.filter(s => s.status === "active").length,
    scope: teamIds ? "your teams only" : "whole organization",
    truncated,
    issues: cap(issues),
    sprints: cap(sprints),
    projects: cap(projects).map(p => scrubProject(p, withBudget)) as Project[],
    stories: cap(stories).map(s => scrubStory(s, withBudget)) as Story[],
    capacity: cap(capacity),
  };
}

/**
 * Serializes the snapshot for the prompt, shrinking the row collections until
 * the payload fits `MAX_SNAPSHOT_CHARS`.
 * @param {Snapshot} snapshot - Filtered snapshot
 * @returns {string} JSON under the size ceiling
 */
function serializeSnapshot(snapshot: Snapshot): string {
  let rows = MAX_ROWS_PER_COLLECTION;
  let json = JSON.stringify(snapshot);
  while (json.length > MAX_SNAPSHOT_CHARS && rows > 5) {
    rows = Math.floor(rows / 2);
    json = JSON.stringify({
      ...snapshot,
      truncated: true,
      issues: snapshot.issues.slice(0, rows),
      sprints: snapshot.sprints.slice(0, rows),
      projects: snapshot.projects.slice(0, rows),
      stories: snapshot.stories.slice(0, rows),
      capacity: snapshot.capacity.slice(0, rows),
    });
  }
  return json.length > MAX_SNAPSHOT_CHARS ? json.slice(0, MAX_SNAPSHOT_CHARS) : json;
}

/**
 * Answers a natural-language question about the workspace, optionally executing
 * a work-item action.
 * @param {Request} request - JSON body `{ message }`
 * @returns {Promise<Response>} Agent reply
 */
export async function POST(request: Request) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "agent")) throw forbidden();
    // Every call can hit a metered third-party API; this endpoint was unbounded.
    rateLimit(`agent:${user.id}`, AGENT_RATE_LIMIT, AGENT_RATE_WINDOW_MS);

    const body = await readJson(request);
    const message = requireString(body.message, "message", 4000);

    const snapshot = await buildSnapshot(user);

    const anthropicKey = process.env.ANTHROPIC_API_KEY;
    const openaiKey = process.env.OPENAI_API_KEY;
    const groqKey = process.env.GROQ_API_KEY;

    if (anthropicKey || openaiKey || groqKey) {
      try {
        const result = await callLLM(message, user, snapshot);
        if (result.type === "action" && result.action) {
          result.actionResult = await executeAction(result.action as Record<string, unknown>, user);
        }
        return NextResponse.json({ ...result, mode: "ai" });
      } catch (err: unknown) {
        const fallback = await patternMatch(message, user, snapshot as unknown as Record<string, unknown>);
        const errMsg = err instanceof Error ? err.message : "Unknown error";
        return NextResponse.json({ ...fallback, mode: "fallback", error: errMsg });
      }
    }

    const fallback = await patternMatch(message, user, snapshot as unknown as Record<string, unknown>);
    return NextResponse.json({ ...fallback, mode: "fallback", noKey: true });
  });
}

async function callLLM(message: string, user: CurrentUser, snapshot: Snapshot): Promise<Record<string, unknown>> {
  const financialsAllowed = canAccess(user.role, "financials");
  const systemPrompt = `You are Pulse, a project management assistant. The current user is ${user.name} (role: ${user.role}, team: ${user.team}).

You have access to this data snapshot. It has already been filtered to what this user may see: it covers ${snapshot.scope}${financialsAllowed ? "" : ", and all budget and cost fields have been REMOVED because this role may not see financials"}. It may also be truncated (see the "truncated" flag) — say so rather than guessing when a list looks incomplete.
${serializeSnapshot(snapshot)}

Respond with ONLY valid JSON in one of these formats:
- {"type":"answer","text":"your answer to the user"}
- {"type":"data","text":"brief explanation","records":[...]} (for inline data cards showing relevant records)
- {"type":"action","text":"what you did","action":{"verb":"reassign","storyId":"sty-123","ownerId":"usr-123"}} (to execute an action like reassigning a story)

Actions supported:
- reassign: {"verb":"reassign","storyId":"sty-X","ownerId":"usr-Y"}
- updateStatus: {"verb":"updateStatus","storyId":"sty-X","status":"todo|in_progress|done"}
- setPriority: {"verb":"setPriority","storyId":"sty-X","priority":5}

Rules:
- Answer only from the snapshot above. Never infer, estimate or reconstruct data that was withheld — if a field is absent, say it is not available for this role.
${financialsAllowed ? "" : "- This user may NOT see budgets, spend, rates or costs. Refuse those questions; do not estimate them from other fields.\n"}- For viewer role: only answer roadmap/issue questions, do not execute actions
- For engineer role: only act on own tasks and backlog pulls
- Be concise and helpful
- Return ONLY JSON, no markdown, no code fences`;

  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;
  const anthropicBaseUrl = process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com";

  let responseText = "";

  if (anthropicKey) {
    const res = await fetch(`${anthropicBaseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": anthropicKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 1024,
        system: systemPrompt,
        messages: [{ role: "user", content: message }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic API error: ${res.status}`);
    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("text/event-stream")) {
      const text = await res.text();
      const deltas = text.match(/"text":"([^"]*)"/g) || [];
      responseText = deltas.map(d => d.match(/"text":"([^"]*)"/)?.[1] || "").join("");
      if (responseText.includes("gateway-unsupported-model") || responseText.includes("No configured provider")) {
        throw new Error("AI provider not available in this environment");
      }
    } else {
      const data = await res.json();
      responseText = data.content?.[0]?.text || "";
    }
  } else if (openaiKey) {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${openaiKey}`,
      },
      body: JSON.stringify({
        model: "gpt-4o",
        max_tokens: 1024,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: message },
        ],
      }),
    });
    if (!res.ok) throw new Error(`OpenAI API error: ${res.status}`);
    const data = await res.json();
    responseText = data.choices?.[0]?.message?.content || "";
  } else if (groqKey) {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${groqKey}`,
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        max_tokens: 1024,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: message },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Groq API error: ${res.status}`);
    const data = await res.json();
    responseText = data.choices?.[0]?.message?.content || "";
  }

  const cleaned = responseText.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return { type: "answer", text: responseText || "I couldn't process that request." };
  }
}

async function resolveStoryRef(tenantId: string, ref: string) {
  const trimmed = ref.trim();
  if (/^pmt-\d+/i.test(trimmed)) return getStoryByExternalTicketId(tenantId, trimmed);
  return getStory(trimmed);
}

async function executeAction(action: Record<string, unknown>, user: CurrentUser): Promise<string> {
  const storyId = String(action.storyId ?? "");
  const story = (await resolveStoryRef(user.tenantId, storyId)) || (await getStory(storyId));
  if (!story || story.tenantId !== user.tenantId) {
    return "Error: story not found or not in your tenant";
  }

  if (user.role === "viewer") return "Error: Viewer role cannot execute actions";
  // The model only ever sees in-scope work, but it can hallucinate an id — so
  // re-check team membership here rather than trusting the snapshot filter.
  const teamIds = visibleTeamIds(user);
  if (teamIds && !teamIds.has(story.teamId)) {
    return "Error: that task belongs to a team you are not a member of";
  }
  const isSelfAssign = action.verb === "reassign" && action.ownerId === user.id;
  if (user.role === "engineer" && !isSelfAssign && story.ownerId !== user.id) {
    return "Error: you can only modify your own stories (or assign unowned work to yourself)";
  }

  const orgUsers = await getUsers(user.tenantId);

  switch (action.verb) {
    case "reassign": {
      const targetUser = orgUsers.find(u => u.id === action.ownerId);
      if (!targetUser) return "Error: target user not found";
      await updateStory(story.id, user.tenantId, { ownerId: String(action.ownerId) });
      return `Reassigned ${story.externalTicketId} to ${targetUser.name}`;
    }
    case "updateStatus":
      await updateStory(story.id, user.tenantId, { status: action.status as "todo" | "in_progress" | "done" | "backlog" });
      return `Updated ${story.externalTicketId} status to ${String(action.status)}`;
    case "setPriority":
      await updateStory(story.id, user.tenantId, { priority: Number(action.priority) });
      return `Set ${story.externalTicketId} priority to ${String(action.priority)}`;
    default:
      return "Error: unknown action";
  }
}

async function patternMatch(message: string, user: CurrentUser, snapshot: Record<string, unknown>): Promise<Record<string, unknown>> {
  const msg = message.toLowerCase();
  const capacity = snapshot.capacity as Array<{ userId: string; hoursAssigned: number; hoursAvailable: number }> | undefined;
  const issues = snapshot.issues as Array<{ type: string; status: string; title: string }> | undefined;
  const sprints = snapshot.sprints as Array<{ name: string; team: string }> | undefined;
  const stories = snapshot.stories as Array<{ ownerId: string; title: string; externalTicketId: string }> | undefined;
  const projects = snapshot.projects as Array<{ healthColor?: string; budgetTotal?: number; budgetSpent?: number }> | undefined;

  if (msg.includes("over capacity") || msg.includes("overallocated") || msg.includes("over-allocated")) {
    if (capacity) {
      const over = capacity.filter(c => c.hoursAssigned > c.hoursAvailable);
      if (over.length === 0) return { type: "answer", text: "No one is currently over capacity." };
      const names = await Promise.all(over.map(async c => {
        const u = (await getUsers(user.tenantId)).find(x => x.id === c.userId);
        return u ? `${u.name} (${c.hoursAssigned}/${c.hoursAvailable}h)` : c.userId;
      }));
      return { type: "data", text: `${over.length} people are over capacity:`, records: names.map(n => ({ name: n, utilization: "over" })) };
    }
    return { type: "answer", text: "I don't have capacity data available for your role." };
  }

  if (msg.includes("blocking") || msg.includes("blocker")) {
    const blockers = (issues || []).filter(i => i.type === "blocker" && i.status === "open");
    if (blockers.length === 0) return { type: "answer", text: "No open blockers right now." };
    return { type: "data", text: `There are ${blockers.length} open blockers:`, records: blockers.slice(0, 10) };
  }

  if (msg.includes("sprint") && (msg.includes("status") || msg.includes("progress") || msg.includes("how"))) {
    if (sprints && sprints.length > 0) {
      const latest = sprints[sprints.length - 1];
      return { type: "answer", text: `The latest sprint is ${latest.name} (team: ${latest.team}). ${stories?.length || 0} stories in scope.` };
    }
    return { type: "answer", text: "No sprint data available." };
  }

  const assignMatch = message.match(/assign\s+(pmt-\d+|sty-\d+)\s+to\s+(.+)/i);
  if (assignMatch) {
    if (user.role === "viewer") return { type: "answer", text: "Viewer role cannot reassign stories." };
    const story = await resolveStoryRef(user.tenantId, assignMatch[1]);
    const target = await getUserByName(user.tenantId, assignMatch[2].trim());
    if (!story) return { type: "answer", text: `Story ${assignMatch[1]} not found in your workspace.` };
    if (!target) return { type: "answer", text: `User "${assignMatch[2]}" not found.` };
    if (user.role === "engineer" && story.ownerId !== user.id) {
      return { type: "answer", text: "Engineers can only reassign their own stories." };
    }
    await updateStory(story.id, user.tenantId, { ownerId: target.id });
    return { type: "action", text: `Reassigned ${story.externalTicketId} to ${target.name}.`, actionResult: `Reassigned ${story.externalTicketId} to ${target.name}` };
  }

  if (msg.includes("assign") && !assignMatch) {
    return { type: "answer", text: "Try: assign PMT-142 to Kaushik — I'll update the owner immediately." };
  }

  if (msg.includes("health") || msg.includes("project status")) {
    if (projects) {
      const green = projects.filter(p => p.healthColor === "green").length;
      const amber = projects.filter(p => p.healthColor === "amber").length;
      const red = projects.filter(p => p.healthColor === "red").length;
      return { type: "answer", text: `Project health: ${green} on track, ${amber} at risk, ${red} blocked. Total: ${projects.length} projects.` };
    }
    return { type: "answer", text: "No project data available for your role." };
  }

  if (msg.includes("open issues") || msg.includes("issues open") || msg.includes("how many issues")) {
    if (issues) {
      const open = issues.filter(i => i.status === "open");
      return { type: "data", text: `There are ${open.length} open issues:`, records: open.slice(0, 10) };
    }
    return { type: "answer", text: "No issue data available for your role." };
  }

  if (msg.includes("my task") || msg.includes("my work") || msg.includes("assigned to me")) {
    if (stories) {
      const mine = stories.filter(s => s.ownerId === user.id);
      if (mine.length === 0) return { type: "answer", text: "You have no assigned stories." };
      return { type: "data", text: `You have ${mine.length} assigned stories:`, records: mine.slice(0, 10) };
    }
    return { type: "answer", text: "No task data available for your role." };
  }

  if (msg.includes("budget") || msg.includes("spend") || msg.includes("financial")) {
    if (projects && canAccess(user.role, "financials")) {
      const totalBudget = projects.reduce((a, p) => a + (p.budgetTotal || 0), 0);
      const totalSpent = projects.reduce((a, p) => a + (p.budgetSpent || 0), 0);
      const pct = totalBudget > 0 ? `${Math.round(totalSpent / totalBudget * 100)}% used` : "no budget set";
      return { type: "answer", text: `Total budget across ${projects.length} projects: $${(totalSpent / 1000).toFixed(0)}k spent of $${(totalBudget / 1000).toFixed(0)}k (${pct}).` };
    }
    return { type: "answer", text: "Budget data is not available for your role." };
  }

  if (msg.includes("help") || msg.includes("what can you do")) {
    return { type: "answer", text: "I can answer questions about projects, sprints, issues, capacity, and budgets. I can also reassign stories, update statuses, and set priorities. Try: 'what's blocking the Q3 launch', 'show me who's over capacity', or 'assign PMT-142 to Kaushik'." };
  }

  return { type: "answer", text: "I'm in limited mode (no AI key configured). I can help with: project health, blockers, sprint status, open issues, your tasks, capacity, and budget. Try asking about those, or add an API key for full AI responses." };
}
