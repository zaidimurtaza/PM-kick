/**
 * Date maths for the digests, kept free of DB imports so the window boundaries
 * — the part most likely to be quietly wrong — are directly unit-testable.
 *
 * Everything is UTC. A digest's period key is what makes a send idempotent, so
 * it must not shift with the server's local timezone.
 */

/** YYYY-MM-DD in UTC — the period key used for digest de-duplication. */
export function periodKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * The Monday-to-Sunday week that just ended, relative to `now`.
 * `end` is exclusive: it is the Monday the week rolled over on.
 * @param {Date} now - Clock
 * @returns {{start: Date, end: Date}} Half-open UTC range [start, end)
 */
export function lastWeekRange(now: Date): { start: Date; end: Date } {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  // Rewind to the most recent Monday (getUTCDay is 0 for Sunday), then take the
  // seven days before it.
  const daysSinceMonday = (end.getUTCDay() + 6) % 7;
  end.setUTCDate(end.getUTCDate() - daysSinceMonday);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 7);
  return { start, end };
}
