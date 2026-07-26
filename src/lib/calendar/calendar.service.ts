import { randomUUID } from "crypto";
import type { calendar_v3 } from "googleapis";
import type { CalendarAttendeeView, CalendarConnectionStatus, CalendarEventView, CalendarFilter, RsvpStatus } from "./constants";
import { toGoogleDateTime } from "./date-utils";
import { getCalendarClient } from "./google-client";
import {
  deleteCalendarConnection,
  getCalendarConnection,
  getEventAttendees,
  getOrgCalendarConnections,
  getPulseEventById,
  getPulseEvents,
  insertEventAttendees,
  insertPulseEvent,
  notifyCalendarInvite,
  updateAttendeeRsvp,
  updateCalendarTokens,
  upsertCalendarConnection,
} from "../db/calendar.db.service";
import { dbQuery } from "../db/query";

const MEMBER_COLORS = [
  "#4285F4", "#DB4437", "#F4B400", "#0F9D58", "#AB47BC",
  "#00ACC1", "#FF7043", "#5C6BC0", "#26A69A", "#EC407A",
];

/**
 * Returns connection status for the current user.
 * @param {string} userId - Profile id
 * @returns {Promise<CalendarConnectionStatus>} Status
 */
export async function getConnectionStatus(userId: string): Promise<CalendarConnectionStatus> {
  const conn = await getCalendarConnection(userId);
  return {
    connected: !!conn,
    googleEmail: conn?.googleEmail ?? null,
    calendarId: conn?.calendarId ?? null,
  };
}

/**
 * Saves OAuth tokens after Google callback.
 * @param {string} userId - Profile id
 * @param {object} tokens - Token payload from Google
 */
export async function saveOAuthTokens(userId: string, tokens: {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date | null;
  email: string | null;
}) {
  return upsertCalendarConnection(userId, {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    tokenExpiresAt: tokens.expiresAt,
    googleEmail: tokens.email,
  });
}

/**
 * Disconnects Google Calendar for a user.
 * @param {string} userId - Profile id
 */
export async function disconnectCalendar(userId: string): Promise<boolean> {
  return deleteCalendarConnection(userId);
}

/**
 * Resolves team member user ids for a team slug.
 * @param {string} orgId - Organization id
 * @param {string} teamSlug - Team slug
 */
async function teamMemberIds(orgId: string, teamSlug: string): Promise<{ teamId: string; userIds: string[] } | null> {
  const team = await dbQuery<{ id: string }>(
    "SELECT id FROM teams WHERE organization_id = $1 AND slug = $2",
    [orgId, teamSlug],
  );
  if (!team[0]) return null;
  const members = await dbQuery<{ user_id: string }>(
    "SELECT user_id FROM team_members WHERE team_id = $1",
    [team[0].id],
  );
  return { teamId: team[0].id, userIds: members.map(m => m.user_id) };
}

/**
 * Picks a stable color for a user in the calendar grid.
 * @param {string} userId - Profile id
 * @returns {string} Hex color
 */
function colorForUser(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  return MEMBER_COLORS[hash % MEMBER_COLORS.length]!;
}

/**
 * Maps a Google Calendar API event to our view model.
 * @param {calendar_v3.Schema$Event} ev - Google event
 * @param {object} meta - Owner metadata
 */
function mapGoogleEvent(ev: calendar_v3.Schema$Event, meta: {
  userId: string;
  name: string;
  email: string;
}): CalendarEventView {
  const start = ev.start?.dateTime ?? (ev.start?.date ? `${ev.start.date}T00:00:00.000Z` : new Date().toISOString());
  const end = ev.end?.dateTime ?? (ev.end?.date ? `${ev.end.date}T23:59:59.000Z` : start);
  const allDay = !!ev.start?.date && !ev.start?.dateTime;
  const attendees: CalendarAttendeeView[] = (ev.attendees ?? []).map(a => ({
    userId: null,
    name: a.displayName ?? a.email ?? "Guest",
    email: a.email ?? "",
    responseStatus: (a.responseStatus as RsvpStatus) ?? "needsAction",
    connected: false,
  }));
  const self = ev.attendees?.find(a => a.self);
  return {
    id: `google:${meta.userId}:${ev.id}`,
    source: "google",
    pulseEventId: null,
    googleEventId: ev.id ?? null,
    title: ev.summary ?? "(No title)",
    description: ev.description ?? "",
    location: ev.location ?? "",
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
    allDay,
    meetLink: ev.hangoutLink ?? ev.conferenceData?.entryPoints?.[0]?.uri ?? null,
    organizerId: meta.userId,
    organizerName: ev.organizer?.displayName ?? meta.name,
    organizerEmail: ev.organizer?.email ?? meta.email,
    teamId: null,
    teamName: null,
    color: colorForUser(meta.userId),
    attendees,
    myRsvp: (self?.responseStatus as RsvpStatus) ?? null,
    editable: false,
  };
}

/**
 * Maps a Pulse DB event to view model.
 * @param {import('../db/calendar.db.service').PulseCalendarEventRow} ev - Pulse event
 * @param {Map<string, CalendarAttendeeView[]>} attendeeMap - Attendees by event id
 * @param {string} currentUserId - Viewer id
 */
function mapPulseEvent(
  ev: Awaited<ReturnType<typeof getPulseEvents>>[number],
  attendeeMap: Map<string, CalendarAttendeeView[]>,
  currentUserId: string,
): CalendarEventView {
  const attendees = attendeeMap.get(ev.id) ?? [];
  const myAttendee = attendees.find(a => a.userId === currentUserId);
  return {
    id: `pulse:${ev.id}`,
    source: "pulse",
    pulseEventId: ev.id,
    googleEventId: ev.googleEventId,
    title: ev.title,
    description: ev.description,
    location: ev.location,
    startsAt: ev.startsAt,
    endsAt: ev.endsAt,
    allDay: ev.allDay,
    meetLink: ev.meetLink,
    organizerId: ev.createdBy,
    organizerName: ev.organizerName,
    organizerEmail: ev.organizerEmail,
    teamId: ev.teamId,
    teamName: ev.teamName,
    color: colorForUser(ev.createdBy),
    attendees,
    myRsvp: myAttendee?.responseStatus ?? (ev.createdBy === currentUserId ? "accepted" : null),
    editable: ev.createdBy === currentUserId,
  };
}

/**
 * Fetches calendar events for the UI with filters.
 * @param {object} params - Query parameters
 */
export async function listCalendarEvents(params: {
  orgId: string;
  userId: string;
  start: string;
  end: string;
  filter: CalendarFilter;
  teamSlug?: string;
  memberIds?: string[];
}): Promise<CalendarEventView[]> {
  const { orgId, userId, start, end, filter, teamSlug, memberIds } = params;
  let teamId: string | undefined;
  let scopedUserIds: string[] | undefined;

  if (teamSlug) {
    const team = await teamMemberIds(orgId, teamSlug);
    if (!team) return [];
    teamId = team.teamId;
    scopedUserIds = team.userIds;
  }

  if (memberIds?.length) {
    scopedUserIds = memberIds;
  }

  const pulseOpts: Parameters<typeof getPulseEvents>[3] = {};
  if (filter === "my") {
    pulseOpts.forUserId = userId;
  } else if (memberIds?.length) {
    pulseOpts.userIds = memberIds;
  } else if (filter === "team" && teamId) {
    pulseOpts.teamId = teamId;
  } else if (filter === "all" && teamSlug && teamId) {
    pulseOpts.teamId = teamId;
  }

  const pulseRows = await getPulseEvents(orgId, start, end, pulseOpts);
  const attendeeMapRaw = await getEventAttendees(pulseRows.map(e => e.id));
  const attendeeMap = new Map<string, CalendarAttendeeView[]>();
  for (const [eid, list] of attendeeMapRaw) {
    attendeeMap.set(eid, list.map(a => ({
      userId: a.userId,
      name: a.name,
      email: a.email,
      responseStatus: a.responseStatus,
      connected: a.connected,
    })));
  }

  const pulseEvents = pulseRows.map(e => mapPulseEvent(e, attendeeMap, userId));

  // Google events: fetch from relevant connected calendars
  let connectionUserIds: string[] = [];
  if (filter === "my") {
    connectionUserIds = [userId];
  } else if (memberIds?.length) {
    connectionUserIds = memberIds;
  } else if (filter === "team" && scopedUserIds?.length) {
    connectionUserIds = scopedUserIds;
  } else if (filter === "all") {
    if (teamSlug && scopedUserIds?.length) {
      connectionUserIds = scopedUserIds;
    } else {
      connectionUserIds = (await getOrgCalendarConnections(orgId)).map(c => c.userId);
    }
  }

  const connections = await getOrgCalendarConnections(orgId, connectionUserIds);
  const googleEvents: CalendarEventView[] = [];

  await Promise.all(connections.map(async conn => {
    try {
      const cal = await getCalendarClient(
        {
          accessToken: conn.accessToken,
          refreshToken: conn.refreshToken,
          expiresAt: conn.tokenExpiresAt,
          calendarId: conn.calendarId,
        },
        tokens => updateCalendarTokens(conn.userId, {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          tokenExpiresAt: tokens.expiresAt,
        }),
      );
      const res = await cal.events.list({
        calendarId: conn.calendarId,
        timeMin: start,
        timeMax: end,
        singleEvents: true,
        orderBy: "startTime",
        maxResults: 250,
      });
      for (const ev of res.data.items ?? []) {
        if (!ev.id) continue;
        googleEvents.push(mapGoogleEvent(ev, {
          userId: conn.userId,
          name: conn.fullName,
          email: conn.email,
        }));
      }
    } catch (e) {
      console.error("[calendar] failed to fetch for", conn.userId, e);
    }
  }));

  // Dedupe: Pulse events already synced to Google may appear twice
  const pulseGoogleIds = new Set(pulseRows.map(e => `${e.createdBy}:${e.googleEventId}`));
  const filteredGoogle = googleEvents.filter(e => {
    if (!e.googleEventId || !e.organizerId) return true;
    return !pulseGoogleIds.has(`${e.organizerId}:${e.googleEventId}`);
  });

  return [...pulseEvents, ...filteredGoogle].sort(
    (a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime(),
  );
}

/**
 * Creates a meeting in Google Calendar and Pulse DB, notifying invitees.
 * @param {object} params - Event creation payload
 */
export async function createCalendarMeeting(params: {
  orgId: string;
  userId: string;
  userEmail: string;
  userName: string;
  title: string;
  description?: string;
  location?: string;
  startsAt: string;
  endsAt: string;
  timeZone?: string;
  teamId?: string | null;
  attendeeUserIds: string[];
  addMeetLink?: boolean;
}) {
  const conn = await getCalendarConnection(params.userId);
  if (!conn) throw new Error("Connect Google Calendar first to schedule meetings");

  const attendeeRows = params.attendeeUserIds.length
    ? await dbQuery<{ id: string; email: string; full_name: string; google_email: string | null }>(
      `SELECT p.id, p.email, p.full_name, ucc.google_email
       FROM profiles p
       LEFT JOIN user_calendar_connections ucc ON ucc.user_id = p.id AND ucc.provider = 'google'
       WHERE p.id = ANY($1::uuid[])`,
      [params.attendeeUserIds],
    )
    : [];

  const cal = await getCalendarClient(
    {
      accessToken: conn.accessToken,
      refreshToken: conn.refreshToken,
      expiresAt: conn.tokenExpiresAt,
      calendarId: conn.calendarId,
    },
    tokens => updateCalendarTokens(params.userId, {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      tokenExpiresAt: tokens.expiresAt,
    }),
  );

  const requestId = randomUUID();
  const tz = params.timeZone ?? "UTC";
  const googleEvent: calendar_v3.Schema$Event = {
    summary: params.title.trim(),
    description: params.description?.trim() ?? "",
    location: params.location?.trim() ?? "",
    start: toGoogleDateTime(params.startsAt, tz),
    end: toGoogleDateTime(params.endsAt, tz),
    attendees: attendeeRows.map(a => ({
      email: a.google_email ?? a.email,
      displayName: a.full_name,
    })),
    ...(params.addMeetLink !== false ? {
      conferenceData: {
        createRequest: {
          requestId,
          conferenceSolutionKey: { type: "hangoutsMeet" },
        },
      },
    } : {}),
  };

  const created = await cal.events.insert({
    calendarId: conn.calendarId,
    requestBody: googleEvent,
    conferenceDataVersion: params.addMeetLink !== false ? 1 : 0,
    sendUpdates: "all",
  });

  const googleEventId = created.data.id;
  if (!googleEventId) throw new Error("Google did not return an event id");

  const meetLink = created.data.hangoutLink
    ?? created.data.conferenceData?.entryPoints?.[0]?.uri
    ?? null;

  const pulseId = await insertPulseEvent({
    orgId: params.orgId,
    teamId: params.teamId ?? null,
    createdBy: params.userId,
    googleEventId,
    googleCalendarId: conn.calendarId,
    title: params.title.trim(),
    description: params.description?.trim() ?? "",
    location: params.location?.trim() ?? "",
    startsAt: params.startsAt,
    endsAt: params.endsAt,
    allDay: false,
    meetLink,
  });

  const attendees = attendeeRows.map(a => ({
    userId: a.id,
    email: a.google_email ?? a.email,
  }));
  await insertEventAttendees(pulseId, attendees);

  await notifyCalendarInvite(
    params.orgId,
    params.userId,
    pulseId,
    attendees.map(a => a.userId),
    `invited you to "${params.title.trim()}"`,
  );

  return { id: pulseId, meetLink, googleEventId };
}

/**
 * Patches an attendee RSVP on a Google Calendar event.
 * @param {import('../db/calendar.db.service').CalendarConnectionRow} conn - OAuth connection
 * @param {string} googleEventId - Google event id
 * @param {string[]} matchEmails - Emails to match (profile + Google account)
 * @param {RsvpStatus} status - RSVP status
 * @param {(tokens: object) => Promise<void>} onRefresh - Token refresh callback
 * @returns {Promise<boolean>} Whether a matching attendee was updated
 */
async function patchGoogleEventRsvp(
  conn: { userId: string; accessToken: string; refreshToken: string; tokenExpiresAt: Date | null; calendarId: string },
  googleEventId: string,
  matchEmails: string[],
  status: RsvpStatus,
  onRefresh: (tokens: { accessToken: string; refreshToken: string; expiresAt: Date | null }) => Promise<void>,
): Promise<boolean> {
  const cal = await getCalendarClient(
    {
      accessToken: conn.accessToken,
      refreshToken: conn.refreshToken,
      expiresAt: conn.tokenExpiresAt,
      calendarId: conn.calendarId,
    },
    onRefresh,
  );

  const existing = await cal.events.get({
    calendarId: conn.calendarId,
    eventId: googleEventId,
  });

  const normalized = new Set(matchEmails.map(e => e.toLowerCase()).filter(Boolean));
  let matched = false;
  const attendees = (existing.data.attendees ?? []).map(a => {
    if (a.self || (a.email && normalized.has(a.email.toLowerCase()))) {
      matched = true;
      return { ...a, responseStatus: status };
    }
    return a;
  });

  if (!matched) return false;

  await cal.events.patch({
    calendarId: conn.calendarId,
    eventId: googleEventId,
    requestBody: { attendees },
    sendUpdates: "all",
  });

  return true;
}

/**
 * Updates RSVP for a Pulse-managed event (syncs to Google when connected).
 * @param {object} params - RSVP payload
 */
export async function respondToEvent(params: {
  orgId: string;
  userId: string;
  userEmail: string;
  eventId: string;
  status: RsvpStatus;
}): Promise<{ ok: true; status: RsvpStatus; googleSynced: boolean; googleError?: string }> {
  const event = await getPulseEventById(params.orgId, params.eventId);
  if (!event) throw new Error("Event not found");

  await updateAttendeeRsvp(params.eventId, params.userId, params.status);

  const inviteeConn = await getCalendarConnection(params.userId);
  const matchEmails = [params.userEmail];
  if (inviteeConn?.googleEmail) matchEmails.push(inviteeConn.googleEmail);

  let googleSynced = false;
  let googleError: string | undefined;

  // Source-of-truth: patch on the organizer's calendar so all guests see the update
  const organizerConn = await getCalendarConnection(event.createdBy);
  if (organizerConn) {
    try {
      googleSynced = await patchGoogleEventRsvp(
        organizerConn,
        event.googleEventId,
        matchEmails,
        params.status,
        tokens => updateCalendarTokens(event.createdBy, {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          tokenExpiresAt: tokens.expiresAt,
        }),
      );
    } catch (e) {
      googleError = e instanceof Error ? e.message : "Organizer calendar sync failed";
      console.error("[calendar] organizer RSVP sync failed:", e);
    }
  }

  // Also patch the invitee's own calendar copy when connected
  if (inviteeConn && inviteeConn.userId !== event.createdBy) {
    try {
      const selfSynced = await patchGoogleEventRsvp(
        inviteeConn,
        event.googleEventId,
        matchEmails,
        params.status,
        tokens => updateCalendarTokens(params.userId, {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          tokenExpiresAt: tokens.expiresAt,
        }),
      );
      googleSynced = googleSynced || selfSynced;
    } catch (e) {
      if (!googleError) {
        googleError = e instanceof Error ? e.message : "Your calendar sync failed";
      }
      console.error("[calendar] invitee RSVP sync failed:", e);
    }
  }

  if (!organizerConn && !inviteeConn) {
    googleError = "No Google Calendar connected — response saved in Pulse only";
  } else if (!googleSynced && !googleError) {
    googleError = "Could not find your email on the Google Calendar invite";
  }

  return { ok: true, status: params.status, googleSynced, googleError };
}

/**
 * Returns free/busy blocks for team members (connected calendars only).
 * @param {object} params - Free/busy query
 */
export async function getTeamAvailability(params: {
  orgId: string;
  userIds: string[];
  start: string;
  end: string;
}) {
  const connections = await getOrgCalendarConnections(params.orgId, params.userIds);
  if (!connections.length) return [];

  const results: Array<{ userId: string; name: string; busy: { start: string; end: string }[] }> = [];

  await Promise.all(connections.map(async conn => {
    try {
      const cal = await getCalendarClient(
        {
          accessToken: conn.accessToken,
          refreshToken: conn.refreshToken,
          expiresAt: conn.tokenExpiresAt,
          calendarId: conn.calendarId,
        },
        tokens => updateCalendarTokens(conn.userId, {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          tokenExpiresAt: tokens.expiresAt,
        }),
      );
      const res = await cal.freebusy.query({
        requestBody: {
          timeMin: params.start,
          timeMax: params.end,
          items: [{ id: conn.calendarId }],
        },
      });
      const busy = res.data.calendars?.[conn.calendarId]?.busy ?? [];
      results.push({
        userId: conn.userId,
        name: conn.fullName,
        busy: busy.map(b => ({
          start: b.start ?? "",
          end: b.end ?? "",
        })),
      });
    } catch (e) {
      console.error("[calendar] freebusy failed for", conn.userId, e);
    }
  }));

  return results;
}
