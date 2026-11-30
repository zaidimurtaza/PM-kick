import { NextResponse } from "next/server";
import { getCurrentUser, setActiveOrgId, unauthorizedResponse } from "@/lib/auth";
import { getUserOrganizations } from "@/lib/db/org.db.service";

/**
 * Lists the caller's organizations, marking the active one.
 */
export async function GET() {
  let user;
  try {
    user = await getCurrentUser();
  } catch {
    return unauthorizedResponse();
  }
  const orgs = await getUserOrganizations(user.id);
  return NextResponse.json({
    organizations: orgs.map(o => ({ id: o.id, name: o.name, slug: o.slug, orgRole: o.orgRole, active: o.id === user.tenantId })),
  });
}

/**
 * Switches the active organization. Only organizations the caller belongs to
 * are accepted; everything else keeps resolving roles from the active org.
 */
export async function POST(request: Request) {
  let user;
  try {
    user = await getCurrentUser();
  } catch {
    return unauthorizedResponse();
  }
  const body = await request.json().catch(() => ({}));
  const orgId = typeof body.orgId === "string" ? body.orgId : "";
  const orgs = await getUserOrganizations(user.id);
  const target = orgs.find(o => o.id === orgId);
  if (!target) return NextResponse.json({ error: "You are not a member of that workspace" }, { status: 403 });
  await setActiveOrgId(target.id);
  return NextResponse.json({ ok: true, organization: { id: target.id, name: target.name } });
}
