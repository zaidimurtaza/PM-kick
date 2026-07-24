import { NextResponse } from "next/server";
import { withAuth, readJson, requireUuid, optionalString, notFound } from "@/lib/api";
import { getStory, updateChecklistItem, deleteChecklistItem } from "@/lib/store";
import { teamWriteScope, assertTaskEditable } from "../../../../_lib/team-scope";

async function guard(user: import("@/lib/types").CurrentUser, slug: string, id: string) {
  const { team, role } = await teamWriteScope(user, slug);
  const task = await getStory(id);
  if (!task || task.tenantId !== user.tenantId || task.teamId !== team.id) throw notFound("Task not found");
  assertTaskEditable(role, user, task, ["status"]);
}

/** Toggles/edits a checklist item. */
export async function PATCH(request: Request, { params }: { params: Promise<{ slug: string; id: string; itemId: string }> }) {
  return withAuth(async (user) => {
    const { slug, id, itemId } = await params;
    requireUuid(itemId, "item id");
    await guard(user, slug, id);
    const body = await readJson(request);
    const item = await updateChecklistItem(itemId, user.tenantId, {
      body: optionalString(body.body, "Item", 500),
      done: typeof body.done === "boolean" ? body.done : undefined,
    });
    if (!item) throw notFound("Checklist item not found");
    return NextResponse.json({ item });
  });
}

/** Removes a checklist item. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ slug: string; id: string; itemId: string }> }) {
  return withAuth(async (user) => {
    const { slug, id, itemId } = await params;
    requireUuid(itemId, "item id");
    await guard(user, slug, id);
    const removed = await deleteChecklistItem(itemId, user.tenantId);
    if (!removed) throw notFound("Checklist item not found");
    return NextResponse.json({ deleted: true });
  });
}
