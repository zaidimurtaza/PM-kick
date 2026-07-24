import fs from "fs";
import path from "path";
import { UPLOAD_ROOT, getUploadRoot } from "./file-index";

export { getUploadRoot, UPLOAD_ROOT };

/**
 * Resolves absolute path for a tenant-scoped storage key.
 * @param {string} storageKey - Relative key under uploads/
 * @returns {string} Absolute filesystem path
 */
export function resolveStoragePath(storageKey: string): string {
  const normalized = storageKey.replace(/\\/g, "/").replace(/^\/+/, "");
  const full = path.resolve(UPLOAD_ROOT, ...normalized.split("/"));
  const root = path.resolve(UPLOAD_ROOT);
  if (full !== root && !full.startsWith(root + path.sep)) {
    throw new Error("Invalid storage key");
  }
  return full;
}

/**
 * Ensures upload root and tenant directory exist.
 * @param {string} tenantId - Tenant id
 * @returns {string} Tenant upload directory path
 */
export function ensureTenantDir(tenantId: string): string {
  const dir = path.join(UPLOAD_ROOT, tenantId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Writes file bytes to disk under tenant scope.
 * @param {string} tenantId - Tenant id
 * @param {string} nodeId - File node id
 * @param {string} fileName - Original file name
 * @param {Buffer} data - File contents
 * @returns {string} Storage key relative to uploads root
 */
export function writeFile(tenantId: string, nodeId: string, fileName: string, data: Buffer): string {
  ensureTenantDir(tenantId);
  const safeName = sanitizeFileName(fileName);
  const storageKey = `${tenantId}/${nodeId}/${safeName}`;
  const abs = resolveStoragePath(storageKey);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, data);
  return storageKey;
}

/**
 * Reads file from disk by storage key.
 * @param {string} storageKey - Relative storage key
 * @returns {Buffer} File contents
 */
export function readFile(storageKey: string): Buffer {
  return fs.readFileSync(resolveStoragePath(storageKey));
}

/**
 * Reads file bytes for a node — uses storageKey, falls back to name match in node dir.
 * @param {Object} node - File node with id, tenantId, name, storageKey
 * @returns {Buffer | null} File contents or null
 */
export function readFileForNode(node: {
  id: string;
  tenantId: string;
  name: string;
  storageKey?: string;
}): Buffer | null {
  if (node.storageKey) {
    try {
      return readFile(node.storageKey);
    } catch {
      /* try fallback */
    }
  }
  const dir = path.join(UPLOAD_ROOT, node.tenantId, node.id);
  if (!fs.existsSync(dir)) return null;
  const direct = path.join(dir, node.name);
  if (fs.existsSync(direct)) {
    return fs.readFileSync(direct);
  }
  const entries = fs.readdirSync(dir);
  const match = entries.find(e => e.toLowerCase() === node.name.toLowerCase());
  if (match) {
    return fs.readFileSync(path.join(dir, match));
  }
  if (entries.length === 1) {
    return fs.readFileSync(path.join(dir, entries[0]!));
  }
  return null;
}

/**
 * Deletes file from disk if it exists.
 * @param {string} storageKey - Relative storage key
 */
export function deleteFile(storageKey: string): void {
  try {
    fs.unlinkSync(resolveStoragePath(storageKey));
  } catch {
    /* file may already be gone */
  }
}

/**
 * Deletes a node directory (folder cleanup).
 * @param {string} tenantId - Tenant id
 * @param {string} nodeId - Node id
 */
export function deleteNodeDir(tenantId: string, nodeId: string): void {
  const dir = path.join(UPLOAD_ROOT, tenantId, nodeId);
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

/**
 * Sanitizes a file name for safe storage.
 * @param {string} name - Raw file name
 * @returns {string} Safe file name
 */
export function sanitizeFileName(name: string): string {
  const base = path.basename(name).replace(/[^\w.\- ()[\]]+/g, "_");
  return base.slice(0, 200) || "file";
}

/**
 * Seeds demo text files for sample project folders.
 * @param {string} tenantId - Tenant id
 * @param {string} nodeId - File node id
 * @param {string} fileName - File name
 * @param {string} content - Text content
 * @returns {string} Storage key
 */
export function writeSeedTextFile(tenantId: string, nodeId: string, fileName: string, content: string): string {
  return writeFile(tenantId, nodeId, fileName, Buffer.from(content, "utf-8"));
}

/**
 * Repairs storageKey on a node if missing but file exists on disk.
 * @param {Object} node - File node to repair
 * @returns {string | null} Repaired storage key
 */
export function repairStorageKey(node: {
  id: string;
  tenantId: string;
  name: string;
  storageKey?: string;
}): string | null {
  const dir = path.join(UPLOAD_ROOT, node.tenantId, node.id);
  if (!fs.existsSync(dir)) return null;
  const entries = fs.readdirSync(dir);
  if (entries.length === 0) return null;
  const fileName = entries.find(e => e.toLowerCase() === node.name.toLowerCase()) || entries[0]!;
  return `${node.tenantId}/${node.id}/${fileName}`;
}
