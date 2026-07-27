import { NextResponse } from "next/server";
import {
  getFileProjects, listFileChildren, getFileNode, getUser, getFileBreadcrumb,
  ensureProjectRoot, getTeamBySlug, ensureTeamRoot, listTeamFileChildren, getProject, type FileNode,
} from "@/lib/store";
import { canAccess } from "@/lib/rbac";
import {
  createProjectFolder, createTeamFolder, uploadProjectFile, uploadTeamFile, canMutateFiles,
  prepareUpload, finalizeUpload,
} from "@/lib/files.service";
import {
  withAuth, readJson, requireString, requireUuid, optionalUuid, forbidden, notFound, badRequest,
  assertTeamAccess,
} from "@/lib/api";

/**
 * GET — list projects or folder children. POST — create folder or upload file.
 */
export async function GET(request: Request) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "files")) throw forbidden();

    const url = new URL(request.url);
    const teamSlug = url.searchParams.get("team");
    const projectId = url.searchParams.get("projectId");
    const parentId = url.searchParams.get("parentId");

    if (teamSlug) {
      const team = await getTeamBySlug(user.tenantId, teamSlug);
      if (!team) throw notFound("Team not found");
      assertTeamAccess(user, team.id);

      const rootId = await ensureTeamRoot(user.tenantId, team.id, user.id);
      if (!projectId) {
        return NextResponse.json({
          projects: [{ projectId: team.id, projectName: team.name, rootId, teamMode: true }],
        });
      }
      if (projectId !== team.id) throw badRequest("Invalid team scope");

      const folderId = parentId ? requireUuid(parentId, "parentId") : rootId;
      const folder = await getFileNode(folderId);
      if (!folder || folder.tenantId !== user.tenantId || folder.teamId !== team.id) {
        throw notFound("Folder not found");
      }
      const [rawItems, rawBreadcrumb] = await Promise.all([
        listTeamFileChildren(user.tenantId, team.id, folderId),
        getFileBreadcrumb(user.tenantId, folderId),
      ]);
      return NextResponse.json({
        projectId: team.id,
        folderId,
        rootId,
        folder: await enrichNode(folder),
        breadcrumb: await enrichAll(rawBreadcrumb),
        items: await enrichAll(rawItems),
        canUpload: canMutateFiles(user.role),
        teamMode: true,
      });
    }

    if (!projectId) {
      // The browser expects projectId/rootId per entry; returning bare {id,name}
      // left it reading undefined and never loading a folder.
      const projects = await getFileProjects(user.tenantId);
      const visible = projects.filter(p => user.orgRole === "org_admin" || user.teamIds.includes(p.team_id));
      return NextResponse.json({
        projects: visible.map(p => ({ projectId: p.id, projectName: p.name, rootId: null })),
      });
    }

    requireUuid(projectId, "projectId");
    const project = await getProject(projectId);
    if (!project || project.tenantId !== user.tenantId) throw notFound("Project not found");
    assertTeamAccess(user, project.teamId);

    const rootId = await ensureProjectRoot(user.tenantId, projectId, user.id);
    const folderId = parentId ? requireUuid(parentId, "parentId") : rootId;
    const folder = await getFileNode(folderId);
    if (!folder || folder.tenantId !== user.tenantId || folder.projectId !== projectId) {
      throw notFound("Folder not found");
    }

    const [rawItems, rawBreadcrumb] = await Promise.all([
      listFileChildren(user.tenantId, projectId, folderId),
      getFileBreadcrumb(user.tenantId, folderId),
    ]);

    return NextResponse.json({
      projectId,
      folderId,
      rootId,
      folder: await enrichNode(folder),
      breadcrumb: await enrichAll(rawBreadcrumb),
      items: await enrichAll(rawItems),
      canUpload: canMutateFiles(user.role),
    });
  });
}

export async function POST(request: Request) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "files")) throw forbidden();
    if (!canMutateFiles(user.role)) throw forbidden("You cannot upload files");

    const contentType = request.headers.get("content-type") || "";

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const teamSlug = new URL(request.url).searchParams.get("team");
      const file = form.get("file");
      if (!(file instanceof File)) throw badRequest("file is required");
      const buffer = Buffer.from(await file.arrayBuffer());
      const parentId = form.get("parentId") ? requireUuid(form.get("parentId"), "parentId") : null;

      if (teamSlug) {
        const team = await getTeamBySlug(user.tenantId, teamSlug);
        if (!team) throw notFound("Team not found");
        assertTeamAccess(user, team.id);
        const node = await uploadTeamFile({
          tenantId: user.tenantId,
          teamId: team.id,
          parentId,
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          data: buffer,
          userId: user.id,
        });
        return NextResponse.json({ item: await enrichNode(node) }, { status: 201 });
      }

      const projectId = requireUuid(form.get("projectId"), "projectId");
      const project = await getProject(projectId);
      if (!project || project.tenantId !== user.tenantId) throw notFound("Project not found");
      assertTeamAccess(user, project.teamId);

      const node = await uploadProjectFile({
        tenantId: user.tenantId,
        projectId,
        parentId,
        fileName: file.name,
        mimeType: file.type || "application/octet-stream",
        data: buffer,
        userId: user.id,
      });
      return NextResponse.json({ item: await enrichNode(node) }, { status: 201 });
    }

    const body = await readJson(request);
    const teamSlug = new URL(request.url).searchParams.get("team");

    // The team browser posts the team id in `projectId`, so `?team=` is what
    // tells the two scopes apart. Without it a team folder/upload resolved to no
    // project and failed with "Project not found".
    let scope: { projectId: string | null; teamId: string | null };
    if (teamSlug) {
      const team = await getTeamBySlug(user.tenantId, teamSlug);
      if (!team) throw notFound("Team not found");
      assertTeamAccess(user, team.id);
      scope = { projectId: null, teamId: team.id };
    } else {
      const projectId = requireUuid(body.projectId, "projectId");
      const project = await getProject(projectId);
      if (!project || project.tenantId !== user.tenantId) throw notFound("Project not found");
      assertTeamAccess(user, project.teamId);
      scope = { projectId, teamId: null };
    }
    const parentId = optionalUuid(body.parentId, "parentId") ?? null;

    if (body.action === "createFolder") {
      const name = requireString(body.name, "name", 120);
      const node = scope.teamId
        ? await createTeamFolder({ tenantId: user.tenantId, teamId: scope.teamId, parentId, name, userId: user.id })
        : await createProjectFolder({ tenantId: user.tenantId, projectId: scope.projectId!, parentId, name, userId: user.id });
      return NextResponse.json({ item: await enrichNode(node) }, { status: 201 });
    }

    // Direct-to-storage upload: the browser asks for a signed URL, writes the
    // bytes to storage itself, then registers the file. Bytes never pass through
    // this route, which is capped at the platform's 4.5MB request-body limit.
    if (body.action === "createUploadUrl") {
      const ticket = await asBadRequest(() => prepareUpload({
        tenantId: user.tenantId,
        projectId: scope.projectId,
        teamId: scope.teamId,
        parentId,
        fileName: requireString(body.name, "name", 255),
        mimeType: typeof body.mimeType === "string" ? body.mimeType : "",
        sizeBytes: Number(body.sizeBytes),
        userId: user.id,
      }));
      return NextResponse.json(ticket);
    }

    if (body.action === "finalizeUpload") {
      const node = await asBadRequest(() => finalizeUpload({
        tenantId: user.tenantId,
        ticket: requireString(body.ticket, "ticket", 4000),
        signature: requireString(body.signature, "signature", 200),
        userId: user.id,
      }));
      return NextResponse.json({ item: await enrichNode(node) }, { status: 201 });
    }

    throw badRequest("Unknown action");
  });
}

/**
 * Surfaces upload validation messages ("File type not allowed", "Upload did not
 * complete") to the browser instead of the generic 500 a bare Error maps to.
 * @param {() => Promise<T>} fn - Service call
 * @returns {Promise<T>} Result
 */
async function asBadRequest<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    // Only plain `new Error(...)` from the service layer — ApiError keeps its
    // status and driver errors keep their existing mapping.
    if (e instanceof Error && e.constructor === Error) throw badRequest(e.message);
    throw e;
  }
}

/**
 * Enriches a file node with uploader display fields.
 * @param {FileNode | null} node - File node
 * @returns {Promise<object|null>} Enriched node
 */
async function enrichNode(node: FileNode | null) {
  if (!node) return null;
  const uploader = node.uploadedById ? await getUser(node.uploadedById) : undefined;
  return {
    ...node,
    uploaderName: uploader?.name,
    uploaderInitials: uploader?.name.split(" ").map(n => n[0]).join("").slice(0, 2),
  };
}

/** Enriches a list, resolving each uploader once instead of per row. */
async function enrichAll(nodes: FileNode[]) {
  const ids = [...new Set(nodes.map(n => n.uploadedById).filter(Boolean) as string[])];
  const users = await Promise.all(ids.map(id => getUser(id)));
  const byId = new Map(ids.map((id, i) => [id, users[i]]));
  return nodes.map(node => {
    const uploader = node.uploadedById ? byId.get(node.uploadedById) : undefined;
    return {
      ...node,
      uploaderName: uploader?.name,
      uploaderInitials: uploader?.name.split(" ").map(n => n[0]).join("").slice(0, 2),
    };
  });
}
