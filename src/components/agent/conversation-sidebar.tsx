"use client";

import { useMemo, useState } from "react";
import { Check, MessageSquarePlus, MoreHorizontal, Pencil, Search, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ConversationSummary {
  id: string;
  title: string;
  model: string | null;
  totalTokens: number;
  createdAt: string;
  updatedAt: string;
}

/** Buckets threads the way a person thinks about them, newest group first. */
function groupByAge(conversations: ConversationSummary[]) {
  const now = Date.now();
  const day = 86_400_000;
  const groups: { label: string; items: ConversationSummary[] }[] = [
    { label: "Today", items: [] },
    { label: "Yesterday", items: [] },
    { label: "Previous 7 days", items: [] },
    { label: "Previous 30 days", items: [] },
    { label: "Older", items: [] },
  ];
  for (const c of conversations) {
    const age = now - new Date(c.updatedAt).getTime();
    const bucket = age < day ? 0 : age < 2 * day ? 1 : age < 7 * day ? 2 : age < 30 * day ? 3 : 4;
    groups[bucket].items.push(c);
  }
  return groups.filter(g => g.items.length > 0);
}

/**
 * Chat history rail. Threads are per-user, so this is a personal list — no
 * sharing affordances, deliberately.
 */
export function ConversationSidebar({
  conversations, activeId, onSelect, onNew, onRename, onDelete, loading,
}: {
  conversations: ConversationSummary[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  loading: boolean;
}) {
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [menuId, setMenuId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? conversations.filter(c => c.title.toLowerCase().includes(q)) : conversations;
  }, [conversations, query]);

  const groups = useMemo(() => groupByAge(filtered), [filtered]);

  function commitRename(id: string) {
    const title = draft.trim();
    if (title) onRename(id, title);
    setEditingId(null);
  }

  return (
    <aside className="flex h-full w-[280px] shrink-0 flex-col border-r border-border bg-[hsl(var(--card-solid))]">
      <div className="shrink-0 space-y-2 p-3">
        <button
          onClick={onNew}
          className="flex w-full items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
        >
          <MessageSquarePlus size={15} className="text-[hsl(var(--amber))]" />
          New chat
        </button>
        <div className="relative">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search chats"
            className="w-full rounded-lg border border-border bg-background py-1.5 pl-8 pr-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {loading ? (
          <div className="space-y-1.5 px-1 py-2">
            {[0, 1, 2, 3].map(i => <div key={i} className="h-7 animate-pulse rounded-lg bg-muted" />)}
          </div>
        ) : filtered.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            {query ? "No chats match." : "No chats yet. Ask the agent something."}
          </p>
        ) : (
          groups.map(group => (
            <div key={group.label} className="mb-2">
              <div className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                {group.label}
              </div>
              {group.items.map(c => (
                <div
                  key={c.id}
                  className={cn(
                    "group relative flex items-center rounded-lg text-sm transition-colors",
                    c.id === activeId ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/50",
                  )}
                >
                  {editingId === c.id ? (
                    <div className="flex w-full items-center gap-1 px-2 py-1">
                      <input
                        value={draft}
                        autoFocus
                        onChange={e => setDraft(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === "Enter") commitRename(c.id);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        className="min-w-0 flex-1 rounded border border-border bg-background px-1.5 py-1 text-xs text-foreground focus:outline-none"
                      />
                      <button onClick={() => commitRename(c.id)} className="rounded p-1 hover:bg-background" aria-label="Save name">
                        <Check size={12} />
                      </button>
                      <button onClick={() => setEditingId(null)} className="rounded p-1 hover:bg-background" aria-label="Cancel rename">
                        <X size={12} />
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        onClick={() => onSelect(c.id)}
                        className="min-w-0 flex-1 truncate px-2.5 py-2 text-left"
                        title={c.title}
                      >
                        {c.title}
                      </button>
                      <button
                        onClick={() => setMenuId(menuId === c.id ? null : c.id)}
                        className={cn(
                          "mr-1 rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground",
                          menuId === c.id ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                        )}
                        aria-label="Chat options"
                      >
                        <MoreHorizontal size={14} />
                      </button>
                    </>
                  )}

                  {menuId === c.id && (
                    <>
                      <div className="fixed inset-0 z-10" onClick={() => setMenuId(null)} />
                      <div className="absolute right-1 top-8 z-20 w-36 overflow-hidden rounded-lg border border-border bg-[hsl(var(--card-solid))] py-1 shadow-xl">
                        <button
                          onClick={() => { setEditingId(c.id); setDraft(c.title); setMenuId(null); }}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-foreground hover:bg-muted"
                        >
                          <Pencil size={12} /> Rename
                        </button>
                        <button
                          onClick={() => { onDelete(c.id); setMenuId(null); }}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-red-600 hover:bg-muted dark:text-red-400"
                        >
                          <Trash2 size={12} /> Delete
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
