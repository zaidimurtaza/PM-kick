"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

interface SearchResult {
  type: "project" | "story" | "issue";
  id: string;
  key?: string;
  title: string;
  href: string;
}

const typeColors: Record<string, string> = {
  project: "bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300",
  story: "bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300",
  issue: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
};

const EMPTY_HITS: { query: string; results: SearchResult[] } = { query: "", results: [] };

export function SearchBox() {
  const [query, setQuery] = useState("");
  // Results carry the query they answered. Anything typed since then makes them
  // stale, which derives both `results` and `searched` during render instead of
  // clearing them from inside the debounce effect.
  const [hits, setHits] = useState(EMPTY_HITS);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  const trimmed = query.trim();
  const searched = trimmed.length >= 2 && hits.query === trimmed;
  const results = searched ? hits.results : [];

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  useEffect(() => {
    if (trimmed.length < 2) return;
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(query)}`)
        .then(r => r.json())
        .then(data => {
          setHits({ query: trimmed, results: data.results || [] });
          setOpen(true);
        });
    }, 200);
    return () => clearTimeout(timer);
  }, [query, trimmed]);

  function go(r: SearchResult) {
    setOpen(false);
    setQuery("");
    router.push(r.href);
  }

  return (
    <div ref={ref} className="relative mx-auto flex-1 max-w-lg">
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onFocus={() => (results.length > 0 || searched) && setOpen(true)}
          placeholder="Search PMT-142, BUG-12, titles...  ⌘K"
          className="input-glow w-full rounded-xl border border-border bg-card/50 py-2 pl-9 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:bg-card/80 focus:outline-none backdrop-blur-sm"
        />
      </div>
      {open && (
        <div className="absolute top-full z-50 mt-2 w-full overflow-hidden rounded-xl glass-panel py-1 shadow-[var(--glow-accent)]">
          {results.length === 0 && searched ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">No results for “{query}”</p>
          ) : (
            results.map(r => (
              <button
                key={`${r.type}-${r.id}`}
                onClick={() => go(r)}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-muted"
              >
                {r.key && <span className="w-16 shrink-0 font-mono text-[11px] text-muted-foreground">{r.key}</span>}
                <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium capitalize", typeColors[r.type])}>{r.type}</span>
                <span className="truncate text-foreground">{r.title}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
