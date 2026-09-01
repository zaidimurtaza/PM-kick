import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getOutboxStats } from "@/lib/db/email.db.service";
import { drainOutbox } from "@/lib/email/dispatch";
import { runDailyDigests, runWeeklyDigests } from "@/lib/email/scheduler";
import { isEmailConfigured } from "@/lib/email/transport";

/**
 * The scheduler's only entry point, called by pg_cron through pg_net.
 * See the commented setup block at the end of migration 018.
 *
 *   ?job=drain   send queued instant mail        (every minute)
 *   ?job=daily   personal "your day" roundup     (weekday mornings)
 *   ?job=weekly  workspace analytics review      (Monday mornings)
 *
 * Authenticated with a shared secret rather than a user session, because the
 * caller is the database, not a person.
 */

// Digest runs fan out across every workspace; give them room beyond the default.
export const maxDuration = 300;

const JOBS = ["drain", "daily", "weekly"] as const;
type Job = (typeof JOBS)[number];

/** Constant-time comparison, so a wrong secret leaks nothing through timing. */
function secretMatches(provided: string | null): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    // An unset secret and a wrong one both have to return the same 401 — saying
    // which would tell an attacker the endpoint is unguarded. Distinguish them
    // in the server log instead, because otherwise a misconfigured deployment
    // is indistinguishable from a bad caller.
    console.error("[cron] CRON_SECRET is not set — every request to this route will 401");
    return false;
  }
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request): Promise<Response> {
  const header = request.headers.get("authorization") ?? "";
  if (!secretMatches(header.replace(/^Bearer\s+/i, "") || null)) {
    // `configured` distinguishes "this deployment has no CRON_SECRET" from
    // "your secret is wrong" — the two failures are otherwise identical and
    // cost real time to tell apart. It is safe to expose: when the variable is
    // unset the route rejects everyone, so admitting that gives a caller
    // nothing they could act on.
    return NextResponse.json(
      { error: "Unauthorized", configured: !!process.env.CRON_SECRET },
      { status: 401 },
    );
  }

  const job = new URL(request.url).searchParams.get("job") as Job | null;
  if (!job || !JOBS.includes(job)) {
    return NextResponse.json({ error: `job must be one of: ${JOBS.join(", ")}` }, { status: 400 });
  }

  if (!isEmailConfigured()) {
    // A 200 keeps the cron job's history clean while the transport is unset —
    // this is a configuration state, not a failure to page anyone about.
    return NextResponse.json({ job, skipped: "email transport not configured" });
  }

  const startedAt = Date.now();
  try {
    const result = job === "drain"
      ? await drainOutbox()
      : job === "daily"
        ? await runDailyDigests()
        : await runWeeklyDigests();

    return NextResponse.json({ job, ...result, ms: Date.now() - startedAt, outbox: await getOutboxStats() });
  } catch (err) {
    // Surfaced as a 500 so a failing job is visible in cron.job_run_details
    // instead of silently succeeding.
    console.error(`[cron:${job}]`, err);
    return NextResponse.json({ job, error: err instanceof Error ? err.message : "job failed" }, { status: 500 });
  }
}

/** GET mirrors POST so the job can be triggered from a browser or curl while testing. */
export const GET = POST;
