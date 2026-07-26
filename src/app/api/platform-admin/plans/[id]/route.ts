import { NextResponse } from "next/server";
import { withAuth, badRequest } from "@/lib/api";
import { assertPlatformAdmin } from "@/lib/platform-admin";
import { updatePlanTier } from "@/lib/db/billing.db.service";

/**
 * PATCH /api/platform-admin/plans/[id] — update a plan tier's default limits.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withAuth(async (user) => {
    assertPlatformAdmin(user);
    const { id } = await params;

    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      throw badRequest("Invalid JSON");
    }

    const tier = await updatePlanTier(id, {
      name: typeof body.name === "string" ? body.name : undefined,
      description: typeof body.description === "string" ? body.description : undefined,
      maxMembers: body.maxMembers === null ? null : typeof body.maxMembers === "number" ? body.maxMembers : undefined,
      maxTeams: body.maxTeams === null ? null : typeof body.maxTeams === "number" ? body.maxTeams : undefined,
      maxProjects: body.maxProjects === null ? null : typeof body.maxProjects === "number" ? body.maxProjects : undefined,
      maxAgentTokensMonthly: body.maxAgentTokensMonthly === null ? null
        : typeof body.maxAgentTokensMonthly === "number" ? body.maxAgentTokensMonthly : undefined,
      agentEnabled: typeof body.agentEnabled === "boolean" ? body.agentEnabled : undefined,
    });

    if (!tier) throw badRequest("Plan tier not found");
    return NextResponse.json({ tier });
  });
}
