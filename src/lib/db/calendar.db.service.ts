import { dbOne, dbQuery } from "./query";
import { queueEventEmails } from "../email/dispatch";
import type { RsvpStatus } from "../calendar/constants";

export interface CalendarConnectionRow {
  id: string;
  userId: string;
  accessToken: string;
  refreshToken: string;
  tokenExpiresAt: Date | null;
  googleEmail: string | null;
  calendarId: string;
}

export interface PulseCalendarEventRow {
  id: string;
  organizationId: string;
  teamId: string | null;
  createdBy: string;
  googleEventId: string;
  googleCalendarId: string;
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  meetLink: string | null;
  teamName: string | null;
  organizerName: string;
  organizerEmail: string | null;
}

function mapConnection(r: Record<string, unknown>): CalendarConnectionRow {
  return {
    id: r.id as string,
    userId: r.user_id as string,
    accessToken: r.access_token as string,
    refreshToken: r.refresh_token as string,
    tokenExpiresAt: r.token_expires_at ? new Date(String(r.token_expires_at)) : null,
    googleEmail: (r.google_email as string) ?? null,
    calendarId: (r.calendar_id as string) ?? "primary",
  };
}

/**
 * Loads a user's Google Calendar connection.
 * @param {string} userId - Profile id
 * @returns {Promise<CalendarConnectionRow | null>} Connection or null
 */
export async function getCalendarConnection(userId: string): Promise<CalendarConnectionRow | null> {
  const row = await dbOne(
    "SELECT * FROM user_calendar_connections WHERE user_id = $1 AND provider = 'google'",
    [userId],
  );
  return row ? mapConnection(row) : null;
}

/**
 * Upserts OAuth tokens after connect or refresh.
 * @param {string} userId - Profile id
 * @param {object} data - Token payload
 * @returns {Promise<CalendarConnectionRow>} Saved connection
 */
export async function upsertCalendarConnection(userId: string, data: {
  accessToken: string;
  refreshToken: string;
  tokenExpiresAt: Date | null;
  googleEmail: string | null;
  calendarId?: string;
  scopes?: string[];
}): Promise<CalendarConnectionRow> {
  const row = await dbOne(
    `INSERT INTO user_calendar_connections
       (user_id, provider, access_token, refresh_token, token_expires_at, google_email, calendar_id, scopes, updated_at)
     VALUES ($1, 'google', $2, $3, $4, $5, $6, $7, NOW())
     ON CONFLICT (user_id, provider) DO UPDATE SET
       access_token = EXCLUDED.access_token,
       refresh_token = COALESCE(EXCLUDED.refresh_token, user_calendar_connections.refresh_token),
       token_expires_at = EXCLUDED.token_expires_at,
       google_email = COALESCE(EXCLUDED.google_email, user_calendar_connections.google_email),
       calendar_id = COALESCE(EXCLUDED.calendar_id, user_calendar_connections.calendar_id),
       scopes = EXCLUDED.scopes,
       updated_at = NOW()
     RETURNING *`,
    [
      userId,
      data.accessToken,
      data.refreshToken,
      data.tokenExpiresAt,
      data.googleEmail,
      data.calendarId ?? "primary",
      data.scopes ?? ["calendar.events", "calendar.freebusy"],
    ],
  );
  if (!row) throw new Error("Failed to save calendar connection");
  return mapConnection(row);
}

/**
 * Removes a user's Google Calendar connection.
 * @param {string} userId - Profile id
 * @returns {Promise<boolean>} Whether a row was deleted
 */
export async function deleteCalendarConnection(userId: string): Promise<boolean> {
  const rows = await dbQuery(
    "DELETE FROM user_calendar_connections WHERE user_id = $1 AND provider = 'google' RETURNING id",
    [userId],
  );
  return rows.length > 0;
}

/**
 * Updates access token after refresh.
 * @param {string} userId - Profile id
 * @param {object} tokens - New tokens
 */
export async function updateCalendarTokens(userId: string, tokens: {
  accessToken: string;
  refreshToken: string;
  tokenExpiresAt: Date | null;
}): Promise<void> {
  await dbQuery(
    `UPDATE user_calendar_connections
     SET access_token = $2, refresh_token = $3, token_expires_at = $4, updated_at = NOW()
     WHERE user_id = $1 AND provider = 'google'`,
    [userId, tokens.accessToken, tokens.refreshToken, tokens.tokenExpiresAt],
  );
}

/**
 * Lists connected user ids within an organization.
 * @param {string} orgId - Organization id
 * @param {string[]} [userIds] - Optional filter
 * @returns {Promise<CalendarConnectionRow[]>} Connections
 */
export async function getOrgCalendarConnections(orgId: string, userIds?: string[]): Promise<(CalendarConnectionRow & { fullName: string; email: string })[]> {
  const clauses = ["om.organization_id = $1", "ucc.provider = 'google'"];
  const params: unknown[] = [orgId];
  if (userIds?.length) {
    params.push(userIds);
    clauses.push(`ucc.user_id = ANY($${params.length}::uuid[])`);
  }
  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT ucc.*, p.full_name, p.email
     FROM user_calendar_connections ucc
     JOIN organization_members om ON om.user_id = ucc.user_id
     JOIN profiles p ON p.id = ucc.user_id
     WHERE ${clauses.join(" AND ")}`,
    params,
  );
  return rows.map(r => ({
    ...mapConnection(r),
    fullName: r.full_name as string,
    email: r.email as string,
  }));
}

/**
 * Inserts a Pulse-managed calendar event record.
 * @param {object} data - Event fields
 * @returns {Promise<string>} New event id
 */
export async function insertPulseEvent(data: {
  orgId: string;
  teamId: string | null;
  createdBy: string;
  googleEventId: string;
  googleCalendarId: string;
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  meetLink: string | null;
}): Promise<string> {
  const row = await dbOne<{ id: string }>(
    `INSERT INTO calendar_events
       (organization_id, team_id, created_by, google_event_id, google_calendar_id,
        title, description, location, starts_at, ends_at, all_day, meet_link)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING id`,
    [
      data.orgId, data.teamId, data.createdBy, data.googleEventId, data.googleCalendarId,
      data.title, data.description, data.location, data.startsAt, data.endsAt, data.allDay, data.meetLink,
    ],
  );
  if (!row) throw new Error("Failed to save event");
  return row.id;
}

/**
 * Adds attendees to a Pulse event.
 * @param {string} eventId - Pulse event id
 * @param {Array<{ userId: string; email: string }>} attendees - Attendee list
 */
export async function insertEventAttendees(eventId: string, attendees: { userId: string; email: string }[]): Promise<void> {
  if (!attendees.length) return;
  await dbQuery(
    `INSERT INTO calendar_event_attendees (event_id, user_id, email)
     SELECT $1, a.uid, a.em
     FROM unnest($2::uuid[], $3::text[]) AS a(uid, em)
     ON CONFLICT (event_id, user_id) DO NOTHING`,
    [eventId, attendees.map(a => a.userId), attendees.map(a => a.email)],
  );
}

/**
 * Loads Pulse events in a date range for an org.
 * @param {string} orgId - Organization id
 * @param {string} start - ISO start
 * @param {string} end - ISO end
 * @param {object} [opts] - Filters
 * @returns {Promise<PulseCalendarEventRow[]>} Events
 */
export async function getPulseEvents(orgId: string, start: string, end: string, opts?: {
  teamId?: string;
  userIds?: string[];
  forUserId?: string;
}): Promise<PulseCalendarEventRow[]> {
  const clauses = [
    "ce.organization_id = $1",
    "ce.starts_at < $3::timestamptz",
    "ce.ends_at > $2::timestamptz",
  ];
  const params: unknown[] = [orgId, start, end];

  if (opts?.teamId) {
    params.push(opts.teamId);
    clauses.push(`ce.team_id = $${params.length}`);
  }
  if (opts?.userIds?.length) {
    params.push(opts.userIds);
    clauses.push(`(ce.created_by = ANY($${params.length}::uuid[])
      OR EXISTS (
        SELECT 1 FROM calendar_event_attendees ca
        WHERE ca.event_id = ce.id AND ca.user_id = ANY($${params.length}::uuid[])
      ))`);
  }
  if (opts?.forUserId) {
    params.push(opts.forUserId);
    clauses.push(`(ce.created_by = $${params.length}
      OR EXISTS (
        SELECT 1 FROM calendar_event_attendees ca
        WHERE ca.event_id = ce.id AND ca.user_id = $${params.length}
      ))`);
  }

  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT ce.*, tm.name AS team_name, p.full_name AS organizer_name, p.email AS organizer_email
     FROM calendar_events ce
     LEFT JOIN teams tm ON tm.id = ce.team_id
     JOIN profiles p ON p.id = ce.created_by
     WHERE ${clauses.join(" AND ")}
     ORDER BY ce.starts_at`,
    params,
  );
  return rows.map(r => ({
    id: r.id as string,
    organizationId: r.organization_id as string,
    teamId: (r.team_id as string) ?? null,
    createdBy: r.created_by as string,
    googleEventId: r.google_event_id as string,
    googleCalendarId: r.google_calendar_id as string,
    title: r.title as string,
    description: (r.description as string) ?? "",
    location: (r.location as string) ?? "",
    startsAt: String(r.starts_at),
    endsAt: String(r.ends_at),
    allDay: Boolean(r.all_day),
    meetLink: (r.meet_link as string) ?? null,
    teamName: (r.team_name as string) ?? null,
    organizerName: r.organizer_name as string,
    organizerEmail: (r.organizer_email as string) ?? null,
  }));
}

/**
 * Loads attendees for Pulse events.
 * @param {string[]} eventIds - Event ids
 * @returns {Promise<Map<string, Array<{ userId: string; email: string; name: string; responseStatus: RsvpStatus; connected: boolean }>>>}
 */
export async function getEventAttendees(eventIds: string[]) {
  if (!eventIds.length) return new Map<string, Array<{ userId: string; email: string; name: string; responseStatus: RsvpStatus; connected: boolean }>>();
  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT ca.event_id, ca.user_id, ca.email, ca.response_status, p.full_name,
            (ucc.id IS NOT NULL) AS connected
     FROM calendar_event_attendees ca
     JOIN profiles p ON p.id = ca.user_id
     LEFT JOIN user_calendar_connections ucc ON ucc.user_id = ca.user_id AND ucc.provider = 'google'
     WHERE ca.event_id = ANY($1::uuid[])`,
    [eventIds],
  );
  const map = new Map<string, Array<{ userId: string; email: string; name: string; responseStatus: RsvpStatus; connected: boolean }>>();
  for (const r of rows) {
    const eid = r.event_id as string;
    const list = map.get(eid) ?? [];
    list.push({
      userId: r.user_id as string,
      email: r.email as string,
      name: r.full_name as string,
      responseStatus: r.response_status as RsvpStatus,
      connected: Boolean(r.connected),
    });
    map.set(eid, list);
  }
  return map;
}

/**
 * Loads a single Pulse event by id within an org.
 * @param {string} orgId - Organization id
 * @param {string} eventId - Event id
 */
export async function getPulseEventById(orgId: string, eventId: string) {
  const row = await dbOne<Record<string, unknown>>(
    `SELECT ce.*, tm.name AS team_name, p.full_name AS organizer_name, p.email AS organizer_email
     FROM calendar_events ce
     LEFT JOIN teams tm ON tm.id = ce.team_id
     JOIN profiles p ON p.id = ce.created_by
     WHERE ce.organization_id = $1 AND ce.id = $2`,
    [orgId, eventId],
  );
  if (!row) return null;
  return {
    id: row.id as string,
    organizationId: row.organization_id as string,
    teamId: (row.team_id as string) ?? null,
    createdBy: row.created_by as string,
    googleEventId: row.google_event_id as string,
    googleCalendarId: row.google_calendar_id as string,
    title: row.title as string,
    description: (row.description as string) ?? "",
    location: (row.location as string) ?? "",
    startsAt: String(row.starts_at),
    endsAt: String(row.ends_at),
    allDay: Boolean(row.all_day),
    meetLink: (row.meet_link as string) ?? null,
    teamName: (row.team_name as string) ?? null,
    organizerName: row.organizer_name as string,
    organizerEmail: (row.organizer_email as string) ?? null,
  };
}

/**
 * Updates attendee RSVP in Pulse DB.
 * @param {string} eventId - Event id
 * @param {string} userId - Attendee user id
 * @param {RsvpStatus} status - Response status
 */
export async function updateAttendeeRsvp(eventId: string, userId: string, status: RsvpStatus): Promise<void> {
  await dbQuery(
    "UPDATE calendar_event_attendees SET response_status = $3 WHERE event_id = $1 AND user_id = $2",
    [eventId, userId, status],
  );
}

/**
 * Upcoming events for dashboard (next 7 days).
 * @param {string} orgId - Organization id
 * @param {string} userId - Current user
 */
export async function getUpcomingForUser(orgId: string, userId: string, limit = 5) {
  const rows = await dbQuery<Record<string, unknown>>(
    `SELECT ce.id, ce.title, ce.starts_at, ce.ends_at, ce.meet_link, tm.slug AS team_slug, tm.name AS team_name,
            ca.response_status AS my_rsvp, p.full_name AS organizer_name
     FROM calendar_events ce
     LEFT JOIN teams tm ON tm.id = ce.team_id
     JOIN profiles p ON p.id = ce.created_by
     LEFT JOIN calendar_event_attendees ca ON ca.event_id = ce.id AND ca.user_id = $2
     WHERE ce.organization_id = $1
       AND ce.starts_at >= NOW()
       AND ce.starts_at < NOW() + INTERVAL '7 days'
       AND (ce.created_by = $2 OR ca.user_id = $2)
     ORDER BY ce.starts_at
     LIMIT ${Math.min(limit, 20)}`,
    [orgId, userId],
  );
  return rows.map(r => ({
    id: r.id as string,
    title: r.title as string,
    startsAt: String(r.starts_at),
    endsAt: String(r.ends_at),
    meetLink: (r.meet_link as string) ?? null,
    teamSlug: (r.team_slug as string) ?? null,
    teamName: (r.team_name as string) ?? null,
    myRsvp: (r.my_rsvp as RsvpStatus) ?? null,
    organizerName: r.organizer_name as string,
  }));
}

/**
 * Sends calendar notifications to invitees.
 * @param {string} orgId - Organization id
 * @param {string} actorId - Organizer id
 * @param {string} eventId - Event id
 * @param {string[]} recipientIds - User ids to notify
 * @param {string} body - Notification body
 */
export async function notifyCalendarInvite(orgId: string, actorId: string, eventId: string, recipientIds: string[], body: string): Promise<void> {
  const unique = [...new Set(recipientIds)].filter(r => r && r !== actorId);
  if (!unique.length) return;
  await dbQuery(
    `INSERT INTO notifications (organization_id, user_id, actor_id, type, calendar_event_id, body)
     SELECT $1, uid, $2, 'calendar_invite', $3, $4 FROM unnest($5::uuid[]) AS uid`,
    [orgId, actorId, eventId, body, unique],
  );

  // Calendar notifications predate notify() and write their own row, so the
  // email hook has to be repeated here rather than inherited.
  const event = await dbOne<Record<string, unknown>>(
    "SELECT title, starts_at, location, meet_link FROM calendar_events WHERE id = $1 AND organization_id = $2",
    [eventId, orgId],
  );
  await queueEventEmails({
    organizationId: orgId,
    actorId,
    type: "calendar_invite",
    recipientIds: unique,
    payload: {
      body,
      eventTitle: (event?.title as string) ?? null,
      startsAt: event?.starts_at ? String(event.starts_at) : null,
      location: (event?.location as string) ?? null,
      meetLink: (event?.meet_link as string) ?? null,
    },
  });
}
