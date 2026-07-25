import { NextResponse } from "next/server";
import { withAuth, readJson, requireUuid, notFound, badRequest } from "@/lib/api";
import { getStory, getTaskFiles, linkTaskFile } from "@/lib/store";
import { uploadTaskFile } from "@/lib/files.service";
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

/**
 * Attaches a file to a task — either by uploading new media (multipart) or by
 * linking an existing file node (JSON `{fileNodeId}`).
 */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team } = await teamWriteScope(user, slug);
    const task = await getStory(id);
    if (!task || task.tenantId !== user.tenantId || task.teamId !== team.id) throw notFound("Task not found");

    const contentType = request.headers.get("content-type") || "";

    // Upload path — drag/drop or paste media straight onto the task.
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) throw badRequest("file is required");
      const buffer = Buffer.from(await file.arrayBuffer());
      try {
        await uploadTaskFile({
          tenantId: user.tenantId, teamId: team.id, taskId: id,
          fileName: file.name, mimeType: file.type || "application/octet-stream",
          data: buffer, userId: user.id,
        });
      } catch (e) {
        throw badRequest(e instanceof Error ? e.message : "Upload failed");
      }
      return NextResponse.json({ files: await getTaskFiles(id, user.tenantId) }, { status: 201 });
    }

    // Link path — attach an existing file by id.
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
