/**
 * Representative content for every template, used by the "send me a test" button
 * in settings and by the template tests. Keeping one sample set means a template
 * cannot be added without something that exercises it.
 */
import { EVENT_CATALOG, type EmailKind } from "./events";
import {
  renderDailyDigest, renderWeeklyDigest, renderEvent,
  type EventPayload, type RenderedEmail,
} from "./templates";
import type { NotificationType } from "@/lib/types";

const TODAY = () => new Date().toISOString().slice(0, 10);

function sampleEvent(type: NotificationType, recipientName: string, orgName: string): EventPayload {
  const base: EventPayload = {
    actorName: "Sara Malik",
    recipientName,
    orgName,
    taskId: "00000000-0000-0000-0000-000000000000",
    taskKey: "PM-142",
    taskTitle: "Checkout fails on expired session",
    teamSlug: "platform",
    status: "in_progress",
    dueDate: TODAY(),
    ownerName: recipientName,
  };

  switch (type) {
    case "assigned":
      return { ...base, body: "assigned PM-142 to you" };
    case "mentioned":
      return { ...base, body: "mentioned you in PM-142", excerpt: "Can you take a look before the release? The repro is in the last comment — happens only when the session expires mid-checkout." };
    case "commented":
      return { ...base, body: "commented on PM-142", excerpt: "Reproduced on staging. Adding the fix to this sprint." };
    case "status_changed":
      return { ...base, status: "done", body: "moved PM-142 to done" };
    case "linked":
      return { ...base, body: "linked PM-142 to PM-98" };
    default:
      return {
        ...base,
        eventTitle: "Sprint review",
        startsAt: new Date(Date.now() + 3_600_000).toISOString(),
        location: "Meeting room 2",
        meetLink: "https://meet.google.com/abc-defg-hij",
        body: "invited you to Sprint review",
      };
  }
}

/**
 * Renders any template with sample content.
 * @param {EmailKind} kind - Template to render
 * @param {string} recipientName - Name to greet
 * @param {string} orgName - Workspace name
 * @returns {RenderedEmail} Rendered sample
 */
export function renderSample(kind: EmailKind, recipientName: string, orgName: string): RenderedEmail {
  if (kind === "daily_digest") {
    return renderDailyDigest({
      recipientName, orgName, date: TODAY(),
      overdue: [{ taskKey: "PM-118", title: "Retry failed webhook deliveries", href: "#", note: "Due 3 days ago" }],
      dueToday: [{ taskKey: "PM-142", title: "Checkout fails on expired session", href: "#", note: "Due today" }],
      upNext: [{ taskKey: "PM-155", title: "Add rate limiting to the public API", href: "#", note: "Due Fri" }],
      activity: [{ label: "PM-131 · Invoice export", detail: "Sara Malik commented on PM-131", href: "#" }],
      meetings: [{ title: "Sprint review", href: "#", note: "10:00 UTC" }],
      counts: { assigned: 12, overdue: 1, dueToday: 1, inProgress: 4 },
    });
  }

  if (kind === "weekly_digest") {
    return renderWeeklyDigest({
      recipientName, orgName,
      periodStart: TODAY(), periodEnd: TODAY(),
      completed: 34, created: 28, points: 89, previousCompleted: 27,
      statusMix: [{ label: "in progress", value: 14 }, { label: "todo", value: 22 }, { label: "backlog", value: 47 }],
      byTeam: [{ label: "Platform", value: 16 }, { label: "Growth", value: 11 }, { label: "Mobile", value: 7 }],
      movers: [{ label: "Sara Malik", value: 9 }, { label: "Dan Osei", value: 8 }, { label: "Priya Rao", value: 6 }],
      atRisk: [{ title: "Billing revamp", href: "#", note: "3 overdue tasks" }],
      slipping: [{ taskKey: "PM-118", title: "Retry failed webhook deliveries", href: "#", note: "Due 3 days ago" }],
      issues: { opened: 9, resolved: 12 },
    });
  }

  return renderEvent(kind, sampleEvent(kind, recipientName, orgName));
}

/** Kinds the test-send button offers, in catalog order. */
export const SAMPLE_KINDS: readonly EmailKind[] = [
  ...EVENT_CATALOG.map(e => e.type),
  "daily_digest",
  "weekly_digest",
] as const;
