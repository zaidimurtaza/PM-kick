/**
 * Calendar date helpers — always use the viewer's local timezone for grid placement.
 * Using `toISOString().slice(0, 10)` for day keys shifts events by a day west of UTC
 * (e.g. IST evening on the 27th can land on the 28th in the UI).
 */

/**
 * Returns YYYY-MM-DD for a Date in local time.
 * @param {Date} d - Instant
 * @returns {string} Local calendar date key
 */
export function localDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Local midnight for a date key or Date.
 * @param {Date | string} d - Date or YYYY-MM-DD
 * @returns {Date} Local midnight
 */
export function localMidnight(d: Date | string): Date {
  if (d instanceof Date) {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  }
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y!, m! - 1, day!, 0, 0, 0, 0);
}

/**
 * Parses a `datetime-local` value (YYYY-MM-DDTHH:mm) as local wall time.
 * @param {string} value - Input from datetime-local
 * @returns {Date} Local instant
 */
export function parseDateTimeLocal(value: string): Date {
  const [datePart, timePart = "00:00"] = value.split("T");
  const [y, m, d] = datePart.split("-").map(Number);
  const [hh, mm] = timePart.split(":").map(Number);
  return new Date(y!, m! - 1, d!, hh!, mm!, 0, 0);
}

/**
 * Formats a Date for a datetime-local input.
 * @param {Date} d - Local instant
 * @returns {string} YYYY-MM-DDTHH:mm
 */
export function toDateTimeLocalValue(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Returns the browser/OS IANA timezone (e.g. Asia/Kolkata).
 * @returns {string} IANA timezone id
 */
export function getUserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * Converts a UTC ISO string to Google Calendar dateTime wall clock + timeZone.
 * @param {string} isoUtc - UTC ISO instant
 * @param {string} timeZone - IANA timezone
 * @returns {{ dateTime: string; timeZone: string }}
 */
export function toGoogleDateTime(isoUtc: string, timeZone: string): { dateTime: string; timeZone: string } {
  const d = new Date(isoUtc);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find(p => p.type === type)?.value ?? "00";

  const dateTime = `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}`;
  return { dateTime, timeZone };
}

/**
 * Whether an event overlaps a local calendar day.
 * @param {string} startsAt - ISO start
 * @param {string} endsAt - ISO end
 * @param {Date} day - Day column (any time that day)
 * @returns {boolean} Overlaps
 */
export function eventOverlapsLocalDay(startsAt: string, endsAt: string, day: Date): boolean {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  const dayStart = localMidnight(day);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);
  return start < dayEnd && end > dayStart;
}
