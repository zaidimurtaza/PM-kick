"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Search, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useUser } from "@/components/user-context";
import { canSeeNav, type Role } from "@/lib/permissions";

interface SearchHit {
  type: string;
  id: string;
  key?: string;
  title: string;
  href: string;
}

// Kept in step with the lean sidebar: Files/Issues/Resourcing are intentionally
// not surfaced here either. They remain reachable by direct URL.
const QUICK_NAV = [
  { label: "Agent", href: "/home", keys: ["agent"] },
  { label: "Portfolio", href: "/portfolio", keys: ["portfolio"] },
  { label: "Dashboard", href: "/dashboard", keys: ["dashboard"] },
  { label: "Sprint board", href: "/sprints", keys: ["sprints"] },
  { label: "Reports", href: "/reports", keys: ["reports"] },
  { label: "Settings", href: "/settings", keys: ["settings"] },
];

const EMPTY_HITS: { query: string; results: SearchHit[] } = { query: "", results: [] };

/**
 * Linear-style command palette — Cmd/Ctrl+K to jump anywhere.
 */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // Results are tagged with the query they answered, so hits from a previous
  // query are simply not shown while a newer one is still being debounced —
  // no need to clear them from inside the effect.
  const [hits, setHits] = useState(EMPTY_HITS);
  const [active, setActive] = useState(0);
  const router = useRouter();
  const { user } = useUser();

  const navItems = user
    ? QUICK_NAV.filter(item => item.keys.every(k => canSeeNav(user.role as Role, k)))
    : QUICK_NAV;

  const trimmed = query.trim();

  // Closing always resets the palette, so every close path funnels through here.
  const reset = useCallback(() => {
    setQuery("");
    setHits(EMPTY_HITS);
    setActive(0);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    reset();
  }, [reset]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        // Toggling either opens a palette that reset() already emptied on its
        // last close, or closes it — both end up cleared, as before.
        setOpen(v => !v);
        reset();
      }
      if (e.key === "Escape") close();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, reset]);

  useEffect(() => {
    if (!open || trimmed.length < 2) return;
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(query)}`)
        .then(r => r.json())
        .then(d => setHits({ query: trimmed, results: d.results || [] }));
    }, 150);
    return () => clearTimeout(t);
  }, [query, trimmed, open]);

  const visibleHits = hits.query === trimmed ? hits.results : [];

  const filteredNav = trimmed
    ? navItems.filter(n => n.label.toLowerCase().includes(query.toLowerCase()))
    : navItems;

  const allItems = [
    ...filteredNav.map(n => ({ kind: "nav" as const, ...n })),
    ...visibleHits.map(h => ({ kind: "hit" as const, label: h.title, href: h.href, key: h.key, type: h.type })),
  ];

  const go = useCallback((href: string) => {
    close();
    router.push(href);
  }, [close, router]);

  function onSubmit() {
    const item = allItems[active];
    if (item?.href) go(item.href);
  }

  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm" onClick={close} />
      <div className="fixed left-1/2 top-[18%] z-[101] w-full max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-[hsl(var(--card-solid))] shadow-xl">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <Search size={18} className="text-[hsl(var(--amber))]" />
          <input
            autoFocus
            value={query}
            onChange={e => { setQuery(e.target.value); setActive(0); }}
            onKeyDown={e => {
              if (e.key === "ArrowDown") { e.preventDefault(); setActive(a => Math.min(a + 1, allItems.length - 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
              if (e.key === "Enter") onSubmit();
            }}
            placeholder="Jump to page or search PMT-142, BUG-12..."
            className="flex-1 bg-transparent text-sm outline-none"
          />
          <kbd className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">esc</kbd>
        </div>
        <ul className="max-h-80 overflow-y-auto py-2">
          {allItems.length === 0 && query.length >= 2 && (
            <li className="px-4 py-6 text-center text-sm text-muted-foreground">No results for “{query}”</li>
          )}
          {allItems.map((item, i) => (
            <li key={`${item.kind}-${item.href}-${i}`}>
              <button
                type="button"
                onClick={() => go(item.href)}
                className={cn(
                  "flex w-full items-center gap-3 px-4 py-2.5 text-sm",
                  i === active ? "bg-[hsl(var(--amber)/0.1)] text-[hsl(var(--amber))]" : "hover:bg-muted/50"
                )}
              >
                {"type" in item && item.type ? (
                  <span className="w-16 shrink-0 font-mono text-[11px] text-muted-foreground">{item.key || item.type}</span>
                ) : (
                  <span className="w-16 shrink-0 text-[11px] font-medium uppercase text-muted-foreground">Go</span>
                )}
                <span className="flex-1 text-left font-medium">{item.label}</span>
                <ArrowRight size={14} />
              </button>
            </li>
          ))}
        </ul>
        <div className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          ↑↓ navigate · Enter open · Try “assign PMT-1 to Kaushik” in Agent
        </div>
      </div>
    </>
  );
}
