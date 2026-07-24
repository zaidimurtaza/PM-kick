"use client";

import { useState } from "react";
import { SectionTitle, Button } from "@/components/ui";
import { RichEditor } from "@/components/rich-editor";
import { Markdown } from "@/components/markdown";
import type { PatchFn } from "./types";

/**
 * Task description. Read view renders through `TaskRefText`, so any task key or
 * pasted task URL in the text becomes an interactive chip; editing (lead only)
 * swaps in the rich Markdown editor.
 */
export function DescriptionBlock({ description, canManage, onPatch }: {
  description: string; canManage: boolean; onPatch: PatchFn;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(description);
  const [saving, setSaving] = useState(false);

  function start() {
    setDraft(description);
    setEditing(true);
  }

  async function save() {
    setSaving(true);
    const ok = await onPatch({ description: draft });
    setSaving(false);
    if (ok) setEditing(false);
  }

  return (
    <section className="card-surface p-5">
      <SectionTitle
        action={
          canManage && !editing
            ? <button onClick={start} className="text-xs font-medium text-accent hover:underline">Edit</button>
            : undefined
        }
      >
        Description
      </SectionTitle>

      {editing ? (
        <div className="space-y-3">
          <RichEditor value={draft} onChange={setDraft} minHeight={160} placeholder="Add a description…" />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setEditing(false)} disabled={saving}>Cancel</Button>
            <Button size="sm" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
          </div>
        </div>
      ) : description.trim() ? (
        <Markdown>{description}</Markdown>
      ) : (
        <p className="text-sm text-muted-foreground">
          No description yet.{canManage ? " Click Edit to add one." : ""}
        </p>
      )}
    </section>
  );
}
