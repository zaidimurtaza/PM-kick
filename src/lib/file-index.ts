import fs from "fs";
import path from "path";
import type { FileNode } from "./store";

const INDEX_VERSION = 1;

/**
 * Resolves upload root — always under the F2 app package, not the monorepo parent.
 * @returns {string} Absolute uploads directory path
 */
export function getUploadRoot(): string {
  if (process.env.UPLOAD_DIR) {
    return path.resolve(process.env.UPLOAD_DIR);
  }
  const cwd = process.cwd();
  if (path.basename(cwd) === "F2" || fs.existsSync(path.join(cwd, "package.json"))) {
    return path.join(cwd, "uploads");
  }
  const nested = path.join(cwd, "F2", "uploads");
  if (fs.existsSync(path.dirname(nested))) {
    return nested;
  }
  return path.join(cwd, "uploads");
}

const UPLOAD_ROOT = getUploadRoot();

function indexPath(): string {
  return path.join(UPLOAD_ROOT, "_meta", "file-index.json");
}

/**
 * Loads persisted file tree from disk (survives dev HMR / server restarts).
 * @returns {FileNode[] | null} Saved nodes or null if no index
 */
export function loadFileIndex(): FileNode[] | null {
  const p = indexPath();
  if (!fs.existsSync(p)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(p, "utf-8")) as { version?: number; nodes?: FileNode[] };
    if (!Array.isArray(raw.nodes)) return null;
    return raw.nodes;
  } catch {
    return null;
  }
}

/**
 * Persists the full file node tree to disk.
 * @param {FileNode[]} nodes - All file nodes for all tenants
 */
export function saveFileIndex(nodes: FileNode[]): void {
  const dir = path.join(UPLOAD_ROOT, "_meta");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    indexPath(),
    JSON.stringify({ version: INDEX_VERSION, savedAt: new Date().toISOString(), nodes }, null, 2),
    "utf-8",
  );
}

export { UPLOAD_ROOT };
