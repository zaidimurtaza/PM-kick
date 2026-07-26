/** Google OAuth scopes for Calendar read/write and free/busy. */
export const GOOGLE_CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.freebusy",
] as const;

/** Builds the OAuth redirect URI from app URL. */
export function googleRedirectUri(): string {
  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "http://localhost:3000";
  return `${base}/oauth/google/callback`;
}

/** Full-day window for week view (midnight–midnight, scrollable like Google Calendar). */
export const CALENDAR_HOUR_START = 0;
export const CALENDAR_HOUR_END = 24;

/** Default scroll anchor when the visible week is not the current week. */
export const CALENDAR_SCROLL_ANCHOR_HOUR = 8;

/** Attendee RSVP states mirrored from Google Calendar. */
export type RsvpStatus = "needsAction" | "accepted" | "declined" | "tentative";

/** Unified event shape returned to the calendar UI. */
export interface CalendarEventView {
  id: string;
  source: "google" | "pulse";
  pulseEventId: string | null;
  googleEventId: string | null;
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  meetLink: string | null;
  organizerId: string | null;
  organizerName: string;
  organizerEmail: string | null;
  teamId: string | null;
  teamName: string | null;
  color: string;
  attendees: CalendarAttendeeView[];
  myRsvp: RsvpStatus | null;
  editable: boolean;
}

export interface CalendarAttendeeView {
  userId: string | null;
  name: string;
  email: string;
  responseStatus: RsvpStatus;
  connected: boolean;
}

export interface CalendarConnectionStatus {
  connected: boolean;
  googleEmail: string | null;
  calendarId: string | null;
}

export type CalendarFilter = "my" | "all" | "team";
