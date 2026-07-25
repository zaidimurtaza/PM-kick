import { NextResponse } from "next/server";
import { withAuth, forbidden, readJson, optionalString } from "@/lib/api";
import { canAccess } from "@/lib/rbac";
import { createConversation, deriveTitle, listConversations } from "@/lib/db/agent.db.service";

/**
 * GET /api/agent/conversations — the signed-in user's chat threads, newest
 * first. Threads are private to their owner; the service scopes by user id, so
 * there is nothing to filter here.
 * @returns {Promise<Response>} JSON `{ conversations }`
 */
export async function GET() {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "agent")) throw forbidden();
    const conversations = await listConversations(user.tenantId, user.id);
    return NextResponse.json({ conversations });
  });
}

/**
 * POST /api/agent/conversations — starts a thread.
 *
 * Created lazily by the client on the first send rather than when "New chat" is
 * clicked, so abandoned threads never reach the database. The id comes back
 * before streaming begins, which is what lets the turn be persisted server-side.
 * @param {Request} request - JSON body `{ title?, model? }`
 * @returns {Promise<Response>} JSON `{ conversation }`
 */
export async function POST(request: Request) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "agent")) throw forbidden();

    const body = await readJson(request);
    const title = optionalString(body.title, "title", 200);
    const model = optionalString(body.model, "model", 120);

    const conversation = await createConversation(
      user.tenantId, user.id, deriveTitle(title ?? ""), model ?? null,
    );
    return NextResponse.json({ conversation }, { status: 201 });
  });
}
