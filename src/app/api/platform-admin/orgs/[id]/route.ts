import { NextResponse } from "next/server";
import { withAuth, badRequest, requireUuid } from "@/lib/api";
import { assertPlatformAdmin } from "@/lib/platform-admin";
import { updateOrgBilling } from "@/lib/db/billing.db.service";
import type { BillingStatus } from "@/lib/billing/types";

const STATUSES = new Set<BillingStatus>(["free", "trial", "paid", "suspended"]);

/**
 * PATCH /api/platform-admin/orgs/[id] — update org billing overrides.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withAuth(async (user) => {
    assertPlatformAdmin(user);
    const { id } = await params;
    const orgId = requireUuid(id, "id");

    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      throw badRequest("Invalid JSON");
    }

    if (body.billingStatus != null && !STATUSES.has(body.billingStatus as BillingStatus)) {
      throw badRequest("Invalid billingStatus");
    }

    const org = await updateOrgBilling(orgId, {
      planTierId: typeof body.planTierId === "string" ? body.planTierId : undefined,
      billingStatus: body.billingStatus as BillingStatus | undefined,
      isPaid: typeof body.isPaid === "boolean" ? body.isPaid : undefined,
      allowOverages: typeof body.allowOverages === "boolean" ? body.allowOverages : undefined,
      overrideMaxMembers: body.overrideMaxMembers === null ? null
        : typeof body.overrideMaxMembers === "number" ? body.overrideMaxMembers : undefined,
      overrideMaxTeams: body.overrideMaxTeams === null ? null
        : typeof body.overrideMaxTeams === "number" ? body.overrideMaxTeams : undefined,
      overrideMaxProjects: body.overrideMaxProjects === null ? null
        : typeof body.overrideMaxProjects === "number" ? body.overrideMaxProjects : undefined,
      overrideMaxAgentTokensMonthly: body.overrideMaxAgentTokensMonthly === null ? null
        : typeof body.overrideMaxAgentTokensMonthly === "number" ? body.overrideMaxAgentTokensMonthly : undefined,
      overrideAgentEnabled: body.overrideAgentEnabled === null ? null
        : typeof body.overrideAgentEnabled === "boolean" ? body.overrideAgentEnabled : undefined,
      adminNotes: typeof body.adminNotes === "string" ? body.adminNotes : undefined,
    }, user.id);

    if (!org) throw badRequest("Organization not found");
    return NextResponse.json({ org });
  });
}
