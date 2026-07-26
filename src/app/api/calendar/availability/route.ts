import { NextResponse } from "next/server";
import { withAuth, ApiError } from "@/lib/api";
import { getTeamAvailability } from "@/lib/calendar/calendar.service";

/**
 * Returns free/busy availability for team members with connected calendars.
 */
export async function GET(req: Request) {
  return withAuth(async user => {
    const url = new URL(req.url);
    const start = url.searchParams.get("start");
    const end = url.searchParams.get("end");
    const members = url.searchParams.get("members")?.split(",").filter(Boolean) ?? [];

    if (!start || !end) throw new ApiError(400, "start and end are required");
    if (!members.length) return NextResponse.json({ availability: [] });

    const availability = await getTeamAvailability({
      orgId: user.tenantId,
      userIds: members,
      start,
      end,
    });

    return NextResponse.json({ availability });
  });
}
