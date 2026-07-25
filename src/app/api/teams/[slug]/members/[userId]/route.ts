import { NextResponse } from "next/server";
import { withAuth, requireUuid, notFound, badRequest } from "@/lib/api";
import { removeTeamMember } from "@/lib/store";
import { teamLeadScope } from "../../_lib/team-scope";

/** Removes a member from the team. Lead/admin only. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ slug: string; userId: string }> }) {
  return withAuth(async (user) => {
    const { slug, userId } = await params;
    requireUuid(userId, "user id");
    const { team } = await teamLeadScope(user, slug);
    try {
      const removed = await removeTeamMember(team.id, userId);
      if (!removed) throw notFound("Not a member of this team");
    } catch (e) {
      if (e instanceof Error && /last one/.test(e.message)) throw badRequest(e.message);
      throw e;
    }
    return NextResponse.json({ deleted: true });
  });
}
