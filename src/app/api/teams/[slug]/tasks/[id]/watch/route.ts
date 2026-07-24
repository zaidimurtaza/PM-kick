import { NextResponse } from "next/server";
import { withAuth, notFound } from "@/lib/api";
import { getStory, addWatcher, removeWatcher } from "@/lib/store";
import { teamReadScope } from "../../../_lib/team-scope";

/** Subscribe the caller to a task's notifications. */
export async function POST(_req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team } = await teamReadScope(user, slug);
    const task = await getStory(id);
    if (!task || task.tenantId !== user.tenantId || task.teamId !== team.id) throw notFound("Task not found");
    await addWatcher(user.tenantId, id, user.id);
    return NextResponse.json({ watching: true });
  });
}

/** Unsubscribe the caller. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team } = await teamReadScope(user, slug);
    const task = await getStory(id);
    if (!task || task.tenantId !== user.tenantId || task.teamId !== team.id) throw notFound("Task not found");
    await removeWatcher(user.tenantId, id, user.id);
    return NextResponse.json({ watching: false });
  });
}
