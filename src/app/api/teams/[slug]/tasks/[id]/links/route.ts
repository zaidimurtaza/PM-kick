import { NextResponse } from "next/server";
import { withAuth, readJson, requireEnum, badRequest, notFound } from "@/lib/api";
import { getStory, getStoryByKey, createTaskLink, getTaskLinks } from "@/lib/store";
import type { TaskLinkType } from "@/lib/types";
import { teamReadScope, teamWriteScope } from "../../../_lib/team-scope";

const LINK_TYPES: readonly TaskLinkType[] = ["relates_to", "blocks", "duplicates"];

/** Lists a task's links (both directions). */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team } = await teamReadScope(user, slug);
    const task = await getStory(id);
    if (!task || task.tenantId !== user.tenantId || task.teamId !== team.id) throw notFound("Task not found");
    return NextResponse.json({ links: await getTaskLinks(id, user.tenantId) });
  });
}

/**
 * Links this task to another. The target is given by `targetKey` (ENG-12) or
 * `targetTaskId`; cross-team links within the org are allowed.
 */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  return withAuth(async (user) => {
    const { slug, id } = await params;
    const { team } = await teamWriteScope(user, slug);
    const task = await getStory(id);
    if (!task || task.tenantId !== user.tenantId || task.teamId !== team.id) throw notFound("Task not found");

    const body = await readJson(request);
    const type = requireEnum(body.type, LINK_TYPES, "type");

    let targetId = typeof body.targetTaskId === "string" ? body.targetTaskId : "";
    if (!targetId && typeof body.targetKey === "string") {
      const target = await getStoryByKey(user.tenantId, body.targetKey);
      if (!target) throw badRequest(`No task with key ${body.targetKey}`);
      targetId = target.id;
    }
    if (!targetId) throw badRequest("Provide targetKey or targetTaskId");

    try {
      const link = await createTaskLink(user.tenantId, id, targetId, type, user.id);
      return NextResponse.json({ link }, { status: 201 });
    } catch (e) {
      throw badRequest(e instanceof Error ? e.message : "Could not create link");
    }
  });
}
