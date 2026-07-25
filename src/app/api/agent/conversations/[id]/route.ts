import { NextResponse } from "next/server";
import { withAuth, forbidden, notFound, readJson, requireString, requireUuid } from "@/lib/api";
import { canAccess } from "@/lib/rbac";
import {
  deleteConversation, getConversation, listMessages, updateConversation,
} from "@/lib/db/agent.db.service";

/**
 * GET /api/agent/conversations/[id] — one thread with its full message history,
 * rehydrated into the AI SDK's UIMessage shape so the client can drop it
 * straight into `useChat`.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "agent")) throw forbidden();
    const { id } = await params;
    const conversationId = requireUuid(id, "id");

    const conversation = await getConversation(conversationId, user.tenantId, user.id);
    if (!conversation) throw notFound("Conversation not found");

    const rows = await listMessages(conversationId, user.tenantId, user.id);
    return NextResponse.json({
      conversation,
      messages: rows.map(m => ({
        id: m.id,
        role: m.role,
        parts: m.parts,
        metadata: m.metadata ?? undefined,
      })),
    });
  });
}

/**
 * PATCH /api/agent/conversations/[id] — rename a thread.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "agent")) throw forbidden();
    const { id } = await params;
    const conversationId = requireUuid(id, "id");

    const body = await readJson(request);
    const title = requireString(body.title, "title", 200);

    const ok = await updateConversation(conversationId, user.tenantId, user.id, { title });
    if (!ok) throw notFound("Conversation not found");
    return NextResponse.json({ id: conversationId, title });
  });
}

/**
 * DELETE /api/agent/conversations/[id] — remove a thread and its messages.
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "agent")) throw forbidden();
    const { id } = await params;
    const conversationId = requireUuid(id, "id");

    const ok = await deleteConversation(conversationId, user.tenantId, user.id);
    if (!ok) throw notFound("Conversation not found");
    return NextResponse.json({ deleted: true });
  });
}
