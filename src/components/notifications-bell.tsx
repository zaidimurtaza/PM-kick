"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, AtSign, MessageSquare, RefreshCw, Link2, UserPlus, CheckCheck, CalendarDays, Mail } from "lucide-react";
import { cn } from "@/lib/utils";
import { useUser } from "./user-context";
import { FloatingPortal, useFloatingDismiss } from "./floating-panel";
import { UserAvatar } from "./pm-badges";
import type { AppNotification, NotificationType } from "@/lib/types";

const JSON_HEADERS = { "Content-Type": "application/json" };

/** Small type-coded glyph so a row's kind reads at a glance. */
const TYPE_ICON: Record<NotificationType, { icon: typeof Bell; className: string }> = {
  assigned: { icon: UserPlus, className: "text-violet-600 dark:text-violet-400" },
  mentioned: { icon: AtSign, className: "text-[hsl(var(--amber))]" },
  commented: { icon: MessageSquare, className: "text-blue-600 dark:text-blue-400" },
  status_changed: { icon: RefreshCw, className: "text-emerald-600 dark:text-emerald-400" },
  linked: { icon: Link2, className: "text-cyan-600 dark:text-cyan-400" },
  calendar_invite: { icon: CalendarDays, className: "text-[hsl(var(--amber))]" },
  calendar_updated: { icon: CalendarDays, className: "text-blue-600 dark:text-blue-400" },
  calendar_reminder: { icon: CalendarDays, className: "text-emerald-600 dark:text-emerald-400" },
};

/** Compact "2m", "3h", "5d" style relative time. */
function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const secs = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (secs < 45) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.round(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Fetches the caller's recent notifications + unread count, or null on failure. */
async function fetchNotifications(): Promise<{ notifications: AppNotification[]; unreadCount: number } | null> {
  try {
    const res = await fetch("/api/notifications?limit=30");
    if (!res.ok) return null;
    const data = await res.json();
    return {
      notifications: Array.isArray(data.notifications) ? data.notifications : [],
      unreadCount: typeof data.unreadCount === "number" ? data.unreadCount : 0,
    };
  } catch {
    return null;
  }
}

/**
 * Notifications bell for the top bar. Polls the unread count on an interval,
 * refetches the list when opened, and lets the user jump to (and mark read) any
 * notification. Hidden until there is a signed-in user.
 */
export function NotificationsBell() {
  const { user } = useUser();
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loaded, setLoaded] = useState(false);

  // Poll the count (and freshen the list) roughly every minute while signed in.
  // setState lives only inside the `.then` callback, so nothing fires
  // synchronously in the effect body (react-hooks/set-state-in-effect).
  useEffect(() => {
    if (!user) return;
    let active = true;
    const run = () =>
      fetchNotifications().then(data => {
        if (!active || !data) return;
        setNotifications(data.notifications);
        setUnreadCount(data.unreadCount);
        setLoaded(true);
      });
    run();
    const id = setInterval(run, 60000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [user]);

  // Refetch whenever the panel is opened so the list is current.
  useEffect(() => {
    if (!open) return;
    let active = true;
    fetchNotifications().then(data => {
      if (!active || !data) return;
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
    });
    return () => {
      active = false;
    };
  }, [open]);

  useFloatingDismiss(open, () => setOpen(false), ref, panelRef);

  // Close on Escape.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!user) return null;

  function markRead(ids: string[]) {
    fetch("/api/notifications/read", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ ids }),
    }).catch(() => {});
  }

  function openNotification(n: AppNotification) {
    setOpen(false);
    if (!n.readAt) {
      const now = new Date().toISOString();
      setNotifications(prev => prev.map(x => (x.id === n.id ? { ...x, readAt: now } : x)));
      setUnreadCount(c => Math.max(0, c - 1));
      markRead([n.id]);
    }
    if (n.taskId && n.teamSlug) {
      router.push(`/teams/${n.teamSlug}/tasks/${n.taskId}`);
    } else if (n.calendarEventId) {
      router.push(n.teamSlug ? `/teams/${n.teamSlug}/calendar` : "/calendar");
    }
  }

  function markAllRead() {
    const now = new Date().toISOString();
    setNotifications(prev => prev.map(x => (x.readAt ? x : { ...x, readAt: now })));
    setUnreadCount(0);
    fetch("/api/notifications/read", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ all: true }),
    }).catch(() => {});
  }

  const badge = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
        aria-haspopup="true"
        aria-expanded={open}
        className={cn(
          "relative flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
          open && "bg-muted text-foreground",
        )}
      >
        <Bell size={17} />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[hsl(var(--amber))] px-1 text-[10px] font-bold leading-none text-[hsl(var(--amber-foreground))] shadow-sm">
            {badge}
          </span>
        )}
      </button>

      {open && (
        <FloatingPortal open={open} anchorRef={ref} panelRef={panelRef} width={360} align="right" zIndex={280}>
          <div className="flex max-h-full flex-col overflow-hidden rounded-xl border border-border bg-[hsl(var(--card-solid))] shadow-lg">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              Notifications
              {unreadCount > 0 && (
                <span className="rounded-md bg-[hsl(var(--amber)/0.15)] px-1.5 py-0.5 text-[11px] font-semibold text-[hsl(var(--amber))]">
                  {unreadCount} new
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <CheckCheck size={13} /> Mark all read
              </button>
            )}
          </div>

          <div className="max-h-[min(28rem,70vh)] overflow-y-auto">
            {!loaded ? (
              <div className="flex items-center justify-center gap-2 px-4 py-10 text-sm text-muted-foreground">
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-muted border-t-[hsl(var(--amber))]" />
                Loading…
              </div>
            ) : notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
                  <Bell size={18} className="text-muted-foreground" />
                </div>
                <p className="text-sm font-medium text-foreground">You&apos;re all caught up</p>
                <p className="text-xs text-muted-foreground">New activity on your work will show up here.</p>
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {notifications.map(n => {
                  const unread = !n.readAt;
                  const meta = TYPE_ICON[n.type] ?? TYPE_ICON.commented;
                  const Icon = meta.icon;
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => openNotification(n)}
                        className={cn(
                          "flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50",
                          unread && "bg-[hsl(var(--amber)/0.06)]",
                        )}
                      >
                        <div className="relative shrink-0">
                          <UserAvatar name={n.actorName} size="sm" />
                          <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-[hsl(var(--card-solid))] bg-[hsl(var(--card-solid))]">
                            <Icon size={11} className={meta.className} />
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] leading-snug text-foreground">
                            <span className="font-semibold">{n.actorName}</span>{" "}
                            <span className="text-muted-foreground">{n.body}</span>
                          </p>
                          {(n.taskKey || n.taskTitle) && (
                            <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                              {n.taskKey && <span className="font-mono-ui text-[11px] font-medium">{n.taskKey}</span>}
                              {n.taskTitle && <span className="truncate">{n.taskTitle}</span>}
                            </p>
                          )}
                          <p className="mt-0.5 text-[11px] text-muted-foreground/80">{relativeTime(n.createdAt)}</p>
                        </div>
                        {unread && (
                          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[hsl(var(--amber))]" aria-label="Unread" />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* The only route to personal email settings for members who cannot
              open the admin Settings page. */}
          <div className="border-t border-border px-2 py-1.5">
            <button
              type="button"
              onClick={() => { setOpen(false); router.push("/settings/notifications"); }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Mail size={13} /> Email preferences
            </button>
          </div>
          </div>
        </FloatingPortal>
      )}
    </div>
  );
}
