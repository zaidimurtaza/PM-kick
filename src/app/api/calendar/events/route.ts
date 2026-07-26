import { NextResponse } from "next/server";
import { withAuth, ApiError } from "@/lib/api";
import { listCalendarEvents, createCalendarMeeting } from "@/lib/calendar/calendar.service";
import type { CalendarFilter } from "@/lib/calendar/constants";
import { dbOne } from "@/lib/db/query";

const FILTERS: CalendarFilter[] = ["my", "all", "team"];

/**
 * Lists calendar events for the authenticated user with optional filters.
 */
export async function GET(req: Request) {
  return withAuth(async user => {
    const url = new URL(req.url);
    const start = url.searchParams.get("start");
    const end = url.searchParams.get("end");
    if (!start || !end) throw new ApiError(400, "start and end are required");

    const filter = (url.searchParams.get("filter") ?? "my") as CalendarFilter;
    if (!FILTERS.includes(filter)) throw new ApiError(400, "Invalid filter");

    const teamSlug = url.searchParams.get("team") ?? undefined;
    const memberIds = url.searchParams.get("members")?.split(",").filter(Boolean);

    const events = await listCalendarEvents({
      orgId: user.tenantId,
      userId: user.id,
      start,
      end,
      filter,
      teamSlug,
      memberIds,
    });

    return NextResponse.json({ events });
  });
}

/**
 * Creates a new meeting and invites team members.
 */
export async function POST(req: Request) {
  return withAuth(async user => {
    const body = await req.json() as {
      title?: string;
      description?: string;
      location?: string;
      startsAt?: string;
      endsAt?: string;
      timeZone?: string;
      teamId?: string;
      attendeeUserIds?: string[];
      addMeetLink?: boolean;
    };

    if (!body.title?.trim()) throw new ApiError(400, "Title is required");
    if (!body.startsAt || !body.endsAt) throw new ApiError(400, "Start and end times are required");

    const teamId = body.teamId ?? null;
    if (teamId) {
      const team = await dbOne(
        "SELECT id FROM teams WHERE id = $1 AND organization_id = $2",
        [teamId, user.tenantId],
      );
      if (!team) throw new ApiError(404, "Team not found");
    }

    const profile = await dbOne<{ email: string; full_name: string }>(
      "SELECT email, full_name FROM profiles WHERE id = $1",
      [user.id],
    );
    if (!profile) throw new ApiError(404, "Profile not found");

    const result = await createCalendarMeeting({
      orgId: user.tenantId,
      userId: user.id,
      userEmail: profile.email,
      userName: profile.full_name,
      title: body.title,
      description: body.description,
      location: body.location,
      startsAt: body.startsAt,
      endsAt: body.endsAt,
      timeZone: body.timeZone,
      teamId,
      attendeeUserIds: body.attendeeUserIds ?? [],
      addMeetLink: body.addMeetLink,
    });

    return NextResponse.json(result, { status: 201 });
  });
}
