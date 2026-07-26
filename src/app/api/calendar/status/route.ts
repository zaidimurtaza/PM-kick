import { NextResponse } from "next/server";
import { withAuth } from "@/lib/api";
import { getConnectionStatus, disconnectCalendar } from "@/lib/calendar/calendar.service";

/** Returns the caller's Google Calendar connection status. */
export async function GET() {
  return withAuth(async user => {
    const status = await getConnectionStatus(user.id);
    return NextResponse.json(status);
  });
}

/** Disconnects the caller's Google Calendar. */
export async function DELETE() {
  return withAuth(async user => {
    await disconnectCalendar(user.id);
    return NextResponse.json({ disconnected: true });
  });
}
