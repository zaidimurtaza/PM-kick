import { NextResponse } from "next/server";
import { getCurrentUser, forbiddenResponse, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import { getFileNode, getProject, getUser } from "@/lib/store";
import { canAccess } from "@/lib/rbac";
import { assertTeamAccess, toErrorResponse, forbidden } from "@/lib/api";
import { removeFileNode, renameNode, canDeleteFile, canMutateFiles } from "@/lib/files.service";
import type { CurrentUser, FileNode } from "@/lib/types";

/**
 * Enforces the file's TEAM membership on top of the tenant/role gate. A file is
 * owned by a team directly (`teamId`) or through its project; the caller must
 * belong to that team (org admins pass via `assertTeamAccess`). A file with
 * neither — which shouldn't occur — is treated as org-admin-only.
 * @param {CurrentUser} user - Session user
 * @param {FileNode} node - Resolved, tenant-verified file node
 * @returns {Promise<Response|null>} A 403 response when denied, else null
 */
async function enforceFileTeam(user: CurrentUser, node: FileNode): Promise<Response | null> {
  let teamId = node.teamId;
  if (!teamId && node.projectId) {
    const project = await getProject(node.projectId);
    if (project && project.tenantId === user.tenantId) teamId = project.teamId;
  }
  try {
    if (teamId) {
      assertTeamAccess(user, teamId);
    } else if (!(user.orgRole === "org_admin" || user.role === "admin")) {
      throw forbidden("You do not have access to this file");
    }
  } catch (e) {
    return toErrorResponse(e);
  }
  return null;
}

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
  const denied = await enforceFileTeam(user, node);
  if (denied) return denied;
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
  const node = await getFileNode(id);
  if (!node || node.tenantId !== user.tenantId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const denied = await enforceFileTeam(user, node);
  if (denied) return denied;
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
  const denied = await enforceFileTeam(user, node);
  if (denied) return denied;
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
