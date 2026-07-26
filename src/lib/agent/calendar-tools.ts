import { tool } from "ai";
import { z } from "zod";
import {
  createCalendarMeeting,
  getConnectionStatus,
  getTeamAvailability,
  listCalendarEvents,
  respondToEvent,
} from "@/lib/calendar/calendar.service";
import type { CalendarEventView, CalendarFilter, RsvpStatus } from "@/lib/calendar/constants";
import { dbOne } from "@/lib/db/query";
import { PERMISSIONS } from "@/lib/rbac";
import { badRequest, forbidden } from "@/lib/validate";
import type { CurrentUser, Team } from "@/lib/types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const RSVP_STATUSES = ["accepted", "declined", "tentative"] as const;

type Guarded = <A>(fn: (args: A) => Promise<unknown>) => (args: A) => Promise<unknown>;

interface CalendarToolDeps {
  user: CurrentUser;
  orgId: string;
  guarded: Guarded;
  resolveTeam: (user: CurrentUser, ref: string) => Promise<Team>;
  resolveMember: (user: CurrentUser, ref: string) => Promise<{ id: string; name: string; email: string }>;
  capList: <T>(rows: T[]) => { rows: T[]; truncated: boolean; total: number };
}

/**
 * Parses agent datetime input to ISO UTC.
 * Accepts full ISO strings or YYYY-MM-DD (midnight UTC for start, end-of-day for end).
 * @param {string} value - Datetime string
 * @param {"start" | "end"} edge - Range edge semantics for date-only values
 * @param {string} label - Field name for errors
 * @returns {string} ISO UTC instant
 */
function parseAgentDateTime(value: string, edge: "start" | "end", label: string): string {
  const v = value.trim();
  if (DATE_RE.test(v)) {
    return edge === "start"
      ? new Date(`${v}T00:00:00.000Z`).toISOString()
      : new Date(`${v}T23:59:59.999Z`).toISOString();
  }
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw badRequest(`${label} is not a valid datetime (use ISO 8601 or YYYY-MM-DD)`);
  return d.toISOString();
}

/**
 * Ensures the caller can schedule meetings (not read-only calendar role).
 * @param {CurrentUser} user - Session user
 */
function assertCalendarWrite(user: CurrentUser): void {
  if (PERMISSIONS.calendar[user.role] === "read_only") {
    throw forbidden("Your role cannot schedule or modify meetings");
  }
}

/**
 * Maps a calendar event to a compact agent-friendly payload.
 * @param {CalendarEventView} e - Event view model
 */
function formatEventForAgent(e: CalendarEventView) {
  return {
    id: e.pulseEventId ?? e.id,
    pulseEventId: e.pulseEventId,
    title: e.title,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    allDay: e.allDay,
    location: e.location || undefined,
    meetLink: e.meetLink || undefined,
    organizer: e.organizerName,
    team: e.teamName || undefined,
    source: e.source,
    myRsvp: e.myRsvp,
    attendees: e.attendees.map(a => ({
      name: a.name,
      email: a.email,
      status: a.responseStatus,
    })),
    editable: e.editable,
  };
}

/**
 * Finds open meeting slots where all listed people are free.
 * @param {Awaited<ReturnType<typeof getTeamAvailability>>} availability - Busy blocks per person
 * @param {string} rangeStart - ISO range start
 * @param {string} rangeEnd - ISO range end
 * @param {number} durationMinutes - Slot length
 * @param {number} workStartHour - Local working-day start (0–23)
 * @param {number} workEndHour - Local working-day end (0–23)
 */
function suggestFreeSlots(
  availability: Awaited<ReturnType<typeof getTeamAvailability>>,
  rangeStart: string,
  rangeEnd: string,
  durationMinutes: number,
  workStartHour: number,
  workEndHour: number,
) {
  const durationMs = durationMinutes * 60_000;
  const mergedBusy = availability.flatMap(a =>
    a.busy.map(b => ({ start: new Date(b.start).getTime(), end: new Date(b.end).getTime() })),
  ).sort((a, b) => a.start - b.start);

  const merged: { start: number; end: number }[] = [];
  for (const block of mergedBusy) {
    const last = merged[merged.length - 1];
    if (!last || block.start > last.end) merged.push({ ...block });
    else last.end = Math.max(last.end, block.end);
  }

  const slots: { startsAt: string; endsAt: string }[] = [];
  const cursor = new Date(rangeStart);
  const endBound = new Date(rangeEnd).getTime();

  while (cursor.getTime() + durationMs <= endBound && slots.length < 12) {
    const dayStart = new Date(cursor);
    dayStart.setHours(workStartHour, 0, 0, 0);
    const dayEnd = new Date(cursor);
    dayEnd.setHours(workEndHour, 0, 0, 0);

    let slotStart = Math.max(dayStart.getTime(), new Date(rangeStart).getTime());
    const dayLimit = Math.min(dayEnd.getTime(), endBound);

    while (slotStart + durationMs <= dayLimit && slots.length < 12) {
      const slotEnd = slotStart + durationMs;
      const conflict = merged.some(b => b.start < slotEnd && b.end > slotStart);
      if (!conflict) {
        slots.push({
          startsAt: new Date(slotStart).toISOString(),
          endsAt: new Date(slotEnd).toISOString(),
        });
      }
      slotStart += 30 * 60_000;
    }

    cursor.setDate(cursor.getDate() + 1);
    cursor.setHours(0, 0, 0, 0);
  }

  return slots;
}

/**
 * Builds calendar agent tools bound to the authenticated user.
 * @param {CalendarToolDeps} deps - Shared agent tool dependencies
 */
export function buildCalendarTools(deps: CalendarToolDeps) {
  const { user, orgId, guarded, resolveTeam, resolveMember, capList } = deps;

  return {
    get_calendar_status: tool({
      description: "Check whether the current user has Google Calendar connected. Required before scheduling meetings.",
      inputSchema: z.object({}),
      execute: guarded(async () => {
        const status = await getConnectionStatus(user.id);
        return {
          connected: status.connected,
          googleEmail: status.googleEmail,
          connectUrl: status.connected ? undefined : "/api/calendar/connect",
          hint: status.connected
            ? "Ready to list, schedule, and check availability."
            : "User must connect Google Calendar from the Calendar page or Settings before scheduling.",
        };
      }),
    }),

    list_calendar_events: tool({
      description: "List calendar events in a date/time range. Merges Pulse meetings and connected Google calendars. Use for 'what's on my calendar', 'meetings this week', team schedules.",
      inputSchema: z.object({
        start: z.string().describe("Range start — ISO 8601 or YYYY-MM-DD"),
        end: z.string().describe("Range end — ISO 8601 or YYYY-MM-DD"),
        filter: z.enum(["my", "all", "team"]).optional().describe("Defaults to my. Use team with team param for one team's calendar."),
        team: z.string().optional().describe("Team slug or name when filter is team or all scoped to a team"),
        members: z.array(z.string()).max(15).optional().describe("Filter to specific people by name or email"),
      }),
      execute: guarded(async ({ start, end, filter, team, members }) => {
        const startIso = parseAgentDateTime(start, "start", "start");
        const endIso = parseAgentDateTime(end, "end", "end");
        if (new Date(startIso) >= new Date(endIso)) throw badRequest("start must be before end");

        let teamSlug: string | undefined;
        if (team) {
          const t = await resolveTeam(user, team);
          teamSlug = t.slug;
        }

        const memberIds = members?.length
          ? await Promise.all(members.map(m => resolveMember(user, m).then(r => r.id)))
          : undefined;

        const events = await listCalendarEvents({
          orgId,
          userId: user.id,
          start: startIso,
          end: endIso,
          filter: (filter ?? "my") as CalendarFilter,
          teamSlug,
          memberIds,
        });

        const formatted = events.map(formatEventForAgent);
        const capped = capList(formatted);
        return {
          ...capped,
          range: { start: startIso, end: endIso },
          filter: filter ?? "my",
          note: "Use pulseEventId (UUID) for respond_to_meeting on Pulse-managed events.",
        };
      }),
    }),

    get_team_availability: tool({
      description: "Get free/busy blocks for team members with connected Google calendars. Use before scheduling to avoid conflicts.",
      inputSchema: z.object({
        start: z.string().describe("Range start — ISO 8601 or YYYY-MM-DD"),
        end: z.string().describe("Range end — ISO 8601 or YYYY-MM-DD"),
        members: z.array(z.string()).min(1).max(15).describe("People to check by name or email"),
      }),
      execute: guarded(async ({ start, end, members }) => {
        const startIso = parseAgentDateTime(start, "start", "start");
        const endIso = parseAgentDateTime(end, "end", "end");
        const resolved = await Promise.all(members.map(m => resolveMember(user, m)));
        const memberIds = resolved.map(r => r.id);

        const availability = await getTeamAvailability({
          orgId,
          userIds: memberIds,
          start: startIso,
          end: endIso,
        });

        const connectedIds = new Set(availability.map(a => a.userId));
        const notConnected = resolved.filter(r => !connectedIds.has(r.id)).map(r => r.name);

        return {
          range: { start: startIso, end: endIso },
          availability: availability.map(a => ({
            name: a.name,
            busyBlocks: a.busy.length,
            busy: a.busy.slice(0, 20),
          })),
          connectedCount: availability.length,
          notConnected: notConnected.length ? notConnected : undefined,
          hint: notConnected.length
            ? "People without connected calendars won't appear in busy data — mention this when suggesting times."
            : undefined,
        };
      }),
    }),

    suggest_meeting_times: tool({
      description: "Suggest open meeting slots when all given attendees are free (requires connected Google calendars). Combines availability with working-hours heuristics.",
      inputSchema: z.object({
        start: z.string().describe("Search range start — ISO or YYYY-MM-DD"),
        end: z.string().describe("Search range end — ISO or YYYY-MM-DD"),
        attendees: z.array(z.string()).min(1).max(10).describe("Attendee names or emails"),
        durationMinutes: z.number().int().min(15).max(480).default(30),
        workStartHour: z.number().int().min(0).max(23).optional().describe("Local working day start hour, default 9"),
        workEndHour: z.number().int().min(1).max(24).optional().describe("Local working day end hour, default 18"),
      }),
      execute: guarded(async ({ start, end, attendees, durationMinutes, workStartHour, workEndHour }) => {
        const startIso = parseAgentDateTime(start, "start", "start");
        const endIso = parseAgentDateTime(end, "end", "end");
        const memberIds = await Promise.all(attendees.map(a => resolveMember(user, a).then(r => r.id)));

        const availability = await getTeamAvailability({
          orgId,
          userIds: memberIds,
          start: startIso,
          end: endIso,
        });

        if (!availability.length) {
          return {
            slots: [],
            error: "None of the attendees have Google Calendar connected — cannot compute availability.",
          };
        }

        const slots = suggestFreeSlots(
          availability,
          startIso,
          endIso,
          durationMinutes,
          workStartHour ?? 9,
          workEndHour ?? 18,
        );

        return {
          durationMinutes,
          attendeesChecked: availability.map(a => a.name),
          slots,
          hint: slots.length
            ? "Confirm a slot with the user, then call schedule_meeting."
            : "No common free slots in range — try a wider date range or fewer attendees.",
        };
      }),
    }),

    schedule_meeting: tool({
      description: "Schedule a meeting on the user's Google Calendar and invite workspace members. Creates Google Meet link by default. Requires Google Calendar connected.",
      inputSchema: z.object({
        title: z.string().min(1).max(200),
        startsAt: z.string().describe("Start — ISO 8601 with timezone offset preferred, e.g. 2026-07-27T10:00:00+05:30"),
        endsAt: z.string().optional().describe("End — ISO 8601. Omit if durationMinutes is set."),
        durationMinutes: z.number().int().min(15).max(480).optional().describe("Meeting length when endsAt omitted"),
        timeZone: z.string().max(64).optional().describe("IANA timezone for Google Calendar, e.g. Asia/Kolkata. Use when startsAt has no offset."),
        description: z.string().max(4000).optional(),
        location: z.string().max(500).optional(),
        attendees: z.array(z.string()).max(20).optional().describe("Invitees by name or email"),
        team: z.string().optional().describe("Associate meeting with a team"),
        addMeetLink: z.boolean().optional().describe("Include Google Meet link, default true"),
      }),
      execute: guarded(async ({
        title, startsAt, endsAt, durationMinutes, timeZone, description, location, attendees, team, addMeetLink,
      }) => {
        assertCalendarWrite(user);

        const status = await getConnectionStatus(user.id);
        if (!status.connected) {
          return {
            error: "Google Calendar is not connected. Ask the user to open Calendar → Connect Google, then retry.",
            connectUrl: "/api/calendar/connect",
          };
        }

        const startIso = parseAgentDateTime(startsAt, "start", "startsAt");
        let endIso: string;
        if (endsAt) {
          endIso = parseAgentDateTime(endsAt, "end", "endsAt");
        } else if (durationMinutes) {
          endIso = new Date(new Date(startIso).getTime() + durationMinutes * 60_000).toISOString();
        } else {
          throw badRequest("Provide endsAt or durationMinutes");
        }
        if (new Date(endIso) <= new Date(startIso)) throw badRequest("Meeting end must be after start");

        let teamId: string | null = null;
        if (team) {
          const t = await resolveTeam(user, team);
          teamId = t.id;
        }

        const attendeeUserIds = attendees?.length
          ? await Promise.all(attendees.map(a => resolveMember(user, a).then(r => r.id)))
          : [];

        const profile = await dbOne<{ email: string; full_name: string }>(
          "SELECT email, full_name FROM profiles WHERE id = $1",
          [user.id],
        );
        if (!profile) throw badRequest("Profile not found");

        const result = await createCalendarMeeting({
          orgId,
          userId: user.id,
          userEmail: profile.email,
          userName: profile.full_name,
          title,
          description,
          location,
          startsAt: startIso,
          endsAt: endIso,
          timeZone: timeZone ?? "UTC",
          teamId,
          attendeeUserIds,
          addMeetLink: addMeetLink !== false,
        });

        return {
          scheduled: true,
          eventId: result.id,
          title,
          startsAt: startIso,
          endsAt: endIso,
          meetLink: result.meetLink ?? undefined,
          invitees: attendees ?? [],
          googleSynced: true,
        };
      }),
    }),

    respond_to_meeting: tool({
      description: "Accept, decline, or tentatively accept a Pulse calendar invite on behalf of the user. Syncs to Google Calendar when connected.",
      inputSchema: z.object({
        eventId: z.string().describe("Pulse event UUID from list_calendar_events (pulseEventId)"),
        response: z.enum(RSVP_STATUSES).describe("accepted, declined, or tentative"),
      }),
      execute: guarded(async ({ eventId, response }) => {
        const profile = await dbOne<{ email: string }>(
          "SELECT email FROM profiles WHERE id = $1",
          [user.id],
        );
        if (!profile) throw badRequest("Profile not found");

        const result = await respondToEvent({
          orgId,
          userId: user.id,
          userEmail: profile.email,
          eventId,
          status: response as RsvpStatus,
        });

        return {
          eventId,
          response: result.status,
          googleSynced: result.googleSynced,
          ...(result.googleError ? { syncNote: result.googleError } : {}),
        };
      }),
    }),
  };
}
