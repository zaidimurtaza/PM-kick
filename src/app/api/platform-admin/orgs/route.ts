import { NextResponse } from "next/server";
import { withAuth } from "@/lib/api";
import { assertPlatformAdmin } from "@/lib/platform-admin";
import { listPlatformOrgs } from "@/lib/db/billing.db.service";

/**
 * GET /api/platform-admin/orgs — all workspaces with billing, limits, and usage.
 */
export async function GET() {
  return withAuth(async (user) => {
    assertPlatformAdmin(user);
    const orgs = await listPlatformOrgs();
    return NextResponse.json({ orgs });
  });
}
