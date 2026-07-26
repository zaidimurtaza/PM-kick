import { NextResponse } from "next/server";
import { withAuth, ApiError } from "@/lib/api";
import { respondToEvent } from "@/lib/calendar/calendar.service";
import type { RsvpStatus } from "@/lib/calendar/constants";
import { getPulseEventById } from "@/lib/db/calendar.db.service";
import { dbOne } from "@/lib/db/query";

const RSVP: RsvpStatus[] = ["accepted", "declined", "tentative"];

/**
 * Loads a single Pulse calendar event.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withAuth(async user => {
    const { id } = await params;
    const event = await getPulseEventById(user.tenantId, id);
    if (!event) throw new ApiError(404, "Event not found");
    return NextResponse.json({ event });
  });
}

/**
 * Updates RSVP (Accept / Decline / Maybe).
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withAuth(async user => {
    const { id } = await params;
    const body = await req.json() as { status?: RsvpStatus };
    if (!body.status || !RSVP.includes(body.status)) {
      throw new ApiError(400, "status must be accepted, declined, or tentative");
    }

    const profile = await dbOne<{ email: string }>("SELECT email FROM profiles WHERE id = $1", [user.id]);
    if (!profile) throw new ApiError(404, "Profile not found");

    const result = await respondToEvent({
      orgId: user.tenantId,
      userId: user.id,
      userEmail: profile.email,
      eventId: id,
      status: body.status,
    });

    return NextResponse.json(result);
  });
}
