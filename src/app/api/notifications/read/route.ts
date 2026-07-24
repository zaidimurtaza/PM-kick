import { NextResponse } from "next/server";
import { withAuth, readJson } from "@/lib/api";
import { markNotificationsRead, getUnreadCount } from "@/lib/store";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Marks notifications read. Body `{ ids: [...] }` marks those; `{ all: true }`
 * (or an empty body) marks everything read.
 */
export async function POST(request: Request) {
  return withAuth(async (user) => {
    const body: Record<string, unknown> = await readJson(request).catch(() => ({}));
    const ids = Array.isArray(body.ids)
      ? (body.ids.filter((v: unknown) => typeof v === "string" && UUID_RE.test(v)) as string[])
      : undefined;
    await markNotificationsRead(user.tenantId, user.id, body.all ? undefined : ids);
    return NextResponse.json({ unreadCount: await getUnreadCount(user.tenantId, user.id) });
  });
}
