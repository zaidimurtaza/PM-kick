"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Loader2, Paperclip, Square, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  MentionPicker, type AnchorRect, type Mention, type MentionTabId,
} from "./mention-picker";
import type { AgentModelInfo } from "@/lib/agent/types";

/** A file uploaded into the workspace and referenced by the next message. */
export interface Attachment {
  fileId: string;
  name: string;
  /** Text extracted client-side for plain-text formats, so the agent can read it. */
  excerpt?: string;
}

const MAX_ROWS_PX = 200;
/** Formats whose contents we inline so the model can actually read them. */
const TEXT_TYPES = /\.(md|txt|csv|json|log|yml|yaml)$/i;
const MAX_EXCERPT = 8000;

interface OpenMention {
  trigger: "/" | "@";
  query: string;
  start: number;
  anchor: AnchorRect;
}

/**
 * Chat composer: auto-growing textarea, "/" and "@" entity linking, workspace
 * file attachment, model picker and send/stop.
 *
 * Wrapped in a gradient shell so the input reads as a floating AI surface
 * rather than a flat bar stuck to the viewport edge.
 */
export function Composer({
  onSend, onStop, busy, disabled, models, model, onModelChange, projectId, compact,
}: {
  onSend: (text: string, attachments: Attachment[], references: Mention[]) => void;
  onStop: () => void;
  busy: boolean;
  disabled: boolean;
  models: AgentModelInfo[];
  model: string;
  onModelChange: (id: string) => void;
  /** Project that attachments are uploaded into; attachment is disabled without one. */
  projectId: string | null;
  /** Slightly tighter padding when nested inside the empty-state hero. */
  compact?: boolean;
}) {
  const [value, setValue] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [references, setReferences] = useState<Mention[]>([]);
  const [uploading, setUploading] = useState(false);

  const [mentionQuery, setMentionQuery] = useState<OpenMention | null>(null);
  const [mentionTab, setMentionTab] = useState<MentionTabId>("all");
  const [mentionResults, setMentionResults] = useState<{ key: string; items: Mention[] }>({ key: "", items: [] });
  const [activeIndex, setActiveIndex] = useState(0);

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
    // Drop the /token from the message — the link travels as a chip + structured reference.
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
    if (!projectId) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append("projectId", projectId);
      form.append("file", file);
      const res = await fetch("/api/files", { method: "POST", body: form });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      const excerpt = TEXT_TYPES.test(file.name)
        ? (await file.text()).slice(0, MAX_EXCERPT)
        : undefined;
      setAttachments(prev => [...prev, { fileId: data.item.id, name: data.item.name, excerpt }]);
    } catch {
      // Surfaced by the empty attachment list; the message can still be sent.
    } finally {
      setUploading(false);
    }
  }

  const activeRefs = references;

  return (
    <div className="relative w-full">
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
          className={cn(
            "agent-composer-inner cursor-text",
            compact ? "px-0.5 py-0.5" : "",
          )}
          onMouseDown={e => {
            if ((e.target as HTMLElement).tagName === "DIV") {
              e.preventDefault();
              textareaRef.current?.focus();
            }
          }}
          onDragOver={e => { if (projectId) e.preventDefault(); }}
          onDrop={e => {
            if (!projectId) return;
            e.preventDefault();
            for (const f of Array.from(e.dataTransfer.files).slice(0, 3)) void upload(f);
          }}
        >
          {(attachments.length > 0 || activeRefs.length > 0) && (
            <div className="flex flex-wrap gap-1.5 px-3 pt-3">
            {activeRefs.map(r => (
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
                <span key={a.fileId} className="flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs text-foreground">
                  <Paperclip size={11} className="text-muted-foreground" />
                  {a.name}
                  {a.excerpt && <span className="text-[10px] text-muted-foreground">· readable</span>}
                  <button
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
            placeholder={disabled ? "Add an AI provider key to enable the agent" : "Ask anything — type / to link a task, sprint, or person"}
            className={cn(
              "w-full resize-none bg-transparent px-4 text-[14px] leading-6 text-foreground placeholder:text-muted-foreground focus:outline-none disabled:opacity-50",
              compact ? "py-3" : "py-3.5",
            )}
          />

          <div className="flex items-center gap-2 px-3 pb-2.5">
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }}
            />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={!projectId || uploading || disabled}
              title={projectId ? "Attach a file to the workspace" : "No project available to store files"}
              className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-30"
            >
              {uploading ? <Loader2 size={15} className="animate-spin" /> : <Paperclip size={15} />}
            </button>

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
              <kbd className="rounded bg-muted px-1 py-0.5">/</kbd> link ·{" "}
              <kbd className="rounded bg-muted px-1 py-0.5">↵</kbd> send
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
