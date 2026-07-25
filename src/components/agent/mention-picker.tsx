"use client";

import { useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Building2, FolderKanban, Hash, Layers, Timer, User,
} from "lucide-react";
import { cn } from "@/lib/utils";

/** Entity kinds the composer can reference. Mirrors /api/agent/mentions. */
export type MentionKind = "task" | "sprint" | "epic" | "project" | "person" | "team";
export type MentionTabId = "all" | MentionKind;

export interface Mention {
  kind: MentionKind;
  id: string;
  label: string;
  hint?: string;
}

/** Where the composer's input sits on screen when the picker opened. */
export interface AnchorRect {
  left: number;
  top: number;
  bottom: number;
  width: number;
}

const KIND_META: Record<MentionKind, { icon: typeof Hash; tint: string; noun: string }> = {
  task: { icon: Hash, tint: "text-[hsl(var(--amber))]", noun: "Task" },
  sprint: { icon: Timer, tint: "text-blue-500", noun: "Sprint" },
  epic: { icon: Layers, tint: "text-violet-500", noun: "Epic" },
  project: { icon: FolderKanban, tint: "text-emerald-500", noun: "Project" },
  person: { icon: User, tint: "text-pink-500", noun: "Person" },
  team: { icon: Building2, tint: "text-cyan-500", noun: "Team" },
};

const SLASH_TABS: { id: MentionTabId; label: string }[] = [
  { id: "all", label: "All" },
  { id: "task", label: "Tasks" },
  { id: "person", label: "People" },
  { id: "sprint", label: "Sprints" },
  { id: "epic", label: "Epics" },
  { id: "project", label: "Projects" },
  { id: "team", label: "Teams" },
];

/** Below this much room above the input, the menu opens downward instead. */
const MIN_SPACE_ABOVE = 280;
const GAP = 10;
const EDGE = 12;

/**
 * Dropdown of workspace entities, opened by "/" (anything) or "@" (people).
 *
 * "/" results are grouped behind tabs so a mixed search doesn't dump 24 rows
 * into one scroll. Scroll/resize dismiss ignores events inside the picker —
 * scrollIntoView for keyboard nav was closing the menu on hover.
 */
export function MentionPicker({
  items, allItems, activeIndex, onPick, onHover, loading, query, anchor, onDismiss, trigger, tab, onTabChange,
}: {
  items: Mention[];
  /** Full result set — used for tab counts while `items` is tab-filtered. */
  allItems: Mention[];
  activeIndex: number;
  onPick: (m: Mention) => void;
  onHover: (index: number) => void;
  loading: boolean;
  query: string;
  anchor: AnchorRect;
  onDismiss: () => void;
  trigger: "/" | "@";
  tab: MentionTabId;
  onTabChange: (tab: MentionTabId) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const showTabs = trigger === "/";
  const filtered = items;

  // Keep keyboard cursor in view — use instant scroll so we don't fire smooth
  // scroll animations that bubble dismiss handlers.
  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    node?.scrollIntoView({ block: "nearest", behavior: "instant" as ScrollBehavior });
  }, [activeIndex, filtered.length]);


  useEffect(() => {
    const dismiss = (e: Event) => {
      if (rootRef.current?.contains(e.target as Node)) return;
      onDismiss();
    };
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [onDismiss]);

  const spaceAbove = anchor.top - EDGE;
  const openUpward = spaceAbove >= MIN_SPACE_ABOVE;
  const style: React.CSSProperties = openUpward
    ? {
        left: anchor.left,
        width: anchor.width,
        bottom: window.innerHeight - anchor.top + GAP,
        maxHeight: spaceAbove - GAP,
      }
    : {
        left: anchor.left,
        width: anchor.width,
        top: anchor.bottom + GAP,
        maxHeight: window.innerHeight - anchor.bottom - GAP - EDGE,
      };

  const tabCounts = useMemo(() => {
    const counts: Partial<Record<MentionTabId, number>> = { all: allItems.length };
    for (const m of allItems) counts[m.kind] = (counts[m.kind] ?? 0) + 1;
    return counts;
  }, [allItems]);

  return createPortal(
    <div
      ref={rootRef}
      style={style}
      className="fixed z-[60] flex flex-col overflow-hidden rounded-xl border border-border/80 bg-[hsl(var(--card-solid))] shadow-[0_16px_48px_-12px_rgba(15,23,42,0.22)] dark:shadow-[0_16px_48px_-12px_rgba(0,0,0,0.55)]"
    >
      <div className="shrink-0 border-b border-border px-3 py-2">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          {loading ? "Searching…" : trigger === "@" ? "Mention someone" : "Link a record"}
        </p>
        {!loading && filtered.length === 0 && (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {query ? `No match for “${query}”` : "Type to search"}
          </p>
        )}
      </div>

      {showTabs && allItems.length > 0 && (
        <div className="flex shrink-0 gap-0.5 overflow-x-auto border-b border-border px-2 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {SLASH_TABS.map(t => {
            const count = tabCounts[t.id] ?? 0;
            if (t.id !== "all" && count === 0) return null;
            return (
              <button
                key={t.id}
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={() => { onTabChange(t.id); onHover(0); }}
                className={cn(
                  "shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors",
                  tab === t.id
                    ? "bg-[hsl(var(--amber)/0.14)] text-[hsl(var(--amber))] ring-1 ring-[hsl(var(--amber)/0.25)]"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {t.label}
                {count > 0 && (
                  <span className={cn("ml-1 tabular-nums", tab === t.id ? "opacity-80" : "opacity-50")}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto py-1">
        {filtered.map((m, i) => {
          const meta = KIND_META[m.kind];
          const Icon = meta.icon;
          return (
            <button
              key={`${m.kind}:${m.id}`}
              data-index={i}
              onMouseEnter={() => onHover(i)}
              onMouseDown={e => { e.preventDefault(); onPick(m); }}
              className={cn(
                "flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors",
                i === activeIndex
                  ? "bg-[hsl(var(--amber)/0.1)] text-foreground"
                  : "hover:bg-muted/60",
              )}
            >
              <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-md bg-muted/80", meta.tint)}>
                <Icon size={14} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-foreground">{m.label}</span>
                {m.hint && (
                  <span className="block truncate text-[11px] text-muted-foreground">{m.hint}</span>
                )}
              </span>
              <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
                {meta.noun}
              </span>
            </button>
          );
        })}
      </div>

      <div className="shrink-0 border-t border-border px-3 py-1.5 text-[10px] text-muted-foreground">
        <kbd className="rounded bg-muted px-1">↑</kbd> <kbd className="rounded bg-muted px-1">↓</kbd> navigate ·{" "}
        <kbd className="rounded bg-muted px-1">↵</kbd> insert · <kbd className="rounded bg-muted px-1">esc</kbd> dismiss
      </div>
    </div>,
    document.body,
  );
}
