/**
 * One renderer per email. Each returns `{ subject, html, text }` and is pure —
 * it takes a payload and gives back a message, with no DB or network access.
 * That is what makes every template previewable and unit-testable.
 */
import {
  T, shell, block, gap, paragraph, button, panel, recordCard, quote, stats, bars,
  list, divider, statusPill, keyChip, esc, humanize, toPlainText,
  type ListItem, type BarInput, type StatInput,
} from "./layout";
import { analyticsArt, agendaArt, mentionArt, calendarArt } from "./art";
import { appUrl } from "./transport";
import type { EmailKind } from "./events";
import type { NotificationType } from "@/lib/types";

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/**
 * Persisted payload for a queued event email. Every field is optional on
 * purpose: these blobs outlive deploys, and a template must still render
 * something sensible when a newer field is missing from an older row.
 */
export interface EventPayload {
  actorName?: string;
  recipientName?: string;
  orgName?: string;
  /** The in-app notification sentence, e.g. "assigned PM-142 to you". */
  body?: string;
  taskId?: string | null;
  taskKey?: string | null;
  taskTitle?: string | null;
  teamSlug?: string | null;
  status?: string | null;
  dueDate?: string | null;
  ownerName?: string | null;
  /** First lines of a comment, for mention/comment mail. */
  excerpt?: string | null;
  eventTitle?: string | null;
  startsAt?: string | null;
  location?: string | null;
  meetLink?: string | null;
}

// ---------------------------------------------------------------------------
// Links + formatting
// ---------------------------------------------------------------------------
const PREFERENCES_URL = () => appUrl("/settings/notifications");

function taskUrl(p: EventPayload): string {
  return p.teamSlug && p.taskId ? appUrl(`/teams/${p.teamSlug}/tasks/${p.taskId}`) : appUrl("/my-work");
}

/** "Mon 3 Mar" — short, unambiguous, no locale surprises in a mail client. */
export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

function formatTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${formatDate(date)}, ${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;
}

function firstName(name: string | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

/** Trims a comment to a quotable excerpt, stripping the @mention markup. */
export function excerptOf(body: string, max = 240): string {
  const plain = body
    .replace(/@\[([^\]]+)\]\(user:[^)]+\)/g, "@$1")
    .replace(/[*_`>#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain;
}

function finish(subject: string, html: string): RenderedEmail {
  return { subject, html, text: toPlainText(html) };
}

// ---------------------------------------------------------------------------
// Event emails
// ---------------------------------------------------------------------------
type EventRenderer = (p: EventPayload) => { subject: string; eyebrow: string; title: string; subtitle?: string; art?: string; blocks: string[] };

const RECORD_META = (p: EventPayload) => [
  { label: "Status", value: p.status ? humanize(p.status) : "" },
  { label: "Due", value: formatDate(p.dueDate) },
  { label: "Owner", value: p.ownerName ?? "" },
];

const EVENT_RENDERERS: Record<NotificationType, EventRenderer> = {
  assigned: p => ({
    subject: `${p.taskKey ?? "A task"} is yours — ${p.taskTitle ?? "new assignment"}`,
    eyebrow: "Assigned to you",
    title: "You picked up new work",
    subtitle: `${p.actorName ?? "Someone"} assigned this to you${p.orgName ? ` in ${p.orgName}` : ""}.`,
    blocks: [
      recordCard({ taskKey: p.taskKey, title: p.taskTitle ?? "Untitled task", href: taskUrl(p), status: p.status, meta: RECORD_META(p) }),
      button(taskUrl(p), "Open task"),
      gap(4),
    ],
  }),

  mentioned: p => ({
    subject: `${p.actorName ?? "Someone"} mentioned you in ${p.taskKey ?? "a comment"}`,
    eyebrow: "You were mentioned",
    title: `${firstName(p.actorName) || "Someone"} needs your eyes`,
    subtitle: p.taskKey ? `In ${p.taskKey}${p.taskTitle ? ` · ${p.taskTitle}` : ""}.` : undefined,
    art: mentionArt,
    blocks: [
      ...(p.excerpt ? [quote(p.excerpt, p.actorName ?? "Comment")] : []),
      button(taskUrl(p), "Reply in context"),
      gap(4),
    ],
  }),

  commented: p => ({
    subject: `New comment on ${p.taskKey ?? "work you watch"}`,
    eyebrow: "New comment",
    title: "There's a new comment",
    subtitle: `${p.actorName ?? "Someone"} commented on work you're watching.`,
    blocks: [
      recordCard({ taskKey: p.taskKey, title: p.taskTitle ?? "Untitled task", href: taskUrl(p), status: p.status }),
      ...(p.excerpt ? [quote(p.excerpt, p.actorName ?? "Comment")] : []),
      button(taskUrl(p), "Open thread"),
      gap(4),
    ],
  }),

  status_changed: p => ({
    subject: `${p.taskKey ?? "Work you watch"} moved to ${humanize(p.status ?? "a new status")}`,
    eyebrow: "Status changed",
    title: `Moved to ${humanize(p.status ?? "a new status")}`,
    subtitle: `${p.actorName ?? "Someone"} moved work you're watching.`,
    blocks: [
      recordCard({ taskKey: p.taskKey, title: p.taskTitle ?? "Untitled task", href: taskUrl(p), status: p.status, meta: RECORD_META(p) }),
      button(taskUrl(p), "Open task"),
      gap(4),
    ],
  }),

  linked: p => ({
    subject: `${p.taskKey ?? "Work you watch"} was linked`,
    eyebrow: "Records linked",
    title: "Two records were linked",
    subtitle: `${p.actorName ?? "Someone"} connected work you're watching.`,
    blocks: [
      recordCard({ taskKey: p.taskKey, title: p.taskTitle ?? "Untitled task", href: taskUrl(p), status: p.status }),
      ...(p.body ? [gap(6), paragraph(esc(p.body))] : []),
      button(taskUrl(p), "Open task"),
      gap(4),
    ],
  }),

  calendar_invite: p => ({
    subject: `Invitation: ${p.eventTitle ?? "a meeting"}${p.startsAt ? ` — ${formatDate(p.startsAt)}` : ""}`,
    eyebrow: "Meeting invitation",
    title: "You're on the invite",
    subtitle: `${p.actorName ?? "Someone"} added you to a meeting.`,
    art: calendarArt,
    blocks: [calendarBlock(p), meetingCta(p)],
  }),

  calendar_updated: p => ({
    subject: `Updated: ${p.eventTitle ?? "a meeting"}${p.startsAt ? ` — ${formatDate(p.startsAt)}` : ""}`,
    eyebrow: "Meeting updated",
    title: "A meeting changed",
    subtitle: `${p.actorName ?? "Someone"} edited an event you're on.`,
    art: calendarArt,
    blocks: [calendarBlock(p), meetingCta(p)],
  }),

  calendar_reminder: p => ({
    subject: `Starting soon: ${p.eventTitle ?? "your meeting"}`,
    eyebrow: "Starting soon",
    title: "Your meeting is coming up",
    subtitle: p.startsAt ? formatTime(p.startsAt) : undefined,
    art: calendarArt,
    blocks: [calendarBlock(p), meetingCta(p)],
  }),
};

function calendarBlock(p: EventPayload): string {
  return recordCard({
    title: p.eventTitle ?? "Untitled event",
    href: p.meetLink ?? appUrl("/calendar"),
    meta: [
      { label: "When", value: formatTime(p.startsAt) },
      { label: "Where", value: p.location ?? (p.meetLink ? "Google Meet" : "") },
      { label: "Organiser", value: p.actorName ?? "" },
    ],
  });
}

function meetingCta(p: EventPayload): string {
  return p.meetLink ? button(p.meetLink, "Join meeting") : button(appUrl("/calendar"), "Open calendar");
}

/**
 * Renders one event email.
 * @param {NotificationType} type - Event type
 * @param {EventPayload} payload - Denormalised snapshot captured at enqueue time
 * @returns {RenderedEmail} Subject + HTML + text
 */
export function renderEvent(type: NotificationType, payload: EventPayload): RenderedEmail {
  const render = EVENT_RENDERERS[type];
  // An unknown type can only come from a row written by a newer release. Fall
  // back to the notification's own sentence rather than dropping the mail.
  if (!render) {
    const html = shell({
      preheader: payload.body ?? "You have a new notification",
      eyebrow: "Notification",
      title: "You have an update",
      subtitle: payload.body ? `${payload.actorName ?? "Someone"} ${payload.body}` : undefined,
      blocks: [button(taskUrl(payload), "Open Pulse")],
      preferencesUrl: PREFERENCES_URL(),
      brand: payload.orgName,
    });
    return finish("You have a new notification", html);
  }

  const spec = render(payload);
  const html = shell({
    preheader: spec.subtitle ?? spec.subject,
    eyebrow: spec.eyebrow,
    title: spec.title,
    subtitle: spec.subtitle,
    art: spec.art,
    blocks: spec.blocks,
    footerNote: "You're receiving this because of your notification settings.",
    preferencesUrl: PREFERENCES_URL(),
    brand: payload.orgName,
  });
  return finish(spec.subject, html);
}

// ---------------------------------------------------------------------------
// Daily digest — "your day"
// ---------------------------------------------------------------------------
export interface DailyDigestData {
  recipientName: string;
  orgName: string;
  date: string;
  /** Assigned to the recipient and past due. */
  overdue: ListItem[];
  /** Assigned to the recipient and due today. */
  dueToday: ListItem[];
  /** Everything else open and assigned, nearest deadline first. */
  upNext: ListItem[];
  /** Deferred events rolled up since the last digest. */
  activity: { label: string; detail: string; href: string }[];
  /** Meetings on the recipient's calendar today. */
  meetings: ListItem[];
  counts: { assigned: number; overdue: number; dueToday: number; inProgress: number };
}

/** True when there is nothing worth interrupting the recipient about. */
export function isDailyDigestEmpty(d: DailyDigestData): boolean {
  return !d.overdue.length && !d.dueToday.length && !d.activity.length && !d.meetings.length;
}

/**
 * Renders the daily roundup.
 * @param {DailyDigestData} d - Precomputed per-recipient data
 * @returns {RenderedEmail} Subject + HTML + text
 */
export function renderDailyDigest(d: DailyDigestData): RenderedEmail {
  const headline = d.overdue.length
    ? `${d.overdue.length} overdue · ${d.dueToday.length} due today`
    : d.dueToday.length
      ? `${d.dueToday.length} due today`
      : "Nothing due today";

  const blocks = [
    stats([
      { label: "Assigned", value: d.counts.assigned },
      { label: "In progress", value: d.counts.inProgress },
      { label: "Due today", value: d.counts.dueToday },
      { label: "Overdue", value: d.counts.overdue },
    ] satisfies StatInput[]),
    list(d.overdue, d.overdue.length ? "Overdue" : undefined),
    list(d.dueToday, "Due today"),
    list(d.meetings, "On your calendar"),
    list(d.upNext, "Up next"),
    d.activity.length
      ? panel(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${d.activity.map((a, i) => `<tr><td style="padding:${i ? "10px" : "0"} 0 0 0;">
<a href="${esc(a.href)}" style="color:${T.ink}; font-size:13px; font-weight:bold; text-decoration:none;">${esc(a.label)}</a>
<div style="color:${T.soft}; font-size:12px; padding-top:3px;">${esc(a.detail)}</div></td></tr>`).join("")}</table>`,
        "Activity you missed",
      )
      : "",
    button(appUrl("/my-work"), "Open my work"),
    gap(4),
  ].filter(Boolean);

  const html = shell({
    preheader: headline,
    eyebrow: "Your day",
    title: `Good morning${d.recipientName ? `, ${firstName(d.recipientName)}` : ""}`,
    subtitle: `${formatDate(d.date)} · ${headline}`,
    art: agendaArt,
    blocks,
    footerNote: "Sent once each weekday morning.",
    preferencesUrl: PREFERENCES_URL(),
    brand: d.orgName,
  });
  return finish(`Your day — ${headline}`, html);
}

// ---------------------------------------------------------------------------
// Weekly digest — analytics
// ---------------------------------------------------------------------------
export interface WeeklyDigestData {
  recipientName: string;
  orgName: string;
  periodStart: string;
  periodEnd: string;
  /** Workspace throughput for the week just ended. */
  completed: number;
  created: number;
  points: number;
  /** Same figures for the previous week, for the delta line. */
  previousCompleted: number;
  /** Open work by status, workspace-wide. */
  statusMix: BarInput[];
  /** Completed per team. */
  byTeam: BarInput[];
  /** Who shipped most. */
  movers: BarInput[];
  /** Projects/epics whose health is not green. */
  atRisk: ListItem[];
  /** Work that slipped past its due date and is still open. */
  slipping: ListItem[];
  /** Issues opened vs resolved. */
  issues: { opened: number; resolved: number };
}

function deltaLabel(current: number, previous: number): string | null {
  if (!previous) return current ? "new" : null;
  const change = Math.round(((current - previous) / previous) * 100);
  if (!change) return "flat";
  return `${change > 0 ? "▲" : "▼"} ${Math.abs(change)}% vs last week`;
}

/**
 * Renders the Monday analytics roundup.
 * @param {WeeklyDigestData} d - Precomputed workspace analytics
 * @returns {RenderedEmail} Subject + HTML + text
 */
export function renderWeeklyDigest(d: WeeklyDigestData): RenderedEmail {
  const range = `${formatDate(d.periodStart)} – ${formatDate(d.periodEnd)}`;
  const net = d.created - d.completed;
  const flow = net > 0 ? `${net} more opened than closed` : net < 0 ? `${Math.abs(net)} net closed` : "opened and closed in balance";

  const blocks = [
    stats([
      { label: "Completed", value: d.completed, delta: deltaLabel(d.completed, d.previousCompleted) },
      { label: "Created", value: d.created },
      { label: "Points shipped", value: d.points },
      { label: "Issues open", value: d.issues.opened - d.issues.resolved },
    ] satisfies StatInput[]),
    gap(6),
    paragraph(`Across <strong style="color:${T.ink};">${esc(d.orgName)}</strong> this week: ${esc(flow)}.`),
    bars(d.byTeam, "Completed by team"),
    bars(d.statusMix, "Open work by status"),
    bars(d.movers, "Top movers"),
    list(d.atRisk, d.atRisk.length ? "Needs attention" : undefined),
    list(d.slipping, d.slipping.length ? "Past due and still open" : undefined),
    button(appUrl("/reports"), "Open reports"),
    gap(4),
  ].filter(Boolean);

  const html = shell({
    preheader: `${d.completed} completed · ${d.created} created · ${range}`,
    eyebrow: "Weekly review",
    title: "Your week in numbers",
    subtitle: range,
    art: analyticsArt,
    blocks,
    footerNote: "Sent every Monday morning.",
    preferencesUrl: PREFERENCES_URL(),
    brand: d.orgName,
  });
  return finish(`Weekly review — ${d.completed} completed, ${d.created} created`, html);
}

/** True when the week produced nothing worth mailing about. */
export function isWeeklyDigestEmpty(d: WeeklyDigestData): boolean {
  return !d.completed && !d.created && !d.atRisk.length && !d.slipping.length;
}

/** Every renderable email kind, for the preview route and tests. */
export const EMAIL_KINDS: readonly EmailKind[] = [
  ...(Object.keys(EVENT_RENDERERS) as NotificationType[]),
  "daily_digest",
  "weekly_digest",
] as const;

// Re-exported so callers building blocks (e.g. a preview) need one import.
export { keyChip, statusPill, block, divider };
