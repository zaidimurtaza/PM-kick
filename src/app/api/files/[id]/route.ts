import { NextResponse } from "next/server";
import { getCurrentUser, forbiddenResponse, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import { getFileNode, getUser } from "@/lib/store";
import { canAccess } from "@/lib/rbac";
import { removeFileNode, renameNode, canDeleteFile, canMutateFiles } from "@/lib/files.service";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  let user;
  try {
    user = await getCurrentUser();
  } catch (e) {
    if (e instanceof NeedsOnboardingError) {
      return NextResponse.json({ needsOnboarding: true }, { status: 403 });
    }
    return unauthorizedResponse();
  }

  if (!canAccess(user.role, "files")) return forbiddenResponse();
  const { id } = await params;
  const node = await getFileNode(id);
  if (!node || node.tenantId !== user.tenantId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const uploader = node.uploadedById ? await getUser(node.uploadedById) : undefined;
  return NextResponse.json({
    ...node,
    uploaderName: uploader?.name,
    canDelete: canDeleteFile(user.role, node, user.id),
  });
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

  if (!canAccess(user.role, "files") || !canMutateFiles(user.role)) return forbiddenResponse();
  const { id } = await params;
  const body = await request.json();
  try {
    const updated = await renameNode(id, user.tenantId, body.name);
    return NextResponse.json(updated);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  let user;
  try {
    user = await getCurrentUser();
  } catch (e) {
    if (e instanceof NeedsOnboardingError) {
      return NextResponse.json({ needsOnboarding: true }, { status: 403 });
    }
    return unauthorizedResponse();
  }

  if (!canAccess(user.role, "files")) return forbiddenResponse();
  const { id } = await params;
  const node = await getFileNode(id);
  if (!node || node.tenantId !== user.tenantId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!canDeleteFile(user.role, node, user.id)) {
    return forbiddenResponse("You cannot delete this item");
  }
  try {
    await removeFileNode(id, user.tenantId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
  }
}
