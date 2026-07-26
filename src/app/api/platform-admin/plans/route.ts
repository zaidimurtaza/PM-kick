import { NextResponse } from "next/server";
import { withAuth } from "@/lib/api";
import { assertPlatformAdmin } from "@/lib/platform-admin";
import { listPlanTiers } from "@/lib/db/billing.db.service";

/**
 * GET /api/platform-admin/plans — universal plan tier catalog.
 */
export async function GET() {
  return withAuth(async (user) => {
    assertPlatformAdmin(user);
    const tiers = await listPlanTiers();
    return NextResponse.json({ tiers });
  });
}
