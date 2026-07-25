"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SectionTitle } from "@/components/ui";
import { RichEditor } from "@/components/rich-editor";
import { Markdown } from "@/components/markdown";
import { extractTaskRefs, normalizeTaskRefsInMarkdown } from "@/lib/task-ref-utils";
import { resolveTaskKeys } from "@/components/task-detail/sync-links";
import { cn } from "@/lib/utils";
import type { PatchFn } from "./types";

const SAVE_DEBOUNCE_MS = 700;

/**
 * Task description with Linear-style interaction: click to focus, debounced
 * auto-save, no Edit/Save buttons. Viewers see rendered markdown with badges.
 */
export function DescriptionBlock({ description, canManage, onPatch, onEditingChange }: {
  description: string; canManage: boolean; onPatch: PatchFn;
  onEditingChange?: (editing: boolean) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(description);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const lastSaved = useRef(description);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    if (!editing && description !== lastSaved.current) {
      setDraft(description);
      lastSaved.current = description;
    }
  }, [description, editing]);

  useEffect(() => () => { if (saveTimer.current) clearTimeout(saveTimer.current); }, []);

  const persist = useCallback(async (value: string) => {
    if (value === lastSaved.current || saving.current) return;
    saving.current = true;
    setSaveState("saving");

    let normalized = value;
    const { ids } = extractTaskRefs(value);
    if (ids.length) {
      const idToKey = await resolveTaskKeys(ids);
      normalized = normalizeTaskRefsInMarkdown(value, idToKey);
      if (normalized !== value) setDraft(normalized);
    }

    const ok = await onPatch({ description: normalized });
    saving.current = false;
    if (ok) {
      lastSaved.current = normalized;
      setSaveState("saved");
      setTimeout(() => setSaveState(s => (s === "saved" ? "idle" : s)), 2000);
    } else {
      setSaveState("idle");
    }
  }, [onPatch]);

  const scheduleSave = useCallback((value: string) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { persist(value); }, SAVE_DEBOUNCE_MS);
  }, [persist]);

  function startEditing() {
    if (!canManage) return;
    setDraft(description);
    setEditing(true);
    onEditingChange?.(true);
  }

  function stopEditing() {
    setEditing(false);
    onEditingChange?.(false);
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (draft !== lastSaved.current) persist(draft);
  }

  function onChange(value: string) {
    setDraft(value);
    scheduleSave(value);
  }

  const saveHint =
    saveState === "saving" ? "Saving…"
      : saveState === "saved" ? "Saved"
        : null;

  if (!canManage) {
    return (
      <section className="p-5">
        <SectionTitle>Description</SectionTitle>
        {description.trim() ? (
          <Markdown>{description}</Markdown>
        ) : (
          <p className="text-sm text-muted-foreground">No description.</p>
        )}
      </section>
    );
  }

  return (
    <section className="p-5">
      <SectionTitle
        action={
          saveHint
            ? <span className={cn("text-xs", saveState === "saved" ? "text-emerald-500" : "text-muted-foreground")}>{saveHint}</span>
            : undefined
        }
      >
        Description
      </SectionTitle>

      {editing ? (
        <RichEditor
          bare
          autoFocus
          value={draft}
          onChange={onChange}
          minHeight={120}
          placeholder="Add a description…"
          onFocusChange={focused => { if (!focused) stopEditing(); }}
        />
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={startEditing}
          onKeyDown={e => { if (e.key === "Enter" || e.key === " ") startEditing(); }}
          className={cn(
            "-mx-1 min-h-[80px] cursor-text rounded-lg px-1 py-1 transition-colors hover:bg-muted/30",
            !description.trim() && "text-muted-foreground",
          )}
        >
          {description.trim() ? (
            <Markdown>{description}</Markdown>
          ) : (
            <p className="text-sm">Click to add a description…</p>
          )}
        </div>
      )}
    </section>
  );
}
