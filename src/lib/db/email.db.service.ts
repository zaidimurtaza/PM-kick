import { dbOne, dbQuery, type DbExecutor } from "./query";
import { normalizePreferences, type EmailPreferences } from "@/lib/email/events";

/**
 * Storage for email preferences, the outbox and digest bookkeeping.
 * Rendering and sending live in src/lib/email; this file only moves rows.
 */

/** Stop retrying after this many attempts and park the row as failed. */
const MAX_ATTEMPTS = 5;

export interface Recipient {
  userId: string;
  email: string;
  name: string;
  preferences: EmailPreferences;
}

export interface OutboxRow {
  id: string;
  organizationId: string;
  userId: string;
  email: string;
  kind: string;
  mode: "instant" | "daily";
  payload: Record<string, unknown>;
  attempts: number;
}

function mapOutbox(r: Record<string, unknown>): OutboxRow {
  return {
    id: r.id as string,
    organizationId: r.organization_id as string,
    userId: r.user_id as string,
    email: r.email as string,
    kind: r.kind as string,
    mode: r.mode as "instant" | "daily",
    payload: (r.payload ?? {}) as Record<string, unknown>,
    attempts: Number(r.attempts ?? 0),
  };
}

// ---------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------

/**
 * One member's effective preferences. A missing row means defaults, so this
 * never needs a backfill after the migration.
 * @param {string} orgId - Organization id
 * @param {string} userId - Member id
 * @returns {Promise<EmailPreferences>} Complete preferences
 */
export async function getPreferences(orgId: string, userId: string): Promise<EmailPreferences> {
  const row = await dbOne<{ preferences: unknown }>(
    "SELECT preferences FROM notification_preferences WHERE organization_id = $1 AND user_id = $2",
    [orgId, userId],
  );
  return normalizePreferences(row?.preferences);
}

/**
 * Replaces a member's preferences. Normalised before write so the stored blob
 * is always complete and valid.
 * @param {string} orgId - Organization id
 * @param {string} userId - Member id
 * @param {EmailPreferences} preferences - Preferences to persist
 * @returns {Promise<EmailPreferences>} Stored preferences
 */
export async function savePreferences(orgId: string, userId: string, preferences: EmailPreferences): Promise<EmailPreferences> {
  const normalized = normalizePreferences(preferences);
  await dbQuery(
    `INSERT INTO notification_preferences (organization_id, user_id, preferences)
     VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (organization_id, user_id)
     DO UPDATE SET preferences = EXCLUDED.preferences, updated_at = NOW()`,
    [orgId, userId, JSON.stringify(normalized)],
  );
  return normalized;
}

/**
 * Resolves addresses, names and preferences for a set of members in one round
 * trip. Members without a preferences row come back on catalog defaults.
 * @param {string} orgId - Organization id
 * @param {string[]} userIds - Member ids
 * @returns {Promise<Recipient[]>} Recipients, membership-validated
 */
export async function getRecipients(orgId: string, userIds: string[]): Promise<Recipient[]> {
  if (!userIds.length) return [];
  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT p.id, p.email, p.full_name, np.preferences
     FROM organization_members m
     JOIN profiles p ON p.id = m.user_id
     LEFT JOIN notification_preferences np
       ON np.user_id = p.id AND np.organization_id = m.organization_id
     WHERE m.organization_id = $1 AND m.user_id = ANY($2::uuid[]) AND p.email <> ''`,
    [orgId, [...new Set(userIds)]],
  );
  return rows.map(r => ({
    userId: r.id as string,
    email: r.email as string,
    name: (r.full_name as string) ?? "",
    preferences: normalizePreferences(r.preferences),
  }));
}

/**
 * Every member of every workspace, for the scheduled digests.
 * @returns {Promise<(Recipient & { organizationId: string; orgName: string })[]>} Members with workspace context
 */
export async function getAllDigestRecipients(): Promise<(Recipient & { organizationId: string; orgName: string })[]> {
  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT m.organization_id, o.name AS org_name, p.id, p.email, p.full_name, np.preferences
     FROM organization_members m
     JOIN organizations o ON o.id = m.organization_id
     JOIN profiles p ON p.id = m.user_id
     LEFT JOIN notification_preferences np
       ON np.user_id = p.id AND np.organization_id = m.organization_id
     WHERE p.email <> ''
     ORDER BY m.organization_id`,
  );
  return rows.map(r => ({
    organizationId: r.organization_id as string,
    orgName: (r.org_name as string) ?? "Pulse",
    userId: r.id as string,
    email: r.email as string,
    name: (r.full_name as string) ?? "",
    preferences: normalizePreferences(r.preferences),
  }));
}

// ---------------------------------------------------------------------------
// Outbox
// ---------------------------------------------------------------------------

export interface EnqueueInput {
  organizationId: string;
  userId: string;
  email: string;
  kind: string;
  mode: "instant" | "daily";
  payload: Record<string, unknown>;
}

/**
 * Appends messages to the outbox in one statement. Accepts a transaction so an
 * enqueue can ride along with the mutation that caused it.
 * @param {EnqueueInput[]} items - Messages to queue
 * @param {DbExecutor} [tx] - Optional transaction client
 * @returns {Promise<number>} Rows queued
 */
export async function enqueueEmails(items: EnqueueInput[], tx?: DbExecutor): Promise<number> {
  if (!items.length) return 0;
  const rows = await dbQuery<{ id: string }>(
    `INSERT INTO email_outbox (organization_id, user_id, email, kind, mode, payload)
     SELECT * FROM UNNEST(
       $1::uuid[], $2::uuid[], $3::text[], $4::text[], $5::text[], $6::jsonb[]
     ) RETURNING id`,
    [
      items.map(i => i.organizationId),
      items.map(i => i.userId),
      items.map(i => i.email),
      items.map(i => i.kind),
      items.map(i => i.mode),
      items.map(i => JSON.stringify(i.payload)),
    ],
    tx,
  );
  return rows.length;
}

/**
 * Atomically claims due instant messages by extending their lease, so parallel
 * drains (cron plus an opportunistic post-response drain) never send the same
 * row twice. Backoff grows with each attempt.
 * @param {number} limit - Maximum rows to claim
 * @returns {Promise<OutboxRow[]>} Claimed rows
 */
export async function claimDueEmails(limit: number): Promise<OutboxRow[]> {
  const rows = await dbQuery<Record<string, unknown>>(
    `UPDATE email_outbox o
     SET attempts = o.attempts + 1,
         available_at = NOW() + (LEAST(o.attempts + 1, 6) * INTERVAL '2 minutes')
     WHERE o.id IN (
       SELECT id FROM email_outbox
       WHERE status = 'pending' AND mode = 'instant' AND available_at <= NOW()
       ORDER BY available_at
       LIMIT $1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING o.*`,
    [limit],
  );
  return rows.map(mapOutbox);
}

/**
 * Claims all pending deferred messages for one recipient, for the daily digest.
 * @param {string} orgId - Organization id
 * @param {string} userId - Member id
 * @returns {Promise<OutboxRow[]>} Claimed rows
 */
export async function claimDeferredEmails(orgId: string, userId: string): Promise<OutboxRow[]> {
  const rows = await dbQuery<Record<string, unknown>>(
    `UPDATE email_outbox o SET attempts = o.attempts + 1
     WHERE o.id IN (
       SELECT id FROM email_outbox
       WHERE status = 'pending' AND mode = 'daily'
         AND organization_id = $1 AND user_id = $2
       ORDER BY created_at
       LIMIT 200
       FOR UPDATE SKIP LOCKED
     )
     RETURNING o.*`,
    [orgId, userId],
  );
  return rows.map(mapOutbox);
}

/**
 * @param {string[]} ids - Outbox ids
 * @param {"sent"|"skipped"} status - Terminal status
 * @returns {Promise<void>}
 */
export async function markEmailsDone(ids: string[], status: "sent" | "skipped" = "sent"): Promise<void> {
  if (!ids.length) return;
  await dbQuery(
    "UPDATE email_outbox SET status = $2, sent_at = NOW(), last_error = NULL WHERE id = ANY($1::uuid[])",
    [ids, status],
  );
}

/**
 * Records a failed attempt. The row stays pending — and retries on its backoff
 * — until it runs out of attempts, then parks as failed for inspection.
 * @param {string} id - Outbox id
 * @param {number} attempts - Attempt count after the claim
 * @param {string} error - Provider error
 * @returns {Promise<void>}
 */
export async function markEmailFailed(id: string, attempts: number, error: string): Promise<void> {
  await dbQuery(
    `UPDATE email_outbox
     SET last_error = $2, status = CASE WHEN $3 >= $4 THEN 'failed' ELSE 'pending' END
     WHERE id = $1`,
    [id, error.slice(0, 500), attempts, MAX_ATTEMPTS],
  );
}

/** Returns pending/failed counts, for the cron response and debugging. */
export async function getOutboxStats(): Promise<Record<string, number>> {
  const rows = await dbQuery<{ status: string; c: string }>(
    "SELECT status, COUNT(*)::text AS c FROM email_outbox GROUP BY status",
  );
  return Object.fromEntries(rows.map(r => [r.status, Number(r.c)]));
}

// ---------------------------------------------------------------------------
// Digest bookkeeping
// ---------------------------------------------------------------------------

/**
 * Reserves one digest send. Returns false when this recipient already has a
 * digest for this period, which is what makes a re-run of the cron job safe.
 * @param {string} orgId - Organization id
 * @param {string} userId - Member id
 * @param {"daily"|"weekly"} cadence - Digest cadence
 * @param {string} period - Period key, as YYYY-MM-DD
 * @returns {Promise<boolean>} True when the caller owns this send
 */
export async function claimDigestRun(orgId: string, userId: string, cadence: "daily" | "weekly", period: string): Promise<boolean> {
  const row = await dbOne<{ id: string }>(
    `INSERT INTO email_digest_runs (organization_id, user_id, cadence, period)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (organization_id, user_id, cadence, period) DO NOTHING
     RETURNING id`,
    [orgId, userId, cadence, period],
  );
  return !!row;
}

/** Releases a reservation when the digest turned out to be empty or unsendable. */
export async function releaseDigestRun(orgId: string, userId: string, cadence: "daily" | "weekly", period: string): Promise<void> {
  await dbQuery(
    "DELETE FROM email_digest_runs WHERE organization_id = $1 AND user_id = $2 AND cadence = $3 AND period = $4",
    [orgId, userId, cadence, period],
  );
}
