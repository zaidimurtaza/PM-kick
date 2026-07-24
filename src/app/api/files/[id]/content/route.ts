import { NextResponse } from "next/server";
import mammoth from "mammoth";
import { getCurrentUser, forbiddenResponse, unauthorizedResponse, NeedsOnboardingError } from "@/lib/auth";
import { getFileNode, getProject, setFileStorageKey } from "@/lib/store";
import { canAccess } from "@/lib/rbac";
import { assertTeamAccess, toErrorResponse, forbidden } from "@/lib/api";
import { downloadFromStorage } from "@/lib/storage.service";
import { readFileForNode, repairStorageKey } from "@/lib/file-storage";
import { parseCsv } from "@/lib/csv-parse";
import { isInlineSafeMime, normalizeMime } from "@/lib/files.service";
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

const CODE_EXTENSIONS = new Set([
  "ts", "tsx", "js", "jsx", "py", "go", "rs", "java", "css", "scss", "html", "xml", "yaml", "yml", "sql", "sh",
]);

/**
 * Returns lowercase file extension from a filename.
 * @param {string} name - File name
 * @returns {string | undefined} Extension without dot
 */
function fileExtension(name: string): string | undefined {
  const parts = name.split(".");
  if (parts.length < 2) return undefined;
  return parts.pop()?.toLowerCase();
}

/**
 * Serves raw file bytes or preview payloads by type.
 */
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

  if (!canAccess(user.role, "files")) return forbiddenResponse();
  const { id } = await params;
  const node = await getFileNode(id);
  if (!node || node.tenantId !== user.tenantId || node.kind !== "file") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const denied = await enforceFileTeam(user, node);
  if (denied) return denied;

  let data: Buffer | null = null;
  if (node.storageKey?.includes("/")) {
    try {
      data = await downloadFromStorage(node.storageKey);
    } catch {
      data = null;
    }
  }
  if (!data) {
    data = readFileForNode(node);
  }
  if (!data) {
    const repaired = repairStorageKey(node);
    if (repaired) {
      await setFileStorageKey(node.id, repaired);
      node.storageKey = repaired;
      data = readFileForNode(node);
    }
  }
  if (!data) {
    return NextResponse.json({ error: "File missing on disk" }, { status: 404 });
  }

  const url = new URL(request.url);
  const mode = url.searchParams.get("mode") || "raw";
  const mime = node.mimeType || "application/octet-stream";
  const ext = fileExtension(node.name);
  const text = data.toString("utf-8");

  if (mode === "preview") {
    if (ext === "csv" || mime === "text/csv" || mime === "application/csv") {
      const parsed = parseCsv(text);
      return NextResponse.json({ type: "csv", ...parsed });
    }

    if (ext === "json" || mime === "application/json") {
      try {
        const parsed = JSON.parse(text);
        return NextResponse.json({
          type: "json",
          parsed,
          formatted: JSON.stringify(parsed, null, 2),
        });
      } catch {
        return NextResponse.json({ type: "text", content: text, subtype: "code", language: "JSON" });
      }
    }

    if (ext === "md" || ext === "markdown") {
      return NextResponse.json({ type: "text", content: text, subtype: "markdown" });
    }

    if (mime.startsWith("text/") || mime === "application/xml") {
      const subtype = ext && CODE_EXTENSIONS.has(ext) ? "code" : "plain";
      return NextResponse.json({
        type: "text",
        content: text,
        subtype,
        language: ext?.toUpperCase(),
      });
    }

    if (mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || ext === "docx") {
      try {
        const result = await mammoth.convertToHtml({ buffer: data });
        return NextResponse.json({ type: "document", content: result.value, name: node.name });
      } catch {
        return NextResponse.json({ type: "unsupported", mime, name: node.name });
      }
    }
    if (
      mime === "application/vnd.openxmlformats-officedocument.presentationml.presentation" ||
      mime === "application/vnd.ms-powerpoint"
    ) {
      return NextResponse.json({
        type: "office",
        variant: "presentation",
        name: node.name,
        message: "PowerPoint preview opens best in desktop Office. Download to view slides.",
      });
    }
    if (
      mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
      mime === "application/vnd.ms-excel"
    ) {
      return NextResponse.json({
        type: "office",
        variant: "spreadsheet",
        name: node.name,
        message: "Excel preview opens best in desktop Office. Download to view sheets.",
      });
    }
    // Only advertise an embed for types the byte route will still serve inline —
    // an SVG or HTML "image" now downloads instead, so embedding it would render
    // a broken frame.
    if (isInlineSafeMime(mime)) {
      return NextResponse.json({ type: "embed", mime: normalizeMime(mime), url: `/api/files/${id}/content` });
    }
    return NextResponse.json({ type: "unsupported", mime, name: node.name });
  }

  // The stored MIME came from the uploader's browser. Reflecting it with
  // `inline` on our own origin let a `text/html` or `image/svg+xml` upload run
  // script under the app's CSP (which allows 'self' and 'unsafe-inline'), so
  // only the known-safe render types keep their type and stay inline; anything
  // else is forced to download as opaque bytes. `nosniff` stops the browser
  // second-guessing either decision.
  const inlineSafe = isInlineSafeMime(mime);
  const headers = new Headers();
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Length", String(data.length));
  const filename = encodeURIComponent(node.name);
  if (mode !== "download" && inlineSafe) {
    headers.set("Content-Type", normalizeMime(mime));
    headers.set("Content-Disposition", `inline; filename="${filename}"`);
  } else {
    headers.set("Content-Type", "application/octet-stream");
    headers.set("Content-Disposition", `attachment; filename="${filename}"`);
  }
  return new NextResponse(new Uint8Array(data), { headers });
}
