import { NextResponse } from "next/server";
import {
  getCycleTimes, getPortfolioHealthSummary, getSprintItems, getSprints,
  getStatusEvents, getStory, getTeams,
} from "@/lib/store";
import { canAccess } from "@/lib/rbac";
import { assertTeamAccess, forbidden, requireUuid, withAuth } from "@/lib/api";
import type { CurrentUser, Sprint, StoryStatus } from "@/lib/types";

/** One status transition as recorded in `task_status_events`. */
type StatusEvent = Awaited<ReturnType<typeof getStatusEvents>>[number];

/** A task's known state after folding the event log forward. */
interface TaskState {
  status: StoryStatus;
  points: number;
}

const DAY_MS = 86_400_000;
const CFD_WINDOW_DAYS = 30;
const VELOCITY_SPRINTS = 8;
/** Guard against a mis-dated sprint asking us to materialise years of days. */
const MAX_SERIES_DAYS = 180;

// ---------------------------------------------------------------------------
// Date helpers — everything is bucketed on UTC calendar days so that a plain
// DATE column (sprint start/end) and a TIMESTAMPTZ (event time) land on the
// same axis.
// ---------------------------------------------------------------------------

/**
 * Calendar day of a timestamp, in UTC.
 * @param {string|Date} value - Timestamp
 * @returns {string} YYYY-MM-DD
 */
function isoDay(value: string | Date): string {
  return new Date(value).toISOString().slice(0, 10);
}

/**
 * Last instant of a UTC calendar day, as epoch millis.
 * @param {string} day - YYYY-MM-DD
 * @returns {number} Epoch millis
 */
function endOfDay(day: string): number {
  return Date.parse(`${day}T23:59:59.999Z`);
}

/**
 * Inclusive list of UTC day keys. Returns [] when the range is inverted, and is
 * trimmed to its most recent MAX_SERIES_DAYS entries.
 * @param {string} from - YYYY-MM-DD
 * @param {string} to - YYYY-MM-DD
 * @returns {string[]} Day keys ascending
 */
function dayRange(from: string, to: string): string[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return [];
  const days: string[] = [];
  for (let t = start; t <= end; t += DAY_MS) days.push(new Date(t).toISOString().slice(0, 10));
  return days.length > MAX_SERIES_DAYS ? days.slice(days.length - MAX_SERIES_DAYS) : days;
}

// ---------------------------------------------------------------------------
// Event replay
// ---------------------------------------------------------------------------

/**
 * Folds a time-ordered event log forward, calling `project` once per requested
 * day with the state of every task as of the end of that day. Single pass over
 * the events, so cost is O(events + days) rather than O(events * days).
 * @template T
 * @param {StatusEvent[]} events - Ascending by created_at
 * @param {string[]} days - UTC day keys, ascending
 * @param {(state: Map<string, TaskState>) => T} project - Reads the day's snapshot
 * @returns {T[]} One projection per day
 */
function replayByDay<T>(
  events: StatusEvent[],
  days: string[],
  project: (state: Map<string, TaskState>) => T,
): T[] {
  const state = new Map<string, TaskState>();
  let cursor = 0;
  return days.map(day => {
    const cutoff = endOfDay(day);
    while (cursor < events.length) {
      const event = events[cursor];
      if (!event || new Date(event.created_at).getTime() > cutoff) break;
      state.set(event.task_id, { status: event.to_status as StoryStatus, points: Number(event.points) });
      cursor += 1;
    }
    return project(state);
  });
}

/**
 * Whether the log holds enough to draw a time series.
 *
 * Migration 007 seeded exactly one creation event per pre-existing task, and
 * that seed carries the status the task holds *today*. Replaying seeds alone
 * therefore paints today's snapshot across every day of the chart — which is
 * the fabrication this endpoint exists to remove. So a series is only honest
 * once the log contains at least one real transition (`from_status` set), which
 * only the live write path produces.
 * @param {StatusEvent[]} events - Scoped event log
 * @returns {{usable: boolean, startsAt: string|null, transitions: number}} Verdict
 */
function historyQuality(events: StatusEvent[]) {
  const transitions = events.filter(e => e.from_status !== null);
  const first = events[0];
  return {
    usable: transitions.length > 0,
    startsAt: first ? isoDay(first.created_at) : null,
    transitions: transitions.length,
  };
}

// ---------------------------------------------------------------------------
// Scoping
// ---------------------------------------------------------------------------

/**
 * Resolves which teams this request may read.
 *
 * `null` means "every team in the org". An explicit `teamId` is checked with
 * `assertTeamAccess`, so a team lead cannot read a neighbouring team's metrics
 * by guessing an id; engineers (`reports: own_team_only`) are always pinned to
 * their own memberships.
 * @param {CurrentUser} user - Session user
 * @param {URL} url - Request URL
 * @returns {{teamIds: string[]|null, teamId: string|null}} Scope
 * @throws {ApiError} 400 on a malformed id, 403 when not a member
 */
function resolveScope(user: CurrentUser, url: URL): { teamIds: string[] | null; teamId: string | null } {
  const raw = url.searchParams.get("teamId");
  if (raw) {
    const teamId = requireUuid(raw, "teamId");
    assertTeamAccess(user, teamId);
    return { teamIds: [teamId], teamId };
  }
  if (user.role === "engineer") return { teamIds: user.teamIds ?? [], teamId: null };
  return { teamIds: null, teamId: null };
}

/**
 * Loads the status log for the scope, merged back into time order.
 * @param {string} orgId - Tenant
 * @param {string[]|null} teamIds - Teams, or null for the whole org
 * @returns {Promise<StatusEvent[]>} Events ascending by created_at
 */
async function loadEvents(orgId: string, teamIds: string[] | null): Promise<StatusEvent[]> {
  if (teamIds === null) return getStatusEvents(orgId, {});
  if (teamIds.length === 0) return [];
  if (teamIds.length === 1) return getStatusEvents(orgId, { teamId: teamIds[0] });
  const batches = await Promise.all(teamIds.map(teamId => getStatusEvents(orgId, { teamId })));
  return batches.flat().sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
}

/**
 * Loads measured cycle times for the scope.
 * @param {string} orgId - Tenant
 * @param {string[]|null} teamIds - Teams, or null for the whole org
 */
async function loadCycleTimes(orgId: string, teamIds: string[] | null) {
  if (teamIds === null) return getCycleTimes(orgId);
  if (teamIds.length === 0) return [];
  const batches = await Promise.all(teamIds.map(teamId => getCycleTimes(orgId, teamId)));
  return batches.flat();
}

// ---------------------------------------------------------------------------
// Charts
// ---------------------------------------------------------------------------

/**
 * Story points delivered per sprint, from `sprint_items` (kept in sync by every
 * task move, so it is authoritative).
 * @param {Sprint[]} sprints - Scoped sprints, ascending by start date
 * @returns {Promise<{sprint: string, startDate: string, points: number}[]>} Series
 */
async function buildVelocity(sprints: Sprint[]) {
  const recent = sprints.slice(-VELOCITY_SPRINTS);
  return Promise.all(recent.map(async sprint => {
    const items = await getSprintItems(sprint.id);
    const done = items.filter(item => item.status === "done");
    const points = (await Promise.all(done.map(async item => {
      const story = await getStory(item.storyId);
      return story?.points ?? 0;
    }))).reduce((acc, p) => acc + p, 0);
    return { sprint: sprint.name, startDate: sprint.startDate, points };
  }));
}

/**
 * Real burndown: the points still open at the end of each elapsed sprint day,
 * replayed from the status log. Days after today carry `remaining: null` so the
 * chart cannot imply work that has not happened yet.
 *
 * The ideal line runs from the sprint's full scope down to zero across the whole
 * sprint, so scope added mid-sprint legitimately shows as actual above ideal.
 * @param {Sprint} sprint - Sprint to chart
 * @param {StatusEvent[]} events - Scoped log, ascending
 * @param {string} today - UTC day key
 */
async function buildBurndown(sprint: Sprint, events: StatusEvent[], today: string) {
  const sprintTaskIds = new Set<string>();
  for (const event of events) if (event.sprint_id === sprint.id) sprintTaskIds.add(event.task_id);
  for (const item of await getSprintItems(sprint.id)) sprintTaskIds.add(item.storyId);

  const latestPoints = new Map<string, number>();
  for (const event of events) {
    if (sprintTaskIds.has(event.task_id)) latestPoints.set(event.task_id, Number(event.points));
  }
  const totalPoints = [...latestPoints.values()].reduce((acc, p) => acc + p, 0);

  const allDays = dayRange(sprint.startDate, sprint.endDate);
  const elapsed = allDays.filter(day => day <= today);
  const remainingByDay = replayByDay(events, elapsed, state => {
    let remaining = 0;
    for (const [taskId, task] of state) {
      if (sprintTaskIds.has(taskId) && task.status !== "done") remaining += task.points;
    }
    return remaining;
  });

  const span = Math.max(1, allDays.length - 1);
  const days = allDays.map((date, index) => ({
    date,
    day: index,
    ideal: Math.round((totalPoints * (span - index)) / span),
    remaining: index < remainingByDay.length ? remainingByDay[index] ?? null : null,
  }));

  const windowEnd = elapsed[elapsed.length - 1] ?? sprint.startDate;
  const moved = events.filter(event =>
    sprintTaskIds.has(event.task_id)
    && event.from_status !== null
    && isoDay(event.created_at) >= sprint.startDate
    && isoDay(event.created_at) <= windowEnd,
  );
  const quality = historyQuality(events);

  let reason: string | null = null;
  if (elapsed.length === 0) {
    reason = `${sprint.name} starts on ${sprint.startDate} — nothing has been recorded yet.`;
  } else if (moved.length === 0) {
    reason = quality.startsAt
      ? `No status change has been recorded on this sprint's tasks since ${sprint.startDate}. Status history for this workspace begins ${quality.startsAt}; before that only task-creation records exist, which cannot be replayed into a burndown.`
      : "No status history has been recorded for this sprint's tasks yet.";
  }

  return {
    sprint: {
      id: sprint.id,
      name: sprint.name,
      team: sprint.team,
      startDate: sprint.startDate,
      endDate: sprint.endDate,
      status: sprint.status,
    },
    totalPoints,
    days: reason ? [] : days,
    movesRecorded: moved.length,
    insufficientHistory: reason !== null,
    historyStartsAt: quality.startsAt,
    reason,
  };
}

/**
 * Real cumulative flow: the number of tasks sitting in each status at the end of
 * each day, replayed from the log over the trailing window.
 * @param {StatusEvent[]} events - Scoped log, ascending
 * @param {string} today - UTC day key
 */
function buildCfd(events: StatusEvent[], today: string) {
  const quality = historyQuality(events);
  const windowStartMs = Date.parse(`${today}T00:00:00Z`) - (CFD_WINDOW_DAYS - 1) * DAY_MS;
  const windowStart = new Date(windowStartMs).toISOString().slice(0, 10);
  const from = quality.startsAt && quality.startsAt > windowStart ? quality.startsAt : windowStart;
  const days = dayRange(from, today);

  const reason = !quality.usable
    ? (quality.startsAt
      ? `Status history begins ${quality.startsAt} and so far contains only task-creation records. Replaying those would redraw today's snapshot on every day of the chart, so no flow series is shown.`
      : "No status history has been recorded for this scope yet.")
    : days.length < 2
      ? "Less than two days of status history — a flow chart needs at least two points."
      : null;

  const series = reason ? [] : replayByDay(events, days, state => {
    const counts = { backlog: 0, todo: 0, in_progress: 0, done: 0 };
    for (const task of state.values()) counts[task.status] += 1;
    return counts;
  }).map((counts, index) => ({ date: days[index] ?? "", ...counts }));

  return {
    days: series,
    insufficientHistory: reason !== null,
    historyStartsAt: quality.startsAt,
    reason,
  };
}

/**
 * Nearest-rank percentile over an ascending array.
 * @param {number[]} sorted - Ascending values
 * @param {number} p - Fraction in (0, 1]
 * @returns {number|null} Value, or null when empty
 */
function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil(p * sorted.length)));
  return sorted[rank - 1] ?? null;
}

/**
 * Real cycle time: measured elapsed days from a task's first `in_progress` event
 * to its first `done` event, reported as a distribution (p50/p85 plus the
 * individual tasks) rather than an average per lane.
 * @param {string} orgId - Tenant
 * @param {string[]|null} teamIds - Scope
 * @param {StatusEvent[]} events - Scoped log, used only for the history date
 */
async function buildCycleTime(orgId: string, teamIds: string[] | null, events: StatusEvent[]) {
  const rows = await loadCycleTimes(orgId, teamIds);
  const tasks = rows.map(row => ({
    taskId: row.task_id,
    title: row.title,
    points: Number(row.points) || 0,
    cycleDays: Math.round(Number(row.cycle_days) * 10) / 10,
    startedAt: isoDay(row.started_at),
    doneAt: isoDay(row.done_at),
  })).filter(task => Number.isFinite(task.cycleDays));

  const sorted = tasks.map(t => t.cycleDays).sort((a, b) => a - b);
  const quality = historyQuality(events);
  const reason = tasks.length === 0
    ? (quality.startsAt
      ? `No task has both an in-progress and a done event on record yet. Cycle time is measured from live status changes only, and history begins ${quality.startsAt}.`
      : "No status history has been recorded for this scope yet.")
    : null;

  return {
    tasks: reason ? [] : tasks,
    sampleSize: tasks.length,
    p50: percentile(sorted, 0.5),
    p85: percentile(sorted, 0.85),
    fastest: sorted[0] ?? null,
    slowest: sorted[sorted.length - 1] ?? null,
    insufficientHistory: reason !== null,
    historyStartsAt: quality.startsAt,
    reason,
  };
}

/**
 * Reporting series for the Reports page.
 *
 * Every time series here is replayed from `task_status_events`; nothing is
 * interpolated or back-projected from today's counts. Where the log cannot
 * support a chart the block comes back with `insufficientHistory: true` and the
 * date history begins, and the UI renders that instead of a line.
 *
 * Query: `?teamId=<uuid>` narrows every chart to one team.
 * @param {Request} request - Incoming request
 * @returns {Promise<Response>} JSON report payload
 */
export async function GET(request: Request) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "reports")) throw forbidden();

    const url = new URL(request.url);
    const { teamIds, teamId } = resolveScope(user, url);
    const orgId = user.tenantId;
    const today = isoDay(new Date());

    const [allTeams, allSprints, events, healthSummary] = await Promise.all([
      getTeams(orgId),
      getSprints(orgId),
      loadEvents(orgId, teamIds),
      getPortfolioHealthSummary(orgId),
    ]);

    const visibleTeams = (user.orgRole === "org_admin" ? allTeams : allTeams.filter(t => user.teamIds.includes(t.id)))
      .map(t => ({ id: t.id, name: t.name }));

    // getSprints returns newest-first; charts read left-to-right in time.
    const sprints = allSprints
      .filter(sprint => teamIds === null || teamIds.includes(sprint.teamId))
      .slice()
      .sort((a, b) => a.startDate.localeCompare(b.startDate));

    // Prefer the sprint the team is actually running; otherwise the most recent
    // one that has started, so a future sprint never claims to be "current".
    const currentSprint = sprints.filter(s => s.status === "active").pop()
      ?? sprints.filter(s => s.startDate <= today).pop()
      ?? sprints[sprints.length - 1]
      ?? null;

    const [velocity, burndown, cycleTime] = await Promise.all([
      buildVelocity(sprints),
      currentSprint ? buildBurndown(currentSprint, events, today) : Promise.resolve(null),
      buildCycleTime(orgId, teamIds, events),
    ]);

    return NextResponse.json({
      scope: { teamId, teams: visibleTeams },
      velocity,
      burndown: burndown ?? {
        sprint: null,
        totalPoints: 0,
        days: [],
        movesRecorded: 0,
        insufficientHistory: true,
        historyStartsAt: historyQuality(events).startsAt,
        reason: "No sprint exists in this scope yet.",
      },
      cfd: buildCfd(events, today),
      cycleTime,
      healthSummary,
    });
  });
}
