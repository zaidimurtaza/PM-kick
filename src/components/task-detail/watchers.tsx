"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { UserAvatar } from "@/components/pm-badges";
import { useUser } from "@/components/user-context";
import type { Watcher } from "@/lib/types";
import { cn } from "@/lib/utils";

const MAX_SHOWN = 7;

/**
 * Watchers panel (sidebar): a stacked row of watcher avatars plus a
 * Watch/Watching toggle for the current user. Available to every role — even
 * viewers may subscribe. The toggle is optimistic and rolls back on failure.
 */
export function Watchers({ slug, taskId, watchers: initial, watching: initialWatching }: {
  slug: string; taskId: string; watchers: Watcher[]; watching: boolean;
}) {
  const { user } = useUser();
  const [watchers, setWatchers] = useState<Watcher[]>(initial);
  const [watching, setWatching] = useState(initialWatching);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function toggle() {
    if (busy) return;
    const next = !watching;
    const prevWatchers = watchers;
    setBusy(true);
    setError("");

    // Optimistically reflect the new state — add/remove the current user.
    setWatching(next);
    if (user?.id) {
      setWatchers(w => (next
        ? (w.some(x => x.userId === user.id) ? w : [...w, { userId: user.id, name: user.name }])
        : w.filter(x => x.userId !== user.id)));
    }

    const res = await fetch(`/api/teams/${slug}/tasks/${taskId}/watch`, { method: next ? "POST" : "DELETE" });
    setBusy(false);
    if (!res.ok) {
      setWatching(!next); // rollback
      setWatchers(prevWatchers);
      setError("Could not update watch status.");
    }
  }

  const shown = watchers.slice(0, MAX_SHOWN);
  const extra = watchers.length - shown.length;

  return (
    <aside className="card-surface p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Watchers{watchers.length > 0 ? ` · ${watchers.length}` : ""}
        </h2>
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors disabled:opacity-50",
            watching
              ? "border-[hsl(var(--amber))]/40 bg-[hsl(var(--amber)/0.12)] text-[hsl(var(--amber))]"
              : "border-border text-muted-foreground hover:bg-muted/60 hover:text-foreground",
          )}
        >
          {watching ? <><Eye size={13} /> Watching</> : <><EyeOff size={13} /> Watch</>}
        </button>
      </div>

      {watchers.length === 0 ? (
        <p className="text-sm text-muted-foreground">No one is watching this task yet.</p>
      ) : (
        <div className="flex items-center gap-2">
          <div className="flex -space-x-1.5">
            {shown.map(w => (
              <UserAvatar
                key={w.userId}
                name={w.name}
                userId={w.userId}
                size="sm"
                className="ring-2 ring-[hsl(var(--card-solid))]"
              />
            ))}
          </div>
          {extra > 0 && <span className="text-xs text-muted-foreground">+{extra}</span>}
        </div>
      )}

      {error && <p className="mt-2 text-xs text-rose-500">{error}</p>}
    </aside>
  );
}
