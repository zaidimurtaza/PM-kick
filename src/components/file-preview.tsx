"use client";

import { useCallback, useEffect, useState } from "react";
import DOMPurify from "dompurify";
import {
  File, FileSpreadsheet, FileText, Presentation, Download, X, Loader2, Maximize2,
  Table2, Braces, FileType, Link2, Check,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui";
import { TaskRefChip } from "@/components/task-ref-chip";
import type { TaskRef } from "@/lib/types";

export interface FilePreviewItem {
  id: string;
  kind: "folder" | "file";
  name: string;
  mimeType?: string;
  sizeBytes?: number;
  uploaderName?: string;
}

export interface PreviewState {
  loading: boolean;
  type?: string;
  content?: string;
  mime?: string;
  url?: string;
  message?: string;
  variant?: string;
  name?: string;
  headers?: string[];
  rows?: string[][];
  totalRows?: number;
  parsed?: unknown;
  formatted?: string;
  subtype?: string;
  language?: string;
}

/**
 * Fetches preview payload for a file node.
 * @param {string} fileId - File node id
 * @returns {Promise<PreviewState>} Preview state without loading flag
 */
async function fetchPreview(fileId: string): Promise<Omit<PreviewState, "loading">> {
  const res = await fetch(`/api/files/${fileId}/content?mode=preview`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    return { type: "error", message: err.error || "Preview unavailable" };
  }
  return res.json();
}

/**
 * Loads file preview data when the selected item changes.
 * @param {FilePreviewItem | null} item - Selected file
 * @returns {PreviewState} Current preview state
 */
export function useFilePreview(item: FilePreviewItem | null): PreviewState {
  const fileId = item && item.kind === "file" ? item.id : null;
  // The payload remembers which file it belongs to, so "still loading" is derived
  // during render rather than pushed into state from the effect body.
  const [loaded, setLoaded] = useState<{ id: string; data: Omit<PreviewState, "loading"> } | null>(null);

  useEffect(() => {
    if (fileId === null) return;
    let active = true;
    fetchPreview(fileId)
      .then(data => { if (active) setLoaded({ id: fileId, data }); })
      .catch(() => {
        if (active) setLoaded({ id: fileId, data: { type: "error", message: "Preview failed" } });
      });
    return () => { active = false; };
  }, [fileId]);

  if (fileId === null) return { loading: false };
  if (loaded?.id !== fileId) return { loading: true };
  return { loading: false, ...loaded.data };
}

function formatSize(bytes?: number): string {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function looksNumeric(value: string): boolean {
  if (!value.trim()) return false;
  return /^-?\d+(\.\d+)?%?$/.test(value.trim());
}

/**
 * Read-only CSV table with sticky header and row metadata.
 */
function CsvPreview({ headers, rows, totalRows }: { headers: string[]; rows: string[][]; totalRows?: number }) {
  const count = totalRows ?? rows.length;
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-muted/40 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Table2 size={14} className="text-emerald-500" />
          <span className="font-medium text-foreground">{headers.length} columns</span>
          <span>·</span>
          <span>{count.toLocaleString()} rows</span>
        </div>
        <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
          Read only
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-max border-collapse text-left text-[13px]">
          <thead className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_hsl(var(--border))]">
            <tr>
              <th className="w-12 border-b border-r border-border bg-muted/60 px-3 py-2.5 text-center text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                #
              </th>
              {headers.map((header, i) => (
                <th
                  key={`${header}-${i}`}
                  className="border-b border-border bg-muted/60 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-foreground"
                >
                  {header || <span className="text-muted-foreground/60">Column {i + 1}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr
                key={rowIndex}
                className={cn(
                  "transition-colors hover:bg-primary/[0.03]",
                  rowIndex % 2 === 0 ? "bg-background" : "bg-muted/20",
                )}
              >
                <td className="border-r border-border/60 px-3 py-2 text-center font-mono text-[11px] text-muted-foreground">
                  {rowIndex + 1}
                </td>
                {headers.map((_, colIndex) => {
                  const cell = row[colIndex] ?? "";
                  const numeric = looksNumeric(cell);
                  return (
                    <td
                      key={colIndex}
                      className={cn(
                        "max-w-[280px] truncate border-border/40 px-4 py-2 text-foreground",
                        numeric && "text-right font-mono tabular-nums",
                        !cell && "text-muted-foreground/40",
                      )}
                      title={cell}
                    >
                      {cell || "—"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Syntax-colored JSON read-only viewer.
 */
function JsonPreview({ formatted, parsed }: { formatted?: string; parsed?: unknown }) {
  const summary =
    parsed === null ? "null"
    : Array.isArray(parsed) ? `Array · ${parsed.length} items`
    : typeof parsed === "object" ? `Object · ${Object.keys(parsed as object).length} keys`
    : typeof parsed;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-muted/40 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Braces size={14} className="text-violet-500" />
          <span className="font-medium text-foreground">{summary}</span>
        </div>
        <span className="rounded-full bg-violet-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-violet-600 dark:text-violet-400">
          Read only
        </span>
      </div>
      <pre className="min-h-0 flex-1 overflow-auto p-4 font-mono text-[13px] leading-relaxed text-foreground">
        {formatted || JSON.stringify(parsed, null, 2)}
      </pre>
    </div>
  );
}

/**
 * Renders lightweight markdown lines into styled blocks.
 * @param {string} text - Markdown source
 * @returns {React.ReactNode[]} Rendered blocks
 */
function renderMarkdownBlocks(text: string): React.ReactNode[] {
  const lines = text.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let key = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`list-${key++}`} className="my-3 list-disc space-y-1 pl-5 text-[15px] leading-relaxed text-foreground/90">
        {listItems.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      continue;
    }
    if (/^[-*]\s+/.test(trimmed)) {
      listItems.push(trimmed.replace(/^[-*]\s+/, ""));
      continue;
    }
    flushList();
    if (trimmed.startsWith("### ")) {
      blocks.push(<h3 key={key++} className="mb-2 mt-5 text-base font-semibold text-foreground">{trimmed.slice(4)}</h3>);
    } else if (trimmed.startsWith("## ")) {
      blocks.push(<h2 key={key++} className="mb-2 mt-6 text-lg font-semibold text-foreground">{trimmed.slice(3)}</h2>);
    } else if (trimmed.startsWith("# ")) {
      blocks.push(<h1 key={key++} className="mb-3 mt-2 text-xl font-bold text-foreground">{trimmed.slice(2)}</h1>);
    } else {
      blocks.push(
        <p key={key++} className="my-2 text-[15px] leading-[1.7] text-foreground/90">
          {trimmed.replace(/\*\*(.+?)\*\*/g, "$1")}
        </p>,
      );
    }
  }
  flushList();
  return blocks;
}

/**
 * Read-only text/code viewer with optional line numbers.
 */
function TextPreview({ content, subtype, language }: { content: string; subtype?: string; language?: string }) {
  const lines = content.split(/\r?\n/);
  const isCode = subtype === "code";

  if (subtype === "markdown") {
    return (
      <article className="mx-auto max-w-3xl rounded-xl border border-border bg-card p-6 shadow-sm md:p-8">
        <div className="mb-4 flex items-center gap-2 border-b border-border pb-3 text-xs text-muted-foreground">
          <FileType size={14} className="text-sky-500" />
          <span className="font-medium text-foreground">Markdown</span>
          <span>·</span>
          <span>{lines.length} lines</span>
        </div>
        <div className="doc-preview-markdown">{renderMarkdownBlocks(content)}</div>
      </article>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-[hsl(220_14%_8%)] shadow-sm dark:bg-[hsl(220_14%_8%)]">
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-4 py-2 text-xs text-white/50">
        <span className="font-medium text-white/80">{language || (isCode ? "Source" : "Plain text")}</span>
        <span>{lines.length} lines · Read only</span>
      </div>
      <div className="max-h-full overflow-auto">
        <table className="w-full border-collapse font-mono text-[12px] leading-6">
          <tbody>
            {lines.map((line, i) => (
              <tr key={i} className="hover:bg-white/[0.02]">
                <td className="select-none border-r border-white/10 px-3 py-0 text-right text-[10px] text-white/25">
                  {i + 1}
                </td>
                <td className="whitespace-pre-wrap px-4 py-0 text-white/85">{line || " "}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Polished Word document preview shell around mammoth HTML.
 */
function DocumentPreview({ content, name }: { content: string; name?: string }) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col items-center py-2 md:py-4">
      <div className="doc-preview-page w-full rounded-2xl border border-border bg-white shadow-[0_8px_30px_rgb(0_0_0_/_0.12)] dark:bg-[hsl(220_12%_14%)] dark:shadow-[0_8px_40px_rgb(0_0_0_/_0.45)]">
        <div className="border-b border-border/60 px-6 py-3 md:px-10">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Document</p>
          {name && <p className="mt-0.5 truncate text-sm font-medium text-foreground">{name}</p>}
        </div>
        <div
          className="doc-preview-body px-6 py-8 md:px-10 md:py-10"
          // Converted docx HTML is user-supplied — sanitize before injecting.
          dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(content) }}
        />
      </div>
    </div>
  );
}

interface PreviewBodyProps {
  item: FilePreviewItem;
  preview: PreviewState;
  expanded?: boolean;
}

/**
 * Renders the appropriate read-only preview for a file type.
 */
export function FilePreviewBody({ item, preview, expanded }: PreviewBodyProps) {
  const contentUrl = `/api/files/${item.id}/content`;
  const downloadUrl = `${contentUrl}?mode=download`;

  if (preview.loading) {
    return (
      <div className={cn("flex items-center justify-center", expanded ? "min-h-[60vh]" : "h-full min-h-[200px]")}>
        <Loader2 size={28} className="animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (preview.type === "csv" && preview.headers) {
    return (
      <CsvPreview
        headers={preview.headers}
        rows={preview.rows || []}
        totalRows={preview.totalRows}
      />
    );
  }

  if (preview.type === "json") {
    return <JsonPreview formatted={preview.formatted} parsed={preview.parsed} />;
  }

  if (preview.type === "text") {
    return (
      <TextPreview
        content={preview.content || ""}
        subtype={preview.subtype}
        language={preview.language}
      />
    );
  }

  if (preview.type === "document" || preview.type === "html") {
    return <DocumentPreview content={preview.content || ""} name={item.name} />;
  }

  if (preview.type === "embed" && preview.mime?.startsWith("image/")) {
    return (
      <div className={cn("flex items-center justify-center", expanded && "min-h-[50vh] p-4")}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={contentUrl}
          alt={item.name}
          className={cn(
            "rounded-xl border border-border bg-card shadow-md",
            expanded ? "max-h-[85vh] max-w-full object-contain" : "mx-auto max-h-full max-w-full",
          )}
        />
      </div>
    );
  }

  if (preview.type === "embed" && preview.mime?.startsWith("video/")) {
    return (
      <video
        src={contentUrl}
        controls
        className={cn(
          "rounded-xl border border-border bg-black shadow-md",
          expanded ? "mx-auto max-h-[85vh] w-full max-w-5xl" : "mx-auto max-h-full w-full",
        )}
      />
    );
  }

  if (preview.type === "embed" && preview.mime === "application/pdf") {
    return (
      <iframe
        src={contentUrl}
        title={item.name}
        className={cn(
          "w-full rounded-xl border border-border bg-white shadow-sm",
          expanded ? "min-h-[85vh] flex-1" : "h-full min-h-[420px] flex-1",
        )}
      />
    );
  }

  if (preview.type === "office") {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/80 py-16 text-center">
        {preview.variant === "spreadsheet" ? (
          <FileSpreadsheet size={52} className="text-emerald-500" />
        ) : (
          <Presentation size={52} className="text-orange-500" />
        )}
        <p className="mt-5 text-base font-semibold text-foreground">{item.name}</p>
        <p className="mt-2 max-w-sm text-sm text-muted-foreground">{preview.message}</p>
        <a href={downloadUrl} className="mt-6">
          <Button size="sm">Download to open</Button>
        </a>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/80 py-16 text-center">
      <File size={44} className="text-muted-foreground" />
      <p className="mt-4 text-sm font-semibold text-foreground">
        {preview.type === "error" ? "Preview unavailable" : "No inline preview"}
      </p>
      <p className="mt-2 max-w-xs text-xs text-muted-foreground">
        {preview.message || "Download to open in the native app."}
      </p>
      <a href={downloadUrl} className="mt-5">
        <Button size="sm">Download</Button>
      </a>
    </div>
  );
}

interface PreviewFullscreenModalProps {
  item: FilePreviewItem;
  preview: PreviewState;
  open: boolean;
  onClose: () => void;
}

/**
 * Full-screen preview modal with close control.
 */
export function PreviewFullscreenModal({ item, preview, open, onClose }: PreviewFullscreenModalProps) {
  const downloadUrl = `/api/files/${item.id}/content?mode=download`;

  const handleKey = useCallback((e: KeyboardEvent) => {
    if (e.key === "Escape") onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    document.addEventListener("keydown", handleKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.body.style.overflow = "";
    };
  }, [open, handleKey]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[200] flex flex-col bg-background/95 backdrop-blur-md">
      <header className="flex shrink-0 items-center gap-4 border-b border-border bg-card/80 px-4 py-3 md:px-6">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{item.name}</p>
          <p className="text-[11px] text-muted-foreground">
            {formatSize(item.sizeBytes)}
            {item.uploaderName && ` · ${item.uploaderName}`}
          </p>
        </div>
        <a
          href={downloadUrl}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
        >
          <Download size={14} /> Download
        </a>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label="Close preview"
        >
          <X size={20} />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-4 md:p-6">
        <FilePreviewBody item={item} preview={preview} expanded />
      </div>
    </div>
  );
}

/**
 * Copies the file's content URL to the clipboard with a brief confirmation.
 */
function CopyLinkButton({ fileId }: { fileId: string }) {
  const [copied, setCopied] = useState(false);

  const copy = useCallback(async () => {
    const url = `${window.location.origin}/api/files/${fileId}/content`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked (insecure context / denied) — leave the label unchanged.
    }
  }, [fileId]);

  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
    >
      {copied ? <><Check size={14} className="text-emerald-500" /> Copied</> : <><Link2 size={14} /> Copy link</>}
    </button>
  );
}

/**
 * Tasks linked to the current file, resolved from the file→tasks endpoint.
 */
function LinkedTasks({ fileId }: { fileId: string }) {
  // Keyed by fileId so switching files derives "loading" (null) without a
  // synchronous reset in the effect body.
  const [loaded, setLoaded] = useState<{ file: string; tasks: TaskRef[] } | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/files/${fileId}/tasks`)
      .then(r => (r.ok ? r.json() : { tasks: [] }))
      .then(d => { if (active) setLoaded({ file: fileId, tasks: d.tasks || [] }); })
      .catch(() => { if (active) setLoaded({ file: fileId, tasks: [] }); });
    return () => { active = false; };
  }, [fileId]);

  const tasks = loaded && loaded.file === fileId ? loaded.tasks : null;
  if (tasks === null) return null;

  return (
    <div className="mt-3 border-t border-border/60 pt-3">
      <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Linked tasks</p>
      {tasks.length === 0 ? (
        <p className="text-xs text-muted-foreground">No tasks linked to this file.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {tasks.map(t => <TaskRefChip key={t.id} refData={t} />)}
        </div>
      )}
    </div>
  );
}

interface FilePreviewPanelProps {
  item: FilePreviewItem | null;
  onClose: () => void;
  headerIcon?: React.ReactNode;
}

/**
 * Side-panel file preview with maximize action.
 */
export function FilePreviewPanel({ item, onClose, headerIcon }: FilePreviewPanelProps) {
  const preview = useFilePreview(item);
  // Store which file is maximized rather than a bare flag: selecting a different
  // file then implicitly collapses the modal, no reset effect needed.
  const [maximizedId, setMaximizedId] = useState<string | null>(null);
  const maximized = !!item && maximizedId === item.id;

  if (!item) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-muted/60">
          <FileText size={28} className="text-muted-foreground" />
        </div>
        <p className="text-sm font-medium text-foreground">Select a file to preview</p>
        <p className="mt-1 max-w-[220px] text-xs text-muted-foreground">
          CSV, PDF, Word, images, video, JSON, and text render inline.
        </p>
      </div>
    );
  }

  if (item.kind === "folder") {
    return (
      <div className="flex h-full flex-col p-6">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            {headerIcon}
            <div className="min-w-0">
              <h3 className="truncate text-base font-semibold">{item.name}</h3>
              <p className="text-xs text-muted-foreground">Folder</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-muted-foreground hover:bg-muted lg:hidden">
            <X size={16} />
          </button>
        </div>
        <p className="mt-6 text-sm text-muted-foreground">Double-click to open this folder.</p>
      </div>
    );
  }

  const downloadUrl = `/api/files/${item.id}/content?mode=download`;

  return (
    <>
      <div className="flex h-full min-h-0 flex-col">
        <div className="shrink-0 border-b border-border p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-3">
              {headerIcon}
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold">{item.name}</h3>
                <p className="text-[11px] text-muted-foreground">
                  {formatSize(item.sizeBytes)}
                  {item.uploaderName && ` · ${item.uploaderName}`}
                </p>
              </div>
            </div>
            <button onClick={onClose} className="rounded-lg p-1 text-muted-foreground hover:bg-muted lg:hidden">
              <X size={16} />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={downloadUrl}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
            >
              <Download size={14} /> Download
            </a>
            <button
              type="button"
              onClick={() => setMaximizedId(item.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
            >
              <Maximize2 size={14} /> Expand
            </button>
            <CopyLinkButton fileId={item.id} />
          </div>
          <LinkedTasks fileId={item.id} />
        </div>
        <div className="min-h-0 flex-1 overflow-auto bg-muted/15 p-3">
          <FilePreviewBody item={item} preview={preview} />
        </div>
      </div>
      <PreviewFullscreenModal
        item={item}
        preview={preview}
        open={maximized}
        onClose={() => setMaximizedId(null)}
      />
    </>
  );
}
