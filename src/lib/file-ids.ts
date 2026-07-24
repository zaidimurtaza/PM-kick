import { randomUUID } from "crypto";
import type { FileNode } from "./store";
import { saveFileIndex } from "./file-index";

/**
 * Generates a collision-proof file node id.
 * @returns {string} Unique file id
 */
export function newFileId(): string {
  return `fil-${randomUUID()}`;
}

/**
 * Generates a collision-proof folder node id (non-root).
 * @returns {string} Unique folder id
 */
export function newFolderId(): string {
  return `fld-${randomUUID()}`;
}

/**
 * Persists file tree after any mutation.
 * @param {FileNode[]} fileNodes - Current in-memory file nodes
 */
export function persistFileTree(fileNodes: FileNode[]): void {
  try {
    saveFileIndex(fileNodes);
  } catch {
    /* non-fatal in dev */
  }
}
