/**
 * The bridge between "something happened in the app" and "an email goes out".
 *
 * Everything funnels through queueEventEmails, which is called from notify() —
 * the single place the app records an in-app notification. That coupling is
 * deliberate: any notification the product adds later is emailable the moment
 * it appears in the catalog, with no second integration to remember.
 */
import { dbOne } from "@/lib/db/query";
import {
  claimDueEmails, enqueueEmails, getRecipients, markEmailFailed, markEmailsDone,
  type EnqueueInput, type OutboxRow,
} from "@/lib/db/email.db.service";
import { resolveMode } from "./events";
import { renderEvent, type EventPayload } from "./templates";
import { isEmailConfigured, sendBatch, sendEmail } from "./transport";
import type { NotificationType } from "@/lib/types";

/** Rows sent per drain. Bounded so one invocation cannot run past its timeout. */
const DRAIN_LIMIT = 50;

export interface QueueEventInput {
  organizationId: string;
  actorId: string;
  type: NotificationType;
  /** Member ids to notify; the actor is expected to be filtered out already. */
  recipientIds: string[];
  /** Record details for the template, minus actor and workspace name. */
  payload: EventPayload;
}

/** Actor and workspace names, resolved once per event rather than per recipient. */
async function resolveContext(orgId: string, actorId: string): Promise<{ actorName: string; orgName: string }> {
  const row = await dbOne<{ actor_name: string | null; org_name: string | null }>(
    `SELECT p.full_name AS actor_name, o.name AS org_name
     FROM organizations o LEFT JOIN profiles p ON p.id = $2
     WHERE o.id = $1`,
    [orgId, actorId],
  );
  return { actorName: row?.actor_name ?? "Someone", orgName: row?.org_name ?? "Pulse" };
}

/**
 * Queues one event for every recipient who wants it, honouring each member's
 * delivery mode. Never throws: an email failure must not roll back the mutation
 * that triggered it, and the notification is already safe in-app.
 * @param {QueueEventInput} input - Event, recipients and template payload
 * @returns {Promise<number>} Messages queued
 */
export async function queueEventEmails(input: QueueEventInput): Promise<number> {
  if (!isEmailConfigured() || !input.recipientIds.length) return 0;

  try {
    const [recipients, context] = await Promise.all([
      getRecipients(input.organizationId, input.recipientIds),
      resolveContext(input.organizationId, input.actorId),
    ]);

    const items: EnqueueInput[] = [];
    for (const recipient of recipients) {
      const mode = resolveMode(recipient.preferences, input.type);
      if (mode === "off") continue;
      items.push({
        organizationId: input.organizationId,
        userId: recipient.userId,
        email: recipient.email,
        kind: input.type,
        mode,
        payload: { ...input.payload, ...context, recipientName: recipient.name } satisfies EventPayload,
      });
    }

    const queued = await enqueueEmails(items);
    if (items.some(i => i.mode === "instant")) scheduleDrain();
    return queued;
  } catch (err) {
    console.error("[email] enqueue failed:", err instanceof Error ? err.message : err);
    return 0;
  }
}

/**
 * Asks the runtime to drain the outbox once this response has been sent, so an
 * instant email lands in seconds instead of waiting for the next cron minute.
 * The scheduled drain remains the guarantee; this is only a latency win, so a
 * runtime without `after()` support degrades silently.
 */
function scheduleDrain(): void {
  void import("next/server")
    .then(({ after }) => after(() => drainOutbox().catch(() => {})))
    .catch(() => {});
}

export interface DrainResult {
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
}

/**
 * Sends claimed instant mail. Safe to run concurrently — claims are leased with
 * SKIP LOCKED, so two drains never pick up the same row.
 * @param {number} [limit] - Maximum messages this pass may send
 * @returns {Promise<DrainResult>} Counts for the caller to log
 */
export async function drainOutbox(limit = DRAIN_LIMIT): Promise<DrainResult> {
  const result: DrainResult = { claimed: 0, sent: 0, failed: 0, skipped: 0 };
  if (!isEmailConfigured()) return result;

  const rows = await claimDueEmails(limit);
  result.claimed = rows.length;
  if (!rows.length) return result;

  const sent: string[] = [];
  const skipped: string[] = [];

  const outcomes = await sendBatch(rows, async (row: OutboxRow) => {
    const message = renderEvent(row.kind as NotificationType, row.payload as EventPayload);
    return sendEmail({ to: row.email, ...message });
  });

  for (const [row, outcome] of outcomes) {
    if (outcome.ok) sent.push(row.id);
    else if (outcome.skipped) skipped.push(row.id);
    else await markEmailFailed(row.id, row.attempts, outcome.error ?? "send failed");
  }

  await Promise.all([
    markEmailsDone(sent, "sent"),
    markEmailsDone(skipped, "skipped"),
  ]);

  result.sent = sent.length;
  result.skipped = skipped.length;
  result.failed = rows.length - sent.length - skipped.length;
  return result;
}
