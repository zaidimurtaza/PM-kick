import { NextResponse } from "next/server";
import { withAuth, readJson, requireString, notFound } from "@/lib/api";
import { getStory, getComments, createComment, getUsers, onComment } from "@/lib/store";
import { teamReadScope } from "../../../_lib/team-scope";

/** Comment object type for tasks (kept as "story" to match existing rows). */
const OBJECT_TYPE = "story";

/** Lists a task's comments with author names. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team } = await teamReadScope(user, slug);
    const task = await getStory(id);
    if (!task || task.tenantId !== user.tenantId || task.teamId !== team.id) throw notFound("Task not found");

    const [rows, members] = await Promise.all([
      getComments(user.tenantId, OBJECT_TYPE, id),
      getUsers(user.tenantId),
    ]);
    const byId = new Map(members.map(m => [m.id, m.name]));
    return NextResponse.json({ comments: rows.map(c => ({ ...c, authorName: byId.get(c.authorId) ?? "Unknown" })) });
  });
}

/**
 * Posts a comment. Any team member (including a viewer, who may discuss without
 * editing) may comment.
 */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team } = await teamReadScope(user, slug);
    const task = await getStory(id);
    if (!task || task.tenantId !== user.tenantId || task.teamId !== team.id) throw notFound("Task not found");

    const body = await readJson(request);
    const text = requireString(body.body, "Comment", 5000);
    const comment = await createComment(user.tenantId, {
      objectType: OBJECT_TYPE, objectId: id, authorId: user.id, body: text,
    });
    // Notify watchers + @mentioned users; best-effort.
    try {
      await onComment(user.tenantId, task, text, user.id);
    } catch (e) {
      console.error("[notify] comment:", e);
    }
    return NextResponse.json({ comment: { ...comment, authorName: user.name } }, { status: 201 });
  });
}
