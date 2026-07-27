import type { Role } from "./types";
import {
  getFileNode, listFileChildren, listTeamFileChildren, createFolder, createFileRecord,
  deleteFileSubtree, renameFileNode, getProject, ensureProjectRoot, ensureTeamRoot,
  setFileStorageKey, linkTaskFile,
  type FileNode,
} from "./store";
import { sanitizeFileName } from "./file-storage";
import {
  uploadToStorage, deleteFromStorage, createSignedUpload, getStorageObjectSize,
} from "./storage.service";
import { createHmac, randomUUID, timingSafeEqual } from "crypto";

export const MAX_FILE_BYTES = 50 * 1024 * 1024;

const ALLOWED_MIME_PREFIXES = ["image/", "video/", "text/"];
const ALLOWED_MIME_EXACT = new Set([
  "application/pdf",
  "application/json",
  "application/msword",
  "application/vnd.ms-powerpoint",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/octet-stream",
]);

/**
 * Whether role can upload and create folders in Files.
 * @param {Role} role - User role
 * @returns {boolean} Can mutate files
 */
export function canMutateFiles(role: Role): boolean {
  return role === "pm" || role === "engineer" || role === "admin";
}

/**
 * Whether role can delete a file node.
 * @param {Role} role - User role
 * @param {FileNode} node - Target node
 * @param {string} userId - Current user id
 * @returns {boolean} Can delete
 */
export function canDeleteFile(role: Role, node: FileNode, userId: string): boolean {
  if (role === "admin" || role === "pm") return true;
  if (node.kind === "file" && node.uploadedById === userId) return true;
  return false;
}

/**
 * MIME types the browser will execute as active content. The `text/` and
 * `image/` prefixes above otherwise wave through `text/html` and
 * `image/svg+xml`, which are scriptable documents, not documents.
 */
const ACTIVE_CONTENT_MIME = new Set([
  "text/html",
  "text/htm",
  "text/javascript",
  "text/ecmascript",
  "text/xsl",
  "image/svg+xml",
  "image/svg",
  "application/xhtml+xml",
  "application/javascript",
  "application/ecmascript",
  "application/x-javascript",
]);

/**
 * MIME types safe to return with `Content-Disposition: inline` on the app's own
 * origin. Anything outside this set is served as a download with a neutral
 * content type — echoing the uploader's MIME back inline turned any upload into
 * stored XSS against every signed-in user.
 */
const INLINE_SAFE_MIME = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
  "image/x-icon",
  "image/vnd.microsoft.icon",
  "video/mp4",
  "video/webm",
  "video/ogg",
  "video/quicktime",
  "audio/mpeg",
  "audio/mp4",
  "audio/ogg",
  "audio/wav",
  "audio/webm",
]);

/**
 * Normalizes a stored MIME to bare `type/subtype`, lowercased. Uploaders can
 * send parameters (`text/html; charset=utf-8`) that would defeat a set lookup.
 * @param {string | undefined} mimeType - Raw MIME
 * @returns {string} Normalized MIME
 */
export function normalizeMime(mimeType: string | undefined): string {
  return (mimeType ?? "").split(";")[0]!.trim().toLowerCase();
}

/**
 * Whether the file may be rendered inline on our origin rather than forced to
 * download.
 * @param {string | undefined} mimeType - Stored MIME
 * @returns {boolean} Safe to serve inline
 */
export function isInlineSafeMime(mimeType: string | undefined): boolean {
  return INLINE_SAFE_MIME.has(normalizeMime(mimeType));
}

/**
 * Validates MIME type for upload.
 * @param {string} mimeType - Detected MIME type
 * @returns {boolean} Allowed
 */
export function isAllowedMime(mimeType: string): boolean {
  const mime = normalizeMime(mimeType);
  if (ACTIVE_CONTENT_MIME.has(mime)) return false;
  if (ALLOWED_MIME_EXACT.has(mime)) return true;
  return ALLOWED_MIME_PREFIXES.some(p => mime.startsWith(p));
}

/**
 * Resolves parent folder for listing/upload, creating the project root on first
 * use. Previously this looked up a synthetic `project-root-<uuid>` string in a
 * uuid column, so it threw on every call and no root row was ever created.
 * @param {string} tenantId - Tenant id
 * @param {string} projectId - Project id
 * @param {string | null} parentId - Optional parent folder id
 * @param {string} userId - Creator recorded when the root is created
 * @returns {Promise<FileNode>} Parent folder node
 */
export async function resolveParentFolder(
  tenantId: string, projectId: string, parentId: string | null, userId: string,
): Promise<FileNode> {
  const project = await getProject(projectId);
  if (!project || project.tenantId !== tenantId) {
    throw new Error("Project not found");
  }
  const rootId = await ensureProjectRoot(tenantId, projectId, userId);
  if (!parentId || parentId === rootId) {
    const root = await getFileNode(rootId);
    if (!root) throw new Error("Project folder missing");
    return root;
  }
  const parent = await getFileNode(parentId);
  if (!parent || parent.tenantId !== tenantId || parent.projectId !== projectId || parent.kind !== "folder") {
    throw new Error("Invalid parent folder");
  }
  return parent;
}

/**
 * Creates a subfolder under a project.
 * @param {Object} input - Folder creation input
 * @returns {Promise<FileNode>} Created folder
 */
export async function createProjectFolder(input: {
  tenantId: string;
  projectId: string;
  parentId: string | null;
  name: string;
  userId: string;
}): Promise<FileNode> {
  const parent = await resolveParentFolder(input.tenantId, input.projectId, input.parentId, input.userId);
  const trimmed = input.name.trim();
  if (!trimmed || trimmed.length > 120) throw new Error("Folder name must be 1–120 characters");
  const siblings = await listFileChildren(input.tenantId, input.projectId, parent.id);
  if (siblings.some(s => s.kind === "folder" && s.name.toLowerCase() === trimmed.toLowerCase())) {
    throw new Error("A folder with this name already exists");
  }
  const folder = await createFolder({
    tenantId: input.tenantId,
    projectId: input.projectId,
    parentId: parent.id,
    name: trimmed,
    uploadedById: input.userId,
  });
  if (!folder) throw new Error("Failed to create folder");
  return folder;
}

/**
 * Creates a subfolder in a team's file area. The team browser used to post the
 * team id as a projectId, which resolved to no project and failed with
 * "Project not found".
 * @param {Object} input - Folder creation input
 * @returns {Promise<FileNode>} Created folder
 */
export async function createTeamFolder(input: {
  tenantId: string;
  teamId: string;
  parentId: string | null;
  name: string;
  userId: string;
}): Promise<FileNode> {
  const parent = await resolveTeamParentFolder(input.tenantId, input.teamId, input.parentId, input.userId);
  const trimmed = input.name.trim();
  if (!trimmed || trimmed.length > 120) throw new Error("Folder name must be 1–120 characters");
  const siblings = await listTeamFileChildren(input.tenantId, input.teamId, parent.id);
  if (siblings.some(s => s.kind === "folder" && s.name.toLowerCase() === trimmed.toLowerCase())) {
    throw new Error("A folder with this name already exists");
  }
  const folder = await createFolder({
    tenantId: input.tenantId,
    teamId: input.teamId,
    projectId: null,
    parentId: parent.id,
    name: trimmed,
    uploadedById: input.userId,
  });
  if (!folder) throw new Error("Failed to create folder");
  return folder;
}

/**
 * Uploads a file into a project folder.
 * @param {Object} input - Upload input
 * @returns {Promise<FileNode>} Created file record
 */
export async function uploadProjectFile(input: {
  tenantId: string;
  projectId: string;
  parentId: string | null;
  fileName: string;
  mimeType: string;
  data: Buffer;
  userId: string;
}): Promise<FileNode> {
  if (input.data.length > MAX_FILE_BYTES) {
    throw new Error(`File exceeds ${MAX_FILE_BYTES / (1024 * 1024)}MB limit`);
  }
  const mime = input.mimeType || "application/octet-stream";
  if (!isAllowedMime(mime)) {
    throw new Error("File type not allowed");
  }
  const parent = await resolveParentFolder(input.tenantId, input.projectId, input.parentId, input.userId);
  const safeName = sanitizeFileName(input.fileName);
  const siblings = await listFileChildren(input.tenantId, input.projectId, parent.id);
  if (siblings.some(s => s.kind === "file" && s.name.toLowerCase() === safeName.toLowerCase())) {
    throw new Error("A file with this name already exists");
  }

  const record = await createFileRecord({
    tenantId: input.tenantId,
    projectId: input.projectId,
    parentId: parent.id,
    name: safeName,
    mimeType: mime,
    sizeBytes: input.data.length,
    uploadedById: input.userId,
    storageKey: "",
  });
  if (!record) throw new Error("Failed to create file record");

  const relativeKey = `${record.id}/${safeName}`;
  const storagePath = await uploadToStorage(input.tenantId, relativeKey, input.data, mime);
  await setFileStorageKey(record.id, storagePath);
  record.storageKey = storagePath;
  return record;
}

/**
 * Uploads a file into the team's file store and attaches it to a task in one
 * step — powers drag/drop + paste attachments on the task page. The bytes land
 * in the team's Files area (so they're browsable there too) and a task↔file link
 * is created.
 * @param {Object} input - Upload + task context
 * @returns {Promise<void>} Resolves once uploaded and linked
 */
export async function uploadTaskFile(input: {
  tenantId: string; teamId: string; taskId: string;
  fileName: string; mimeType: string; data: Buffer; userId: string;
}): Promise<void> {
  if (input.data.length > MAX_FILE_BYTES) {
    throw new Error(`File exceeds ${MAX_FILE_BYTES / (1024 * 1024)}MB limit`);
  }
  const mime = normalizeMime(input.mimeType) || "application/octet-stream";
  if (!isAllowedMime(mime)) throw new Error("File type not allowed");

  const rootId = await ensureTeamRoot(input.tenantId, input.teamId, input.userId);
  const safeName = sanitizeFileName(input.fileName);
  const record = await createFileRecord({
    tenantId: input.tenantId, teamId: input.teamId, projectId: null, parentId: rootId,
    name: safeName, mimeType: mime, sizeBytes: input.data.length, uploadedById: input.userId, storageKey: "",
  });
  if (!record) throw new Error("Failed to create file record");

  const storagePath = await uploadToStorage(input.tenantId, `${record.id}/${safeName}`, input.data, mime);
  await setFileStorageKey(record.id, storagePath);
  await linkTaskFile(input.tenantId, input.taskId, record.id, input.userId);
}

/**
 * Resolves parent folder for team file uploads.
 * @param {string} tenantId - Tenant id
 * @param {string} teamId - Team id
 * @param {string | null} parentId - Optional parent folder id
 * @param {string} userId - Creator when root is created
 * @returns {Promise<FileNode>} Parent folder node
 */
async function resolveTeamParentFolder(
  tenantId: string, teamId: string, parentId: string | null, userId: string,
): Promise<FileNode> {
  const rootId = await ensureTeamRoot(tenantId, teamId, userId);
  if (!parentId || parentId === rootId) {
    const root = await getFileNode(rootId);
    if (!root) throw new Error("Team folder missing");
    return root;
  }
  const parent = await getFileNode(parentId);
  if (!parent || parent.tenantId !== tenantId || parent.teamId !== teamId || parent.kind !== "folder") {
    throw new Error("Invalid parent folder");
  }
  return parent;
}

/**
 * Uploads a file into a team folder (team Files area).
 * @param {Object} input - Upload input
 * @returns {Promise<FileNode>} Created file record
 */
export async function uploadTeamFile(input: {
  tenantId: string;
  teamId: string;
  parentId: string | null;
  fileName: string;
  mimeType: string;
  data: Buffer;
  userId: string;
}): Promise<FileNode> {
  if (input.data.length > MAX_FILE_BYTES) {
    throw new Error(`File exceeds ${MAX_FILE_BYTES / (1024 * 1024)}MB limit`);
  }
  const mime = normalizeMime(input.mimeType) || "application/octet-stream";
  if (!isAllowedMime(mime)) throw new Error("File type not allowed");

  const parent = await resolveTeamParentFolder(input.tenantId, input.teamId, input.parentId, input.userId);
  const safeName = sanitizeFileName(input.fileName);
  const siblings = await listTeamFileChildren(input.tenantId, input.teamId, parent.id);
  if (siblings.some(s => s.kind === "file" && s.name.toLowerCase() === safeName.toLowerCase())) {
    throw new Error("A file with this name already exists");
  }

  const record = await createFileRecord({
    tenantId: input.tenantId,
    teamId: input.teamId,
    projectId: null,
    parentId: parent.id,
    name: safeName,
    mimeType: mime,
    sizeBytes: input.data.length,
    uploadedById: input.userId,
    storageKey: "",
  });
  if (!record) throw new Error("Failed to create file record");

  const storagePath = await uploadToStorage(input.tenantId, `${record.id}/${safeName}`, input.data, mime);
  await setFileStorageKey(record.id, storagePath);
  record.storageKey = storagePath;
  return record;
}

/**
 * Signs an upload ticket so `finalizeUpload` can trust the path, folder and
 * scope handed back by the browser without re-deriving them from client input.
 * @param {string} ticket - base64url payload
 * @returns {string} Hex signature
 */
function signUploadTicket(ticket: string): string {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required for uploads");
  return createHmac("sha256", secret).update(ticket).digest("hex");
}

interface UploadTicketPayload {
  tenantId: string;
  projectId: string | null;
  teamId: string | null;
  parentId: string;
  path: string;
  name: string;
  mimeType: string;
}

/**
 * Validates an upload and reserves a storage path for it, returning a signed
 * URL the browser writes the bytes to directly. No file row exists until
 * `finalizeUpload` confirms the object landed, so an abandoned upload leaves
 * nothing behind.
 * @param {Object} input - Upload intent (project- or team-scoped)
 * @returns {Promise<object>} Ticket for the browser: path, token, bucket, signature
 */
export async function prepareUpload(input: {
  tenantId: string;
  projectId?: string | null;
  teamId?: string | null;
  parentId: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  userId: string;
}) {
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) throw new Error("File is empty");
  if (input.sizeBytes > MAX_FILE_BYTES) {
    throw new Error(`File exceeds ${MAX_FILE_BYTES / (1024 * 1024)}MB limit`);
  }
  const mime = normalizeMime(input.mimeType) || "application/octet-stream";
  if (!isAllowedMime(mime)) throw new Error("File type not allowed");

  const parent = input.teamId
    ? await resolveTeamParentFolder(input.tenantId, input.teamId, input.parentId, input.userId)
    : await resolveParentFolder(input.tenantId, input.projectId!, input.parentId, input.userId);

  const safeName = sanitizeFileName(input.fileName);
  const siblings = input.teamId
    ? await listTeamFileChildren(input.tenantId, input.teamId, parent.id)
    : await listFileChildren(input.tenantId, input.projectId!, parent.id);
  if (siblings.some(s => s.kind === "file" && s.name.toLowerCase() === safeName.toLowerCase())) {
    throw new Error("A file with this name already exists");
  }

  const { path, token, bucket } = await createSignedUpload(input.tenantId, `${randomUUID()}/${safeName}`);
  const payload: UploadTicketPayload = {
    tenantId: input.tenantId,
    projectId: input.teamId ? null : input.projectId!,
    teamId: input.teamId ?? null,
    parentId: parent.id,
    path,
    name: safeName,
    mimeType: mime,
  };
  const ticket = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return { ticket, signature: signUploadTicket(ticket), path, token, bucket };
}

/**
 * Records a file whose bytes the browser already wrote to storage. The object
 * is looked up first: no row is written for an upload that never completed, and
 * the stored size is storage's, not the client's claim.
 * @param {Object} input - Signed ticket from `prepareUpload` plus the caller
 * @returns {Promise<FileNode>} Created file record
 */
export async function finalizeUpload(input: {
  tenantId: string;
  ticket: string;
  signature: string;
  userId: string;
}): Promise<FileNode> {
  const expected = Buffer.from(signUploadTicket(input.ticket), "utf-8");
  const given = Buffer.from(input.signature, "utf-8");
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    throw new Error("Invalid upload ticket");
  }
  let payload: UploadTicketPayload;
  try {
    payload = JSON.parse(Buffer.from(input.ticket, "base64url").toString("utf-8"));
  } catch {
    throw new Error("Invalid upload ticket");
  }
  if (payload.tenantId !== input.tenantId) throw new Error("Invalid upload ticket");

  const size = await getStorageObjectSize(payload.path);
  if (size === null) throw new Error("Upload did not complete");
  if (size > MAX_FILE_BYTES) {
    await deleteFromStorage(payload.path);
    throw new Error(`File exceeds ${MAX_FILE_BYTES / (1024 * 1024)}MB limit`);
  }

  const record = await createFileRecord({
    tenantId: payload.tenantId,
    projectId: payload.projectId,
    teamId: payload.teamId ?? undefined,
    parentId: payload.parentId,
    name: payload.name,
    mimeType: payload.mimeType,
    sizeBytes: size,
    uploadedById: input.userId,
    storageKey: payload.path,
  });
  if (!record) throw new Error("Failed to create file record");
  return record;
}

/**
 * Removes a file or folder recursively.
 * @param {string} id - Node id
 * @param {string} tenantId - Tenant id
 */
export async function removeFileNode(id: string, tenantId: string): Promise<void> {
  const node = await getFileNode(id);
  if (!node || node.tenantId !== tenantId) throw new Error("Not found");
  if (node.parentId === null) throw new Error("Cannot delete project root folder");

  const toDelete = await collectDescendants(id, tenantId);
  for (const n of toDelete) {
    if (n.kind === "file" && n.storageKey) {
      try { await deleteFromStorage(n.storageKey); } catch { /* storage cleanup best-effort */ }
    }
  }
  await deleteFileSubtree(id, tenantId);
}

/**
 * Lists folder children for project or team scoped nodes.
 * @param {string} tenantId - Tenant id
 * @param {FileNode} node - Parent context
 * @param {string} parentId - Folder id
 * @returns {Promise<FileNode[]>} Children
 */
async function listChildrenForNode(tenantId: string, node: FileNode, parentId: string): Promise<FileNode[]> {
  if (node.teamId) return listTeamFileChildren(tenantId, node.teamId, parentId);
  if (node.projectId) return listFileChildren(tenantId, node.projectId, parentId);
  return [];
}

/**
 * Collects node and all descendants for deletion.
 * @param {string} rootId - Root node id
 * @param {string} tenantId - Tenant id
 * @returns {Promise<FileNode[]>} Nodes to delete (deepest first)
 */
async function collectDescendants(rootId: string, tenantId: string): Promise<FileNode[]> {
  const node = await getFileNode(rootId);
  if (!node) return [];
  const all: FileNode[] = [node];
  if (node.kind === "folder") {
    const children = await listChildrenForNode(tenantId, node, node.id);
    for (const c of children) {
      all.push(...await collectDescendants(c.id, tenantId));
    }
  }
  return all.reverse();
}

/**
 * Renames a file or folder.
 * @param {string} id - Node id
 * @param {string} tenantId - Tenant id
 * @param {string} name - New name
 * @returns {Promise<FileNode>} Updated node
 */
export async function renameNode(id: string, tenantId: string, name: string): Promise<FileNode> {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 120) throw new Error("Name must be 1–120 characters");
  const node = await getFileNode(id);
  if (!node || node.tenantId !== tenantId) throw new Error("Not found");
  if (node.parentId === null) throw new Error("Cannot rename project root");
  const parentId = node.parentId;
  const siblings = (await listChildrenForNode(tenantId, node, parentId)).filter(s => s.id !== id);
  if (siblings.some(s => s.name.toLowerCase() === trimmed.toLowerCase() && s.kind === node.kind)) {
    throw new Error("Name already in use");
  }
  const updated = await renameFileNode(id, trimmed);
  if (!updated) throw new Error("Rename failed");
  return updated;
}
