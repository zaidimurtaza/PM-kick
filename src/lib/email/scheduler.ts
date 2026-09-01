/**
 * The two scheduled jobs, driven by pg_cron via /api/cron/email.
 *
 * Both are idempotent. A digest send is reserved in email_digest_runs before it
 * is rendered, so a retried or manually re-fired cron cannot double-send; the
 * reservation is released if the send fails, which is what lets the next run
 * pick it up again.
 */
import {
  claimDeferredEmails, claimDigestRun, getAllDigestRecipients, markEmailsDone,
  releaseDigestRun,
} from "@/lib/db/email.db.service";
import { buildDailyDigest, buildWeeklyAnalytics, lastWeekRange, periodKey, type WeeklyAnalytics } from "./digest";
import {
  isDailyDigestEmpty, isWeeklyDigestEmpty, renderDailyDigest, renderWeeklyDigest,
  type EventPayload,
} from "./templates";
import { appUrl, isEmailConfigured, sendBatch, sendEmail } from "./transport";

export interface DigestResult {
  considered: number;
  sent: number;
  skipped: number;
  failed: number;
}

/** Turns a deferred outbox row into one line of "activity you missed". */
function activityLine(kind: string, payload: EventPayload) {
  const label = [payload.taskKey, payload.taskTitle].filter(Boolean).join(" · ")
    || payload.eventTitle
    || "Update";
  return {
    label,
    detail: `${payload.actorName ?? "Someone"} ${payload.body ?? kind.replace(/_/g, " ")}`,
    href: payload.teamSlug && payload.taskId
      ? appUrl(`/teams/${payload.teamSlug}/tasks/${payload.taskId}`)
      : appUrl("/my-work"),
  };
}

/**
 * Sends the personal daily roundup to every subscriber.
 * @param {Date} [now] - Clock, injected for tests
 * @returns {Promise<DigestResult>} Counts
 */
export async function runDailyDigests(now = new Date()): Promise<DigestResult> {
  const result: DigestResult = { considered: 0, sent: 0, skipped: 0, failed: 0 };
  if (!isEmailConfigured()) return result;

  const period = periodKey(now);
  const subscribers = (await getAllDigestRecipients()).filter(r => r.preferences.dailyDigest);
  result.considered = subscribers.length;

  const outcomes = await sendBatch(subscribers, async (subscriber) => {
    // Reserve first: two concurrent runs must not both build this digest.
    if (!await claimDigestRun(subscriber.organizationId, subscriber.userId, "daily", period)) {
      return { ok: false, skipped: true };
    }

    const deferred = await claimDeferredEmails(subscriber.organizationId, subscriber.userId);
    const data = await buildDailyDigest({
      organizationId: subscriber.organizationId,
      orgName: subscriber.orgName,
      userId: subscriber.userId,
      userName: subscriber.name,
      today: now,
      activity: deferred.map(row => activityLine(row.kind, row.payload as EventPayload)),
    });

    // Nothing to say. Release the reservation so a later run can try again, and
    // leave any deferred rows pending — they will ride the next digest.
    if (isDailyDigestEmpty(data)) {
      await releaseDigestRun(subscriber.organizationId, subscriber.userId, "daily", period);
      return { ok: false, skipped: true };
    }

    const message = renderDailyDigest(data);
    const outcome = await sendEmail({ to: subscriber.email, ...message });

    if (outcome.ok) await markEmailsDone(deferred.map(d => d.id), "sent");
    else await releaseDigestRun(subscriber.organizationId, subscriber.userId, "daily", period);
    return outcome;
  }, 4);

  for (const outcome of outcomes.values()) {
    if (outcome.ok) result.sent++;
    else if (outcome.skipped) result.skipped++;
    else result.failed++;
  }
  return result;
}

/**
 * Sends the weekly analytics review. Analytics are computed once per workspace
 * and shared by everyone in it — the expensive part must not scale with headcount.
 * @param {Date} [now] - Clock, injected for tests
 * @returns {Promise<DigestResult>} Counts
 */
export async function runWeeklyDigests(now = new Date()): Promise<DigestResult> {
  const result: DigestResult = { considered: 0, sent: 0, skipped: 0, failed: 0 };
  if (!isEmailConfigured()) return result;

  const period = periodKey(lastWeekRange(now).start);
  const subscribers = (await getAllDigestRecipients()).filter(r => r.preferences.weeklyDigest);
  result.considered = subscribers.length;

  const analyticsByOrg = new Map<string, WeeklyAnalytics | null>();
  async function analyticsFor(orgId: string, orgName: string): Promise<WeeklyAnalytics | null> {
    if (!analyticsByOrg.has(orgId)) {
      const analytics = await buildWeeklyAnalytics(orgId, orgName, now);
      analyticsByOrg.set(orgId, isWeeklyDigestEmpty({ ...analytics, recipientName: "" }) ? null : analytics);
    }
    return analyticsByOrg.get(orgId) ?? null;
  }

  // Workspaces are resolved serially so each one is computed exactly once, then
  // that workspace's members are mailed in parallel.
  const byOrg = new Map<string, typeof subscribers>();
  for (const subscriber of subscribers) {
    const list = byOrg.get(subscriber.organizationId) ?? [];
    list.push(subscriber);
    byOrg.set(subscriber.organizationId, list);
  }

  for (const [orgId, members] of byOrg) {
    const analytics = await analyticsFor(orgId, members[0]!.orgName);
    if (!analytics) {
      result.skipped += members.length;
      continue;
    }

    const outcomes = await sendBatch(members, async (member) => {
      if (!await claimDigestRun(orgId, member.userId, "weekly", period)) {
        return { ok: false, skipped: true };
      }
      const message = renderWeeklyDigest({ ...analytics, recipientName: member.name });
      const outcome = await sendEmail({ to: member.email, ...message });
      if (!outcome.ok) await releaseDigestRun(orgId, member.userId, "weekly", period);
      return outcome;
    }, 4);

    for (const outcome of outcomes.values()) {
      if (outcome.ok) result.sent++;
      else if (outcome.skipped) result.skipped++;
      else result.failed++;
    }
  }

  return result;
}
