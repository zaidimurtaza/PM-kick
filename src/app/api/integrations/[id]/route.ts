import { getCurrentUser, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import { getIntegrations, updateIntegration } from "@/lib/store";
import { canAccess } from "@/lib/rbac";
import { NextResponse } from "next/server";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  let user;
  try {
    user = await getCurrentUser();
  } catch (e) {
    if (e instanceof NeedsOnboardingError) {
      return NextResponse.json({ needsOnboarding: true }, { status: 403 });
    }
    return unauthorizedResponse();
  }

  if (!canAccess(user.role, "settings")) {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }

  const { id } = await params;
  const integrations = await getIntegrations(user.tenantId);
  const integration = integrations.find(i => i.id === id);
  if (!integration) {
    return NextResponse.json({ error: "Integration not found" }, { status: 404 });
  }

  return NextResponse.json(integration);
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  let user;
  try {
    user = await getCurrentUser();
  } catch (e) {
    if (e instanceof NeedsOnboardingError) {
      return NextResponse.json({ needsOnboarding: true }, { status: 403 });
    }
    return unauthorizedResponse();
  }

  if (!canAccess(user.role, "settings")) {
    return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
  }

  const { id } = await params;
  const body = await request.json();
  const updated = await updateIntegration(id, user.tenantId, { syncStatus: body.syncStatus });
  if (!updated) {
    return NextResponse.json({ error: "Integration not found" }, { status: 404 });
  }

  return NextResponse.json(updated);
}
