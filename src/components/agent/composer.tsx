"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, FolderOpen, Loader2, Plus, Square, Upload, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  MentionPicker, type AnchorRect, type Mention, type MentionTabId,
} from "./mention-picker";
import { AgentFilePicker } from "./agent-file-picker";
import { FileThumbnail, isImageFile } from "./file-thumbnail";
import type { AgentModelInfo } from "@/lib/agent/types";

/** A workspace file referenced by the next message. */
export interface Attachment {
  fileId: string;
  name: string;
  mimeType?: string;
  /** Client-side text preview for plain-text formats (server re-extracts). */
  excerpt?: string;
  source: "upload" | "existing";
}

const MAX_ATTACHMENTS = 3;
const MAX_ROWS_PX = 200;
const TEXT_TYPES = /\.(md|txt|csv|json|log|yml|yaml)$/i;
const MAX_EXCERPT = 8000;
const BINARY_TYPES = /\.(pdf|png|jpe?g|gif|webp|docx?|xlsx?|pptx?)$/i;

interface OpenMention {
  trigger: "/" | "@";
  query: string;
  start: number;
  anchor: AnchorRect;
}

/**
 * Chat composer: auto-growing textarea, "/" and "@" entity linking, workspace
 * file attachments (upload or pick from team Files), model picker and send/stop.
 */
export function Composer({
  onSend, onStop, busy, disabled, models, model, onModelChange, teams, compact,
}: {
  onSend: (text: string, attachments: Attachment[], references: Mention[]) => void;
  onStop: () => void;
  busy: boolean;
  disabled: boolean;
  models: AgentModelInfo[];
  model: string;
  onModelChange: (id: string) => void;
  teams: { slug: string; name: string }[];
  compact?: boolean;
}) {
  const [value, setValue] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [references, setReferences] = useState<Mention[]>([]);
  const [uploading, setUploading] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const [mentionQuery, setMentionQuery] = useState<OpenMention | null>(null);
  const [mentionTab, setMentionTab] = useState<MentionTabId>("all");
  const [mentionResults, setMentionResults] = useState<{ key: string; items: Mention[] }>({ key: "", items: [] });
  const [activeIndex, setActiveIndex] = useState(0);

  const teamSlug = teams[0]?.slug ?? null;
  const currentModel = models.find(m => m.id === model);
  const hasBinaryAttachment = attachments.some(a =>
    BINARY_TYPES.test(a.name) || a.mimeType?.startsWith("image/") || a.mimeType === "application/pdf",
  );
  const visionWarning = hasBinaryAttachment && currentModel && !currentModel.supportsVision;

  const mentionKey = mentionQuery ? `${mentionQuery.trigger}:${mentionQuery.query}` : "";
  const mentions = mentionResults.key === mentionKey ? mentionResults.items : [];
  const mentionLoading = mentionQuery !== null && mentionResults.key !== mentionKey;

  const visibleMentions = useMemo(() => {
    if (!mentionQuery || mentionQuery.trigger === "@" || mentionTab === "all") return mentions;
    return mentions.filter(m => m.kind === mentionTab);
  }, [mentions, mentionQuery, mentionTab]);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_ROWS_PX)}px`;
  }, [value]);

  useEffect(() => {
    setMentionTab(mentionQuery?.trigger === "@" ? "person" : "all");
    setActiveIndex(0);
  }, [mentionQuery?.trigger, mentionQuery?.query]);

  useEffect(() => {
    if (!attachMenuOpen) return;
    function onDown(e: MouseEvent) {
      if (attachMenuRef.current && !attachMenuRef.current.contains(e.target as Node)) {
        setAttachMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [attachMenuOpen]);

  const detectMention = useCallback((text: string, caret: number): OpenMention | null => {
    const upto = text.slice(0, caret);
    const match = upto.match(/(^|\s)([/@])([\w.-]*)$/);
    if (!match) return null;
    const box = cardRef.current?.getBoundingClientRect();
    if (!box) return null;
    return {
      trigger: match[2] as "/" | "@",
      query: match[3],
      start: caret - match[3].length - 1,
      anchor: { left: box.left, top: box.top, bottom: box.bottom, width: box.width },
    };
  }, []);

  useEffect(() => {
    if (!mentionQuery) return;
    let active = true;
    const key = `${mentionQuery.trigger}:${mentionQuery.query}`;
    const kind = mentionQuery.trigger === "@" ? "&kind=person" : "";
    const timer = setTimeout(() => {
      fetch(`/api/agent/mentions?q=${encodeURIComponent(mentionQuery.query)}${kind}`)
        .then(r => (r.ok ? r.json() : { mentions: [] }))
        .then((d: { mentions?: Mention[] }) => {
          if (!active) return;
          setMentionResults({ key, items: d.mentions ?? [] });
          setActiveIndex(0);
        })
        .catch(() => { if (active) setMentionResults({ key, items: [] }); });
    }, 120);
    return () => { active = false; clearTimeout(timer); };
  }, [mentionQuery]);

  function change(next: string, caret: number) {
    setValue(next);
    setMentionQuery(detectMention(next, caret));
  }

  function insertMention(m: Mention) {
    if (!mentionQuery) return;
    const before = value.slice(0, mentionQuery.start);
    const after = value.slice(mentionQuery.start + mentionQuery.query.length + 1);
    const next = `${before}${after.startsWith(" ") ? after.slice(1) : after}`;
    setValue(next);
    setMentionQuery(null);
    setReferences(prev =>
      prev.some(r => r.kind === m.kind && r.id === m.id) ? prev : [...prev, m]);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      const caret = before.length;
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  }

  function removeReference(kind: Mention["kind"], id: string) {
    setReferences(prev => prev.filter(r => !(r.kind === kind && r.id === id)));
  }

  function addAttachments(items: Attachment[]) {
    setAttachments(prev => {
      const seen = new Set(prev.map(a => a.fileId));
      const merged = [...prev];
      for (const item of items) {
        if (merged.length >= MAX_ATTACHMENTS) break;
        if (seen.has(item.fileId)) continue;
        seen.add(item.fileId);
        merged.push(item);
      }
      return merged.slice(0, MAX_ATTACHMENTS);
    });
  }

  function submit() {
    const text = value.trim();
    if ((!text && references.length === 0 && attachments.length === 0) || busy || disabled) return;
    onSend(text, attachments, references);
    setValue("");
    setAttachments([]);
    setReferences([]);
    setMentionQuery(null);
  }

  function keyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (mentionQuery && visibleMentions.length > 0) {
      if (e.key === "ArrowDown") { e.preventDefault(); setActiveIndex(i => (i + 1) % visibleMentions.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setActiveIndex(i => (i - 1 + visibleMentions.length) % visibleMentions.length); return; }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); insertMention(visibleMentions[activeIndex]); return; }
    }
    if (mentionQuery && e.key === "Escape") { e.preventDefault(); setMentionQuery(null); return; }
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); }
  }

  async function upload(file: File) {
    if (!teamSlug || attachments.length >= MAX_ATTACHMENTS) return;
    setUploading(true);
    setAttachMenuOpen(false);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`/api/files?team=${encodeURIComponent(teamSlug)}`, { method: "POST", body: form });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      const excerpt = TEXT_TYPES.test(file.name)
        ? (await file.text()).slice(0, MAX_EXCERPT)
        : undefined;
      addAttachments([{
        fileId: data.item.id,
        name: data.item.name,
        mimeType: data.item.mimeType ?? file.type,
        excerpt,
        source: "upload",
      }]);
    } catch {
      // Upload failed silently — user can retry
    } finally {
      setUploading(false);
    }
  }

  function onFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    const room = MAX_ATTACHMENTS - attachments.length;
    for (const f of files.slice(0, room)) void upload(f);
  }

  const canAttach = !!teamSlug && attachments.length < MAX_ATTACHMENTS && !disabled;

  return (
    <div className="relative w-full">
      {pickerOpen && teamSlug && (
        <AgentFilePicker
          teamSlug={teamSlug}
          teams={teams}
          maxPick={MAX_ATTACHMENTS}
          alreadySelected={attachments.map(a => a.fileId)}
          onClose={() => setPickerOpen(false)}
          onConfirm={files => {
            addAttachments(files.map(f => ({ ...f, source: "existing" as const })));
            setPickerOpen(false);
          }}
        />
      )}

      {mentionQuery && (
        <MentionPicker
          items={visibleMentions}
          allItems={mentions}
          activeIndex={activeIndex}
          onPick={insertMention}
          onHover={setActiveIndex}
          loading={mentionLoading}
          query={mentionQuery.query}
          anchor={mentionQuery.anchor}
          onDismiss={() => setMentionQuery(null)}
          trigger={mentionQuery.trigger}
          tab={mentionTab}
          onTabChange={tab => { setMentionTab(tab); setActiveIndex(0); }}
        />
      )}

      <div className="agent-composer-shell">
        <div
          ref={cardRef}
          className={cn("agent-composer-inner cursor-text", compact && "px-0.5 py-0.5")}
          onMouseDown={e => {
            if ((e.target as HTMLElement).tagName === "DIV") {
              e.preventDefault();
              textareaRef.current?.focus();
            }
          }}
          onDragOver={e => { if (canAttach) e.preventDefault(); }}
          onDrop={e => {
            if (!canAttach) return;
            e.preventDefault();
            const room = MAX_ATTACHMENTS - attachments.length;
            for (const f of Array.from(e.dataTransfer.files).slice(0, room)) void upload(f);
          }}
        >
          {visionWarning && (
            <p className="mx-3 mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              Images/PDFs work best with Claude or Gemini — this model may only see text excerpts.
            </p>
          )}

          {(attachments.length > 0 || references.length > 0) && (
            <div className="flex flex-wrap gap-1.5 px-3 pt-3">
              {references.map(r => (
                <span
                  key={`${r.kind}:${r.id}`}
                  className="flex items-center gap-1.5 rounded-full bg-[hsl(var(--amber)/0.12)] px-2.5 py-1 text-xs font-medium text-foreground ring-1 ring-[hsl(var(--amber)/0.3)]"
                >
                  <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{r.kind}</span>
                  {r.label}
                  <button
                    type="button"
                    onClick={() => removeReference(r.kind, r.id)}
                    className="rounded-full p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                    aria-label={`Remove ${r.label}`}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
              {attachments.map(a => (
                <span key={a.fileId} className="flex items-center gap-1.5 rounded-full bg-muted py-0.5 pl-0.5 pr-2.5 text-xs text-foreground">
                  {isImageFile(a.mimeType, a.name) ? (
                    <FileThumbnail fileId={a.fileId} name={a.name} className="h-6 w-6 rounded-full" />
                  ) : a.source === "existing" ? (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-background">
                      <FolderOpen size={11} className="text-muted-foreground" />
                    </span>
                  ) : (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-background">
                      <Upload size={11} className="text-muted-foreground" />
                    </span>
                  )}
                  <span className="max-w-[140px] truncate">{a.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments(prev => prev.filter(x => x.fileId !== a.fileId))}
                    className="rounded-full p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                    aria-label={`Remove ${a.name}`}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}

          <textarea
            ref={textareaRef}
            value={value}
            rows={1}
            disabled={disabled}
            onChange={e => change(e.target.value, e.target.selectionStart)}
            onKeyDown={keyDown}
            onClick={e => setMentionQuery(detectMention(value, e.currentTarget.selectionStart))}
            placeholder={disabled ? "Add an AI provider key to enable the agent" : "Ask anything — type / to link a task, + to attach files"}
            className={cn(
              "w-full resize-none bg-transparent px-4 text-[14px] leading-6 text-foreground placeholder:text-muted-foreground focus:outline-none disabled:opacity-50",
              compact ? "py-3" : "py-3.5",
            )}
          />

          <div className="flex items-center gap-2 px-3 pb-2.5">
            <input
              ref={fileRef}
              type="file"
              multiple
              className="hidden"
              onChange={onFilesSelected}
            />

            <div ref={attachMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setAttachMenuOpen(v => !v)}
                disabled={!canAttach || uploading}
                title={teamSlug ? `Attach files (max ${MAX_ATTACHMENTS})` : "Join a team to attach files"}
                className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-30"
                aria-label="Attach files"
              >
                {uploading ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
              </button>
              {attachMenuOpen && canAttach && (
                <div className="absolute bottom-full left-0 z-50 mb-1 w-48 overflow-hidden rounded-xl border border-border bg-[hsl(var(--card-solid))] py-1 shadow-lg">
                  <button
                    type="button"
                    onClick={() => { setAttachMenuOpen(false); fileRef.current?.click(); }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted"
                  >
                    <Upload size={14} /> Upload new
                  </button>
                  <button
                    type="button"
                    onClick={() => { setAttachMenuOpen(false); setPickerOpen(true); }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted"
                  >
                    <FolderOpen size={14} /> Choose from team Files
                  </button>
                </div>
              )}
            </div>

            {models.length > 1 && (
              <select
                value={model}
                onChange={e => onModelChange(e.target.value)}
                className="max-w-[190px] truncate rounded-lg border-0 bg-transparent py-1 text-xs text-muted-foreground focus:outline-none focus:ring-0"
              >
                {models.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            )}

            <span className="ml-auto hidden text-[10px] text-muted-foreground sm:inline">
              <kbd className="rounded bg-muted px-1 py-0.5">+</kbd> files ·{" "}
              <kbd className="rounded bg-muted px-1 py-0.5">/</kbd> link
            </span>

            {busy ? (
              <button
                onClick={onStop}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-foreground text-background transition-opacity hover:opacity-90"
                aria-label="Stop generating"
              >
                <Square size={13} />
              </button>
            ) : (
              <button
                onClick={submit}
                disabled={(!value.trim() && references.length === 0 && attachments.length === 0) || disabled}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-foreground text-background transition-opacity disabled:opacity-30"
                aria-label="Send message"
              >
                <ArrowUp size={15} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
