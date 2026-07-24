import { NextResponse } from "next/server";
import { withAuth, readJson, requireUuid, notFound, badRequest } from "@/lib/api";
import { getStory, getTaskFiles, linkTaskFile } from "@/lib/store";
import { teamReadScope, teamWriteScope } from "../../../_lib/team-scope";

/** Lists files attached to a task. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team } = await teamReadScope(user, slug);
    const task = await getStory(id);
    if (!task || task.tenantId !== user.tenantId || task.teamId !== team.id) throw notFound("Task not found");
    return NextResponse.json({ files: await getTaskFiles(id, user.tenantId) });
  });
}

/** Attaches an existing file node (by id) to this task. */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team } = await teamWriteScope(user, slug);
    const task = await getStory(id);
    if (!task || task.tenantId !== user.tenantId || task.teamId !== team.id) throw notFound("Task not found");

    const body = await readJson(request);
    const fileNodeId = requireUuid(body.fileNodeId, "fileNodeId");
    try {
      const file = await linkTaskFile(user.tenantId, id, fileNodeId, user.id);
      return NextResponse.json({ file }, { status: 201 });
    } catch (e) {
      throw badRequest(e instanceof Error ? e.message : "Could not attach file");
    }
  });
}
