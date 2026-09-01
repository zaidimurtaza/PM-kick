/**
 * Digest analytics.
 *
 * Two shapes of work, deliberately separated by cost:
 *   - the daily digest is personal, so it is computed per recipient
 *   - the weekly review is workspace-wide, so it is computed once per workspace
 *     and rendered for every subscriber
 *
 * Note on "completed": tasks carry no completed_at column, so throughput is
 * measured as `status = 'done' AND updated_at` inside the window. That is exact
 * for work finished and left alone, and slightly generous for a done task
 * edited later in the same week. Add a completed_at column if this ever needs
 * to be audit-grade.
 */
import { dbQuery } from "@/lib/db/query";
import { appUrl } from "./transport";
import { lastWeekRange, periodKey } from "./period";
import type { DailyDigestData, WeeklyDigestData } from "./templates";
import type { BarInput, ListItem } from "./layout";

// The window maths lives in ./period (no DB imports) so it stays unit-testable;
// re-exported here because callers think of it as part of the digest API.
export { lastWeekRange, periodKey };

const LIST_LIMIT = 6;

function taskHref(teamSlug: string | null, taskId: string): string {
  return teamSlug ? appUrl(`/teams/${teamSlug}/tasks/${taskId}`) : appUrl("/my-work");
}

function toListItem(r: Record<string, unknown>, note?: string): ListItem {
  return {
    taskKey: (r.task_key as string) ?? null,
    title: (r.title as string) ?? "Untitled",
    href: taskHref((r.team_slug as string) ?? null, r.id as string),
    note,
  };
}

// ---------------------------------------------------------------------------
// Daily — personal
// ---------------------------------------------------------------------------

export interface DailyInput {
  organizationId: string;
  orgName: string;
  userId: string;
  userName: string;
  today: Date;
  /** Deferred events claimed from the outbox, already rendered to text. */
  activity: { label: string; detail: string; href: string }[];
}

/**
 * Builds one recipient's daily roundup.
 * @param {DailyInput} input - Recipient and workspace context
 * @returns {Promise<DailyDigestData>} Data for renderDailyDigest
 */
export async function buildDailyDigest(input: DailyInput): Promise<DailyDigestData> {
  const today = periodKey(input.today);

  const [tasks, meetings] = await Promise.all([
    dbQuery<Record<string, unknown>>(
      `SELECT t.id, t.task_key, t.title, t.status, t.due_date, tm.slug AS team_slug
       FROM tasks t JOIN teams tm ON tm.id = t.team_id
       WHERE t.organization_id = $1 AND t.owner_id = $2 AND t.status <> 'done'
       ORDER BY (t.due_date IS NULL), t.due_date, t.priority DESC`,
      [input.organizationId, input.userId],
    ),
    dbQuery<Record<string, unknown>>(
      `SELECT DISTINCT ce.id, ce.title, ce.starts_at, ce.location, ce.meet_link
       FROM calendar_events ce
       LEFT JOIN calendar_event_attendees a ON a.event_id = ce.id
       WHERE ce.organization_id = $1
         AND (a.user_id = $2 OR ce.created_by = $2)
         AND ce.starts_at >= $3::date AND ce.starts_at < ($3::date + INTERVAL '1 day')
       ORDER BY ce.starts_at`,
      [input.organizationId, input.userId, today],
    ),
  ]);

  const overdue: ListItem[] = [];
  const dueToday: ListItem[] = [];
  const upNext: ListItem[] = [];

  for (const row of tasks) {
    const due = row.due_date ? String(row.due_date).slice(0, 10) : null;
    if (due && due < today) overdue.push(toListItem(row, `Due ${due}`));
    else if (due === today) dueToday.push(toListItem(row, "Due today"));
    else if (upNext.length < LIST_LIMIT) upNext.push(toListItem(row, due ? `Due ${due}` : "No due date"));
  }

  return {
    recipientName: input.userName,
    orgName: input.orgName,
    date: today,
    overdue: overdue.slice(0, LIST_LIMIT),
    dueToday: dueToday.slice(0, LIST_LIMIT),
    upNext,
    activity: input.activity.slice(0, LIST_LIMIT),
    meetings: meetings.map(m => ({
      title: (m.title as string) ?? "Untitled event",
      href: (m.meet_link as string) ?? appUrl("/calendar"),
      note: new Date(m.starts_at as string).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC",
    })),
    counts: {
      assigned: tasks.length,
      overdue: overdue.length,
      dueToday: dueToday.length,
      inProgress: tasks.filter(t => t.status === "in_progress").length,
    },
  };
}

// ---------------------------------------------------------------------------
// Weekly — workspace-wide
// ---------------------------------------------------------------------------

/** Everything in the weekly review except the recipient's own name. */
export type WeeklyAnalytics = Omit<WeeklyDigestData, "recipientName">;

/**
 * Computes one workspace's weekly analytics. Called once per workspace per run
 * and shared across that workspace's subscribers.
 * @param {string} orgId - Organization id
 * @param {string} orgName - Workspace name, for the email header
 * @param {Date} now - Clock, injected so the range is testable
 * @returns {Promise<WeeklyAnalytics>} Data for renderWeeklyDigest
 */
export async function buildWeeklyAnalytics(orgId: string, orgName: string, now: Date): Promise<WeeklyAnalytics> {
  const { start, end } = lastWeekRange(now);
  const from = periodKey(start);
  const to = periodKey(end);
  const priorFrom = periodKey(new Date(start.getTime() - 7 * 86_400_000));

  const [throughput, statusMix, byTeam, movers, issues, atRisk, slipping] = await Promise.all([
    // Completed, created and points in one pass over the window plus the one before it.
    dbQuery<Record<string, unknown>>(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'done' AND updated_at >= $2 AND updated_at < $3)::text AS completed,
         COUNT(*) FILTER (WHERE created_at >= $2 AND created_at < $3)::text AS created,
         COALESCE(SUM(points) FILTER (WHERE status = 'done' AND updated_at >= $2 AND updated_at < $3), 0)::text AS points,
         COUNT(*) FILTER (WHERE status = 'done' AND updated_at >= $4 AND updated_at < $2)::text AS prior
       FROM tasks WHERE organization_id = $1`,
      [orgId, from, to, priorFrom],
    ),
    dbQuery<Record<string, unknown>>(
      `SELECT status, COUNT(*)::text AS c FROM tasks
       WHERE organization_id = $1 AND status <> 'done' GROUP BY status ORDER BY c DESC`,
      [orgId],
    ),
    dbQuery<Record<string, unknown>>(
      `SELECT tm.name, COUNT(*)::text AS c
       FROM tasks t JOIN teams tm ON tm.id = t.team_id
       WHERE t.organization_id = $1 AND t.status = 'done' AND t.updated_at >= $2 AND t.updated_at < $3
       GROUP BY tm.name ORDER BY COUNT(*) DESC LIMIT 6`,
      [orgId, from, to],
    ),
    dbQuery<Record<string, unknown>>(
      `SELECT p.full_name AS name, COUNT(*)::text AS c
       FROM tasks t JOIN profiles p ON p.id = t.owner_id
       WHERE t.organization_id = $1 AND t.status = 'done' AND t.updated_at >= $2 AND t.updated_at < $3
       GROUP BY p.full_name ORDER BY COUNT(*) DESC LIMIT 5`,
      [orgId, from, to],
    ),
    dbQuery<Record<string, unknown>>(
      `SELECT
         COUNT(*) FILTER (WHERE created_at >= $2 AND created_at < $3)::text AS opened,
         COUNT(*) FILTER (WHERE status IN ('resolved','closed') AND updated_at >= $2 AND updated_at < $3)::text AS resolved
       FROM issues WHERE organization_id = $1`,
      [orgId, from, to],
    ),
    // Active epics carrying overdue work — the closest thing to a risk signal
    // the schema supports without inventing a health score.
    dbQuery<Record<string, unknown>>(
      `SELECT e.id, e.title, tm.slug AS team_slug, COUNT(t.id)::text AS overdue
       FROM epics e
       JOIN teams tm ON tm.id = e.team_id
       JOIN tasks t ON t.epic_id = e.id AND t.status <> 'done' AND t.due_date < CURRENT_DATE
       WHERE e.organization_id = $1 AND e.status = 'active'
       GROUP BY e.id, e.title, tm.slug ORDER BY COUNT(t.id) DESC LIMIT 5`,
      [orgId],
    ),
    dbQuery<Record<string, unknown>>(
      `SELECT t.id, t.task_key, t.title, t.due_date, tm.slug AS team_slug
       FROM tasks t JOIN teams tm ON tm.id = t.team_id
       WHERE t.organization_id = $1 AND t.status <> 'done' AND t.due_date < CURRENT_DATE
       ORDER BY t.due_date LIMIT 5`,
      [orgId],
    ),
  ]);

  const t = throughput[0] ?? {};
  const toBars = (rows: Record<string, unknown>[], key: string): BarInput[] =>
    rows.map(r => ({ label: (r[key] as string) ?? "Unassigned", value: Number(r.c ?? 0) }));

  return {
    orgName,
    periodStart: from,
    periodEnd: periodKey(new Date(end.getTime() - 86_400_000)),
    completed: Number(t.completed ?? 0),
    created: Number(t.created ?? 0),
    points: Number(t.points ?? 0),
    previousCompleted: Number(t.prior ?? 0),
    statusMix: statusMix.map(r => ({ label: String(r.status ?? "").replace(/_/g, " "), value: Number(r.c ?? 0) })),
    byTeam: toBars(byTeam, "name"),
    movers: toBars(movers, "name"),
    atRisk: atRisk.map(r => ({
      title: (r.title as string) ?? "Untitled epic",
      href: appUrl(`/teams/${r.team_slug ?? ""}/epics/${r.id}`),
      note: `${r.overdue} overdue ${Number(r.overdue) === 1 ? "task" : "tasks"}`,
    })),
    slipping: slipping.map(r => toListItem(r, `Due ${String(r.due_date).slice(0, 10)}`)),
    issues: {
      opened: Number(issues[0]?.opened ?? 0),
      resolved: Number(issues[0]?.resolved ?? 0),
    },
  };
}
