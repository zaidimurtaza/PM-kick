import { NextResponse } from "next/server";
import { withAuth, requireUuid, notFound } from "@/lib/api";
import { getStory, unlinkTaskFile } from "@/lib/store";
import { teamWriteScope } from "../../../../_lib/team-scope";

/** Detaches a file from a task (the file itself is untouched). */
export async function DELETE(_req: Request, { params }: { params: Promise<{ slug: string; id: string; linkId: string }> }) {
  return withAuth(async (user) => {
    const { slug, id, linkId } = await params;
    const { team } = await teamWriteScope(user, slug);
    requireUuid(linkId, "attachment id");
    const task = await getStory(id);
    if (!task || task.tenantId !== user.tenantId || task.teamId !== team.id) throw notFound("Task not found");
    const removed = await unlinkTaskFile(linkId, user.tenantId);
    if (!removed) throw notFound("Attachment not found");
    return NextResponse.json({ deleted: true });
  });
}
