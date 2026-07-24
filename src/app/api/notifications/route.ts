import { NextResponse } from "next/server";
import { withAuth } from "@/lib/api";
import { getNotifications, getUnreadCount } from "@/lib/store";

/**
 * The caller's notifications, newest first, plus the unread count for the badge.
 * GET /api/notifications?unread=1&limit=30
 */
export async function GET(request: Request) {
  return withAuth(async (user) => {
    const params = new URL(request.url).searchParams;
    const unreadOnly = params.get("unread") === "1";
    const limit = Number(params.get("limit")) || 30;
    const [notifications, unreadCount] = await Promise.all([
      getNotifications(user.tenantId, user.id, { unreadOnly, limit }),
      getUnreadCount(user.tenantId, user.id),
    ]);
    return NextResponse.json({ notifications, unreadCount });
  });
}
