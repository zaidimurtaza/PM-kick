import mammoth from "mammoth";
import { getFileNode, getProject, setFileStorageKey } from "@/lib/store";
import { downloadFromStorage } from "@/lib/storage.service";
import { readFileForNode, repairStorageKey } from "@/lib/file-storage";
import { parseCsv } from "@/lib/csv-parse";
import { isInlineSafeMime, normalizeMime } from "@/lib/files.service";
import { assertTeamAccess, forbidden } from "@/lib/api";
import type { CurrentUser, FileNode } from "@/lib/types";

/** Per-file byte ceiling for agent context (separate from upload limit). */
export const AGENT_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const AGENT_MAX_TEXT_CHARS = 12_000;

const CODE_EXTENSIONS = new Set([
  "ts", "tsx", "js", "jsx", "py", "go", "rs", "java", "css", "scss", "html", "xml", "yaml", "yml", "sql", "sh",
]);

export interface TurnAttachmentInput {
  fileId: string;
  name: string;
  mimeType?: string;
  excerpt?: string;
  source?: "upload" | "existing";
}

export interface EnrichedAttachment {
  fileId: string;
  name: string;
  mimeType: string;
  textExcerpt?: string;
  /** Binary payload for vision/document-capable models. */
  filePart?: { mediaType: string; filename: string; data: Buffer };
  note?: string;
}

/**
 * Enforces team access for a file node (mirrors content route).
 * @param {CurrentUser} user - Session user
 * @param {FileNode} node - File node
 */
async function enforceFileTeam(user: CurrentUser, node: FileNode): Promise<void> {
  let teamId = node.teamId;
  if (!teamId && node.projectId) {
    const project = await getProject(node.projectId);
    if (project && project.tenantId === user.tenantId) teamId = project.teamId;
  }
  if (teamId) {
    assertTeamAccess(user, teamId);
  } else if (!(user.orgRole === "org_admin" || user.role === "admin")) {
    throw forbidden("You do not have access to this file");
  }
}

/**
 * Loads raw bytes for a workspace file the user may access.
 * @param {FileNode} node - File node
 * @returns {Promise<Buffer>} File bytes
 */
async function loadFileBytes(node: FileNode): Promise<Buffer> {
  let data: Buffer | null = null;
  if (node.storageKey?.includes("/")) {
    try {
      data = await downloadFromStorage(node.storageKey);
    } catch {
      data = null;
    }
  }
  if (!data) data = readFileForNode(node);
  if (!data) {
    const repaired = repairStorageKey(node);
    if (repaired) {
      await setFileStorageKey(node.id, repaired);
      node.storageKey = repaired;
      data = readFileForNode(node);
    }
  }
  if (!data) throw new Error(`File "${node.name}" is missing from storage`);
  return data;
}

/**
 * Strips HTML tags to plain text for model context.
 * @param {string} html - HTML string
 * @returns {string} Plain text
 */
function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Extracts readable text from file bytes based on MIME/extension.
 * @param {Buffer} data - Raw bytes
 * @param {string} name - Filename
 * @param {string} mime - MIME type
 * @returns {Promise<string | undefined>} Text excerpt
 */
async function extractTextContent(data: Buffer, name: string, mime: string): Promise<string | undefined> {
  const ext = name.includes(".") ? name.split(".").pop()?.toLowerCase() : undefined;

  if (ext === "csv" || mime === "text/csv" || mime === "application/csv") {
    const parsed = parseCsv(data.toString("utf-8"));
    return JSON.stringify(parsed, null, 2).slice(0, AGENT_MAX_TEXT_CHARS);
  }

  if (ext === "json" || mime === "application/json") {
    try {
      return JSON.stringify(JSON.parse(data.toString("utf-8")), null, 2).slice(0, AGENT_MAX_TEXT_CHARS);
    } catch {
      return data.toString("utf-8").slice(0, AGENT_MAX_TEXT_CHARS);
    }
  }

  if (ext === "docx" || mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    const result = await mammoth.extractRawText({ buffer: data });
    return result.value.slice(0, AGENT_MAX_TEXT_CHARS);
  }

  if (mime.startsWith("text/") || mime === "application/xml" || (ext && CODE_EXTENSIONS.has(ext))) {
    return data.toString("utf-8").slice(0, AGENT_MAX_TEXT_CHARS);
  }

  if (ext === "md" || ext === "markdown") {
    return data.toString("utf-8").slice(0, AGENT_MAX_TEXT_CHARS);
  }

  return undefined;
}

/**
 * Loads and enriches workspace file attachments for the agent turn.
 * @param {CurrentUser} user - Session user
 * @param {TurnAttachmentInput[]} attachments - Client attachment refs
 * @returns {Promise<EnrichedAttachment[]>} Enriched payloads
 */
export async function enrichAttachments(
  user: CurrentUser,
  attachments: TurnAttachmentInput[],
): Promise<EnrichedAttachment[]> {
  const results: EnrichedAttachment[] = [];

  for (const att of attachments) {
    const node = await getFileNode(att.fileId);
    if (!node || node.tenantId !== user.tenantId || node.kind !== "file") {
      results.push({
        fileId: att.fileId,
        name: att.name,
        mimeType: att.mimeType ?? "application/octet-stream",
        note: "File not found or inaccessible",
      });
      continue;
    }

    try {
      await enforceFileTeam(user, node);
    } catch {
      results.push({
        fileId: att.fileId,
        name: node.name,
        mimeType: node.mimeType ?? "application/octet-stream",
        note: "You do not have access to this file",
      });
      continue;
    }

    let data: Buffer;
    try {
      data = await loadFileBytes(node);
    } catch (e) {
      results.push({
        fileId: att.fileId,
        name: node.name,
        mimeType: node.mimeType ?? "application/octet-stream",
        note: e instanceof Error ? e.message : "Could not load file",
      });
      continue;
    }

    if (data.length > AGENT_MAX_FILE_BYTES) {
      results.push({
        fileId: att.fileId,
        name: node.name,
        mimeType: node.mimeType ?? "application/octet-stream",
        note: `File exceeds ${AGENT_MAX_FILE_BYTES / (1024 * 1024)}MB agent limit`,
      });
      continue;
    }

    const mime = normalizeMime(node.mimeType || att.mimeType || "application/octet-stream");
    const enriched: EnrichedAttachment = {
      fileId: node.id,
      name: node.name,
      mimeType: mime,
    };

    const isImage = mime.startsWith("image/") && isInlineSafeMime(mime);
    const isPdf = mime === "application/pdf";

    if (isImage || isPdf) {
      enriched.filePart = { mediaType: mime, filename: node.name, data };
    }

    const serverText = await extractTextContent(data, node.name, mime);
    enriched.textExcerpt = serverText ?? att.excerpt;

    if (!enriched.textExcerpt && !enriched.filePart) {
      enriched.note = "Binary format — switch to a vision-capable model (Claude or Gemini) for images/PDFs, or export as text/CSV.";
    }

    results.push(enriched);
  }

  return results;
}

/**
 * Injects enriched file content into the last user model message.
 * @param {Awaited<ReturnType<typeof import('ai').convertToModelMessages>>} modelMessages - Converted messages
 * @param {EnrichedAttachment[]} enriched - Enriched attachments
 * @param {boolean} supportsMultimodal - Whether the selected model accepts file/image parts
 */
export function injectFilePartsIntoMessages<T extends { role: string; content: unknown }>(
  modelMessages: T[],
  enriched: EnrichedAttachment[],
  supportsMultimodal: boolean,
): T[] {
  if (!enriched.length) return modelMessages;

  let lastUserIdx = -1;
  for (let i = modelMessages.length - 1; i >= 0; i--) {
    if (modelMessages[i].role === "user") { lastUserIdx = i; break; }
  }
  if (lastUserIdx === -1) return modelMessages;

  const msg = modelMessages[lastUserIdx]!;
  const base = typeof msg.content === "string"
    ? [{ type: "text" as const, text: msg.content }]
    : Array.isArray(msg.content) ? [...msg.content] : [];

  for (const att of enriched) {
    if (att.filePart && supportsMultimodal) {
      base.push({
        type: "file" as const,
        mediaType: att.filePart.mediaType,
        filename: att.filePart.filename,
        data: att.filePart.data,
      });
    }
    if (att.textExcerpt) {
      base.push({
        type: "text" as const,
        text: `\n\n--- Attached file: ${att.name} ---\n${att.textExcerpt}\n--- End ${att.name} ---`,
      });
    } else if (att.note && !att.filePart) {
      base.push({
        type: "text" as const,
        text: `\n[Attached file "${att.name}": ${att.note}]`,
      });
    }
  }

  const next = [...modelMessages];
  next[lastUserIdx] = { ...msg, content: base };
  return next;
}
