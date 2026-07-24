import {
  File, FileText, FileImage, FileArchive, FileVideo, FileAudio,
  FileSpreadsheet, FileCode, FileType,
} from "lucide-react";
import type { StoryStatus } from "@/lib/types";

/**
 * Compact relative time ("just now", "5m ago", "3d ago"), falling back to an
 * absolute date past a week. Tolerant of bad/empty input.
 * @param {string} iso - ISO timestamp
 * @returns {string} Human-readable age
 */
export function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const secs = Math.round((Date.now() - then) / 1000);
  if (secs < 45) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(then).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/**
 * Formats a byte count as B / KB / MB / GB.
 * @param {number} bytes - Size in bytes
 * @returns {string} Rounded, unit-suffixed size
 */
export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  return `${i === 0 ? value : value.toFixed(value < 10 ? 1 : 0)} ${units[i]}`;
}

/** Human status label ("in_progress" → "In progress"). */
export function statusLabel(status: StoryStatus): string {
  const map: Record<StoryStatus, string> = {
    backlog: "Backlog", todo: "To do", in_progress: "In progress", done: "Done",
  };
  return map[status] ?? status;
}

/**
 * Picks a lucide icon for a file by MIME type / extension.
 * @param {string} mime - File MIME type
 * @param {string} name - File name (extension fallback)
 * @returns {typeof File} An icon component
 */
export function fileIconFor(mime: string, name: string): typeof File {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const m = mime.toLowerCase();
  if (m.startsWith("image/")) return FileImage;
  if (m.startsWith("video/")) return FileVideo;
  if (m.startsWith("audio/")) return FileAudio;
  if (m === "application/pdf" || ext === "pdf") return FileType;
  if (m.includes("zip") || m.includes("compressed") || ["zip", "rar", "7z", "tar", "gz"].includes(ext)) return FileArchive;
  if (m.includes("spreadsheet") || m.includes("excel") || ["csv", "xlsx", "xls"].includes(ext)) return FileSpreadsheet;
  if (
    m.startsWith("text/") || m.includes("json") || m.includes("xml") ||
    ["ts", "tsx", "js", "jsx", "py", "go", "rs", "java", "css", "html", "sql", "sh", "yml", "yaml", "md"].includes(ext)
  ) {
    return ["md", "txt"].includes(ext) ? FileText : FileCode;
  }
  if (m.includes("word") || ["doc", "docx"].includes(ext)) return FileText;
  return File;
}
