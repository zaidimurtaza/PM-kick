"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { TaskRef, StoryStatus } from "@/lib/types";
import { taskRefTooltip } from "@/lib/badge-tooltips";
import { StatusIcon } from "./board-icons";
import { TaskTypeIcon } from "./pm-badges";

/**
 * Batched, cached resolver for task references. Chips register the key/id they
 * need; we flush once per tick and share results app-wide so a description full
 * of `ENG-*` mentions resolves in a single request.
 */
const cache = new Map<string, TaskRef | null>();
const pendingKeys = new Set<string>();
const pendingIds = new Set<string>();
const waiters = new Set<() => void>();
let scheduled = false;

function schedule() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(async () => {
    scheduled = false;
    const keys = [...pendingKeys]; pendingKeys.clear();
    const ids = [...pendingIds]; pendingIds.clear();
    if (!keys.length && !ids.length) return;
    const params = new URLSearchParams();
    if (keys.length) params.set("keys", keys.join(","));
    if (ids.length) params.set("ids", ids.join(","));
    try {
      const res = await fetch(`/api/tasks/resolve?${params}`);
      const data = res.ok ? await res.json() : { refs: [] };
      const refs: TaskRef[] = data.refs || [];
      for (const r of refs) {
        cache.set(r.id, r);
        cache.set(r.taskKey.toUpperCase(), r);
      }
      // Anything unresolved is cached as a miss so we don't retry forever.
      for (const k of keys) if (!cache.has(k.toUpperCase())) cache.set(k.toUpperCase(), null);
      for (const id of ids) if (!cache.has(id)) cache.set(id, null);
    } catch {
      for (const k of keys) cache.set(k.toUpperCase(), null);
      for (const id of ids) cache.set(id, null);
    }
    waiters.forEach(w => w());
  });
}

/** Resolves a key or id, using the shared cache. Returns undefined while loading. */
function useTaskRef(keyOrId: string, isId: boolean): TaskRef | null | undefined {
  const cacheKey = isId ? keyOrId : keyOrId.toUpperCase();
  const [, force] = useState(0);
  const cached = cache.get(cacheKey);
  useEffect(() => {
    if (cache.has(cacheKey)) return;
    if (isId) pendingIds.add(keyOrId); else pendingKeys.add(keyOrId);
    const w = () => force(n => n + 1);
    waiters.add(w);
    schedule();
    return () => { waiters.delete(w); };
  }, [cacheKey, keyOrId, isId]);
  return cache.has(cacheKey) ? cached : undefined;
}

function statusTint(status: StoryStatus): string {
  return status === "done" ? "line-through opacity-70" : "";
}

/**
 * Inline task-reference badge: shows the key, resolves the title on demand,
 * reveals a hover card, and links straight to the task. Give it a `taskKey`
 * or a raw task `id` (from a pasted URL); pass a preloaded `ref` to skip fetch.
 */
export function TaskRefChip({ taskKey, taskId, refData: preloaded }: {
  taskKey?: string; taskId?: string; refData?: TaskRef;
}) {
  const lookup = preloaded ?? undefined;
  const resolved = useTaskRef(taskId ?? taskKey ?? "", !!taskId && !taskKey);
  const r = lookup ?? resolved;
  const displayKey = taskKey || preloaded?.taskKey || "";

  // Unresolved / not found → plain muted token, no dead link.
  if (r === null || (r === undefined && !displayKey)) {
    return (
      <span title="Task not found — this reference could not be resolved" className="font-mono-ui text-[12px] text-muted-foreground">
        {displayKey || "task"}
      </span>
    );
  }
  if (r === undefined) {
    return (
      <span title="Loading task reference…" className="inline-flex items-center gap-1 rounded border border-border bg-muted/40 px-1 py-0.5 align-baseline font-mono-ui text-[11px] text-muted-foreground">
        {displayKey || "…"}
      </span>
    );
  }

  const truncated = r.title.length > 42 ? `${r.title.slice(0, 42)}…` : r.title;
  const tip = taskRefTooltip(r.taskKey, r.title, r.status);

  return (
    <span className="group/ref relative inline-flex max-w-full align-baseline">
      <Link
        href={`/teams/${r.teamSlug}/tasks/${r.id}`}
        title={tip}
        className={cn(
          "inline-flex max-w-full items-center gap-1.5 rounded-md border border-border/80 bg-muted/40 px-1.5 py-0.5 align-baseline text-[12px] font-medium text-foreground no-underline transition-colors",
          "hover:border-border hover:bg-muted/70",
        )}
      >
        <StatusIcon status={r.status} size={13} className="shrink-0" />
        <span className="font-mono-ui shrink-0 text-[11px] text-muted-foreground">{r.taskKey}</span>
        <span className={cn("min-w-0 truncate", statusTint(r.status))}>{truncated}</span>
      </Link>
      {/* Hover card */}
      <span className="pointer-events-none absolute left-0 top-full z-50 mt-1 hidden w-72 rounded-lg border border-border bg-[hsl(var(--card-solid))] p-2.5 text-left shadow-xl group-hover/ref:block">
        <span className="mb-1 flex items-center gap-1.5">
          <TaskTypeIcon type={r.type} size={13} />
          <span className="font-mono-ui text-[11px] text-muted-foreground">{r.taskKey}</span>
          <span className="ml-auto"><StatusIcon status={r.status} size={13} /></span>
        </span>
        <span className={cn("block text-[13px] font-medium leading-snug text-foreground", statusTint(r.status))}>{r.title}</span>
      </span>
    </span>
  );
}

// Matches ENG-142, DES-7 as whole words.
const KEY_RE = /\b([A-Z][A-Z0-9]{1,9})-(\d+)\b/g;
// Matches a task URL and captures the task id (UUID).
const URL_RE = /https?:\/\/[^\s)]+\/teams\/[^/\s]+\/tasks\/([0-9a-f-]{36})/gi;

type Token = { text: string } | { key: string } | { id: string };

/** Splits text into plain runs and task references (keys and pasted URLs). */
function tokenize(text: string): Token[] {
  const marks: { start: number; end: number; token: Token }[] = [];
  for (const m of text.matchAll(URL_RE)) marks.push({ start: m.index!, end: m.index! + m[0].length, token: { id: m[1]! } });
  for (const m of text.matchAll(KEY_RE)) {
    const start = m.index!, end = start + m[0].length;
    if (marks.some(x => start < x.end && end > x.start)) continue; // inside a URL already
    marks.push({ start, end, token: { key: m[0] } });
  }
  marks.sort((a, b) => a.start - b.start);
  const out: Token[] = [];
  let pos = 0;
  for (const mk of marks) {
    if (mk.start > pos) out.push({ text: text.slice(pos, mk.start) });
    out.push(mk.token);
    pos = mk.end;
  }
  if (pos < text.length) out.push({ text: text.slice(pos) });
  return out;
}

/**
 * Renders a plain-text string with inline task-reference chips for any task key
 * (ENG-142) or pasted task URL it contains.
 */
export function TaskRefText({ text, className }: { text: string; className?: string }) {
  const tokens = tokenize(text);
  return (
    <span className={className}>
      {tokens.map((t, i) => {
        if ("text" in t) return <span key={i}>{t.text}</span>;
        if ("key" in t) return <TaskRefChip key={i} taskKey={t.key} />;
        return <TaskRefChip key={i} taskId={t.id} />;
      })}
    </span>
  );
}
