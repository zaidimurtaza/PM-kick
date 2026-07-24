import { NextResponse } from "next/server";
import { withAuth, readJson, requireString, notFound } from "@/lib/api";
import { getStory, getChecklist, addChecklistItem } from "@/lib/store";
import { teamReadScope, teamWriteScope, assertTaskEditable } from "../../../_lib/team-scope";

/** Lists a task's checklist items. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team } = await teamReadScope(user, slug);
    const task = await getStory(id);
    if (!task || task.tenantId !== user.tenantId || task.teamId !== team.id) throw notFound("Task not found");
    return NextResponse.json({ items: await getChecklist(user.tenantId, id) });
  });
}

/** Adds a checklist item. Contributors may edit their own task's checklist. */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team, role } = await teamWriteScope(user, slug);
    const task = await getStory(id);
    if (!task || task.tenantId !== user.tenantId || task.teamId !== team.id) throw notFound("Task not found");
    assertTaskEditable(role, user, task, ["status"]); // own-task rule for contributors
    const body = await readJson(request);
    const item = await addChecklistItem(user.tenantId, id, requireString(body.body, "Item", 500));
    return NextResponse.json({ item }, { status: 201 });
  });
}
