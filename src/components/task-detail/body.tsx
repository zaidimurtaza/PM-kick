"use client";

import { useEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The unified task body — one surface holding description → attachments →
 * checklist → comments → activity, separated by dividers rather than stacked
 * boxes. It doubles as the upload drop zone: dragging files anywhere over it, or
 * pasting an image from the clipboard while the task is open, routes to
 * `onUpload` (the parent attaches them and they surface under Attachments).
 */
export function TaskBody({ canUpload, onUpload, children }: {
  canUpload: boolean;
  onUpload: (files: File[]) => void;
  children: React.ReactNode;
}) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);

  // Clipboard-paste of an image anywhere on the page attaches it. Listener lives
  // for the component's lifetime; the async handler only sets state after work.
  useEffect(() => {
    if (!canUpload) return;
    function onPaste(e: ClipboardEvent) {
      const files = e.clipboardData?.files;
      if (!files || files.length === 0) return;
      const images = Array.from(files).filter(f => f.type.startsWith("image/"));
      if (images.length) onUpload(images);
    }
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [canUpload, onUpload]);

  if (!canUpload) {
    return <div className="card-surface divide-y divide-border/70">{children}</div>;
  }

  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  return (
    <div
      onDragEnter={e => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current += 1;
        setDragging(true);
      }}
      onDragOver={e => { if (hasFiles(e)) e.preventDefault(); }}
      onDragLeave={e => {
        if (!hasFiles(e)) return;
        depth.current -= 1;
        if (depth.current <= 0) { depth.current = 0; setDragging(false); }
      }}
      onDrop={e => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current = 0;
        setDragging(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length) onUpload(files);
      }}
      className={cn(
        "card-surface divide-y divide-border/70 transition-shadow",
        dragging && "ring-2 ring-[hsl(var(--amber))]",
      )}
    >
      {dragging && (
        <div className="pointer-events-none flex items-center justify-center gap-2 bg-[hsl(var(--amber)/0.08)] px-5 py-2 text-xs font-medium text-[hsl(var(--amber))]">
          <Upload size={14} /> Drop files to attach them to this task
        </div>
      )}
      {children}
    </div>
  );
}
