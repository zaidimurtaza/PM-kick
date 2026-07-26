"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft, ChevronRight, Plus, Video, MapPin, Users,
  Check, X, HelpCircle, CalendarDays, Link2, Unlink, Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, Modal, Input, Label, Select } from "@/components/ui";
import { UserAvatar } from "@/components/pm-badges";
import { useUser } from "@/components/user-context";
import type { CalendarEventView, CalendarFilter, RsvpStatus } from "@/lib/calendar/constants";
import { CALENDAR_HOUR_END, CALENDAR_HOUR_START, CALENDAR_SCROLL_ANCHOR_HOUR } from "@/lib/calendar/constants";
import {
  eventOverlapsLocalDay, getUserTimeZone, localDateKey, localMidnight,
  parseDateTimeLocal, toDateTimeLocalValue,
} from "@/lib/calendar/date-utils";
import { layoutOverlappingDayEvents } from "@/lib/calendar/event-layout";

interface TeamOption { id: string; name: string; slug: string }
interface MemberOption { userId: string; name: string; email: string }

interface CalendarAppProps {
  teamSlug?: string;
  teamId?: string;
  teamName?: string;
}

const HOUR_HEIGHT = 52;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function startOfWeek(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - x.getDay());
  return x;
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function fmtDateKey(d: Date): string {
  return localDateKey(d);
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function fmtRange(start: string, end: string): string {
  return `${fmtTime(start)} – ${fmtTime(end)}`;
}

/** Hour label for the time gutter (0 → 12 AM, 12 → 12 PM). */
function formatHourLabel(hour: number): string {
  const h = hour % 12 || 12;
  const ampm = hour >= 12 ? "PM" : "AM";
  return `${h} ${ampm}`;
}

/** Google Calendar–style week view with filters, scheduling, and RSVP. */
export function CalendarApp({ teamSlug, teamId, teamName }: CalendarAppProps) {
  const { user } = useUser();
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [filter, setFilter] = useState<CalendarFilter>(teamSlug ? "team" : "my");
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [events, setEvents] = useState<CalendarEventView[]>([]);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [teams, setTeams] = useState<TeamOption[]>([]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<CalendarEventView | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createSlot, setCreateSlot] = useState<{ day: Date; hour: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );

  const rangeStart = localMidnight(weekDays[0]!).toISOString();
  const rangeEnd = localMidnight(addDays(weekDays[6]!, 1)).toISOString();

  const loadStatus = useCallback(() => {
    fetch("/api/calendar/status")
      .then(r => r.ok ? r.json() : { connected: false })
      .then(d => { setConnected(d.connected); setGoogleEmail(d.googleEmail ?? null); })
      .catch(() => setConnected(false));
  }, []);

  const loadEvents = useCallback(() => {
    const params = new URLSearchParams({
      start: rangeStart,
      end: rangeEnd,
      filter,
    });
    // Scope to team only when viewing team/all — "My events" ignores team boundary
    if (teamSlug && filter !== "my") params.set("team", teamSlug);
    if (selectedMembers.length) params.set("members", selectedMembers.join(","));
    fetch(`/api/calendar/events?${params}`)
      .then(r => r.ok ? r.json() : { events: [] })
      .then(d => setEvents(d.events ?? []))
      .catch(() => setEvents([]))
      .finally(() => setLoading(false));
  }, [rangeStart, rangeEnd, filter, teamSlug, selectedMembers]);

  function onFilterChange(next: CalendarFilter) {
    setFilter(next);
    if (next === "my") setSelectedMembers([]);
  }

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) setLoading(true); });
    loadEvents();
    return () => { active = false; };
  }, [loadEvents]);

  useEffect(() => {
    fetch("/api/teams").then(r => r.ok ? r.json() : { teams: [] }).then(d => setTeams(d.teams ?? []));
    if (teamSlug) {
      fetch(`/api/teams/${teamSlug}/members`)
        .then(r => r.ok ? r.json() : { members: [] })
        .then(d => setMembers(d.members ?? []));
    } else {
      fetch("/api/users")
        .then(r => r.ok ? r.json() : { users: [] })
        .then(d => setMembers((d.users ?? []).map((u: { id: string; name: string; email: string }) => ({
          userId: u.id, name: u.name, email: u.email,
        }))));
    }
  }, [teamSlug]);

  const now = new Date();
  const todayKey = fmtDateKey(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const hourCount = CALENDAR_HOUR_END - CALENDAR_HOUR_START;

  const scrollToTimeAnchor = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const today = new Date();
    const todayKeyNow = fmtDateKey(today);
    const isCurrentWeek = weekDays.some(d => fmtDateKey(d) === todayKeyNow);
    const anchorHour = isCurrentWeek
      ? Math.max(CALENDAR_HOUR_START, today.getHours() - 1)
      : CALENDAR_SCROLL_ANCHOR_HOUR;
    el.scrollTop = anchorHour * HOUR_HEIGHT;
  }, [weekDays]);

  useEffect(() => {
    scrollToTimeAnchor();
  }, [weekStart, scrollToTimeAnchor]);

  function goToday() {
    setWeekStart(startOfWeek(new Date()));
    requestAnimationFrame(scrollToTimeAnchor);
  }
  function goPrev() { setWeekStart(d => addDays(d, -7)); }
  function goNext() { setWeekStart(d => addDays(d, 7)); }

  function eventsForDay(day: Date) {
    return events.filter(e => eventOverlapsLocalDay(e.startsAt, e.endsAt, day));
  }

  function layoutDayEvents(dayEvents: CalendarEventView[]) {
    return layoutOverlappingDayEvents(dayEvents, CALENDAR_HOUR_START, CALENDAR_HOUR_END, HOUR_HEIGHT);
  }

  const weekLabel = `${weekDays[0]!.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${weekDays[6]!.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;

  const filterLabel = filter === "my" ? "My events" : filter === "team" ? "Team events" : "All events";

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="relative z-30 flex shrink-0 flex-wrap items-center gap-2 border-b border-border/70 bg-[hsl(var(--card-solid))]/95 px-4 py-2 backdrop-blur sm:px-5">
        <div className="flex items-center gap-1">
          <Button variant="secondary" size="sm" onClick={goToday}>Today</Button>
          <button onClick={goPrev} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Previous week">
            <ChevronLeft size={18} />
          </button>
          <button onClick={goNext} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Next week">
            <ChevronRight size={18} />
          </button>
          <span className="ml-1 text-sm font-semibold text-foreground">{weekLabel}</span>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select
            value={filter}
            onChange={v => onFilterChange(v as CalendarFilter)}
            className="h-8 min-w-[128px] text-xs"
            aria-label="Event filter"
          >
            <option value="my">My events</option>
            <option value="all">All events</option>
            <option value="team">Team events</option>
          </Select>

          {filter !== "my" && members.length > 0 && (
            <MemberFilter members={members} selected={selectedMembers} onChange={setSelectedMembers} />
          )}

          {connected === false && (
            <a
              href="/api/calendar/connect"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[hsl(var(--amber)/0.4)] bg-[hsl(var(--amber)/0.08)] px-2.5 py-1.5 text-xs font-medium text-[hsl(var(--amber))] hover:bg-[hsl(var(--amber)/0.14)]"
            >
              <Link2 size={13} /> Connect Google
            </a>
          )}
          {connected && googleEmail && (
            <span className="hidden items-center gap-1 text-[11px] text-muted-foreground sm:inline-flex" title={googleEmail}>
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {googleEmail}
            </span>
          )}

          <Button size="sm" onClick={() => { setCreateSlot(null); setCreateOpen(true); }} disabled={!connected}>
            <Plus size={14} /> Create
          </Button>
        </div>
      </div>

      {teamName && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/50 bg-muted/20 px-4 py-1.5 text-xs text-muted-foreground sm:px-5">
          <span>
            <Users size={12} className="mr-1 inline" />
            {teamName} · {filterLabel}
            {selectedMembers.length > 0 && ` · ${selectedMembers.length} selected`}
          </span>
          <span className="hidden sm:inline">Colored blocks = who is busy</span>
        </div>
      )}

      {/* Week grid — sole scroll region */}
      <div
        ref={scrollRef}
        className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain pb-4"
      >
        <div className="sticky top-0 z-20 grid border-b border-border bg-[hsl(var(--card-solid))]" style={{ gridTemplateColumns: "56px repeat(7, 1fr)" }}>
          <div className="border-r border-border/60" />
          {weekDays.map(day => {
            const key = fmtDateKey(day);
            const isToday = key === todayKey;
            return (
              <div key={key} className="border-r border-border/60 px-1 py-2 text-center last:border-r-0">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{DAYS[day.getDay()]}</p>
                <p className={cn(
                  "mx-auto mt-0.5 flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold",
                  isToday ? "bg-[hsl(var(--amber))] text-[hsl(var(--amber-foreground))]" : "text-foreground",
                )}>
                  {day.getDate()}
                </p>
              </div>
            );
          })}
        </div>

        <div className="grid" style={{ gridTemplateColumns: "56px repeat(7, 1fr)" }}>
          {/* Time gutter */}
          <div className="border-r border-border/60">
            {Array.from({ length: hourCount }, (_, i) => (
              <div key={i} className="relative border-b border-border/30 pr-1 text-right" style={{ height: HOUR_HEIGHT }}>
                <span className="absolute -top-2 right-1 text-[10px] text-muted-foreground">
                  {formatHourLabel(CALENDAR_HOUR_START + i)}
                </span>
              </div>
            ))}
          </div>

          {/* Day columns */}
          {weekDays.map(day => {
            const key = fmtDateKey(day);
            const isToday = key === todayKey;
            const dayEvents = layoutDayEvents(eventsForDay(day));

            return (
              <div key={key} className="relative border-r border-border/60 last:border-r-0">
                {Array.from({ length: hourCount }, (_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      if (!connected) return;
                      setCreateSlot({ day, hour: CALENDAR_HOUR_START + i });
                      setCreateOpen(true);
                    }}
                    className="block w-full border-b border-border/30 transition-colors hover:bg-[hsl(var(--amber)/0.04)]"
                    style={{ height: HOUR_HEIGHT }}
                    aria-label={`Create event on ${key} at ${CALENDAR_HOUR_START + i}:00`}
                  />
                ))}

                {isToday && nowMinutes >= CALENDAR_HOUR_START * 60 && nowMinutes < CALENDAR_HOUR_END * 60 && (
                  <div
                    className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-red-500"
                    style={{ top: ((nowMinutes - CALENDAR_HOUR_START * 60) / 60) * HOUR_HEIGHT }}
                  >
                    <span className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-red-500" />
                  </div>
                )}

                {dayEvents.map(({ ev, top, height, leftPct, widthPct, zIndex }) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setSelectedEvent(ev)}
                    className="absolute overflow-hidden rounded-[5px] border border-white/25 px-1 py-0.5 text-left shadow-sm transition-[opacity,box-shadow] hover:z-20 hover:opacity-100 hover:shadow-md"
                    style={{
                      top,
                      height: Math.max(height, 20),
                      left: `calc(${leftPct}% + 1px)`,
                      width: `calc(${widthPct}% - 2px)`,
                      zIndex,
                      backgroundColor: ev.color,
                      color: "#fff",
                    }}
                  >
                    <p className="truncate text-[10px] font-semibold leading-tight sm:text-[11px]">{ev.title}</p>
                    {height > 26 && (
                      <p className="truncate text-[9px] opacity-90 sm:text-[10px]">
                        {fmtTime(ev.startsAt)}
                        {widthPct >= 40 && ` · ${ev.organizerName.split(" ")[0]}`}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            );
          })}
        </div>

        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/40 backdrop-blur-[1px]">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-muted border-t-[hsl(var(--amber))]" />
          </div>
        )}
      </div>

      {selectedEvent && (
        <EventDetailModal
          event={selectedEvent}
          currentUserId={user?.id}
          onClose={() => setSelectedEvent(null)}
          onUpdated={updated => {
            setSelectedEvent(updated);
            loadEvents();
          }}
        />
      )}

      {createOpen && (
        <CreateEventModal
          teams={teams}
          members={members}
          defaultTeamId={teamId}
          slot={createSlot}
          onClose={() => { setCreateOpen(false); setCreateSlot(null); }}
          onCreated={() => { setCreateOpen(false); setCreateSlot(null); loadEvents(); }}
        />
      )}
    </div>
  );
}

function MemberFilter({ members, selected, onChange }: {
  members: MemberOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });

  useEffect(() => {
    if (!open || !btnRef.current) return;
    const update = () => {
      const rect = btnRef.current!.getBoundingClientRect();
      const width = 240;
      const left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8);
      setPos({ top: rect.bottom + 6, left });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      const t = e.target as Node;
      if (btnRef.current?.contains(t)) return;
      if ((t as Element).closest?.("[data-member-filter-menu]")) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const menu = open ? (
    <div
      data-member-filter-menu
      className="fixed z-[200] w-60 overflow-hidden rounded-xl border border-border bg-[hsl(var(--card-solid))] shadow-xl"
      style={{ top: pos.top, left: pos.left }}
    >
      <div className="border-b border-border px-3 py-2">
        <p className="text-xs font-semibold text-foreground">Filter by person</p>
        <p className="text-[10px] text-muted-foreground">Show events for selected members</p>
      </div>
      <div className="max-h-64 overflow-y-auto p-1">
        {members.map(m => {
          const on = selected.includes(m.userId);
          return (
            <button
              key={m.userId}
              type="button"
              onClick={() => onChange(on ? selected.filter(x => x !== m.userId) : [...selected, m.userId])}
              className={cn(
                "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs hover:bg-muted",
                on && "bg-[hsl(var(--amber)/0.1)]",
              )}
            >
              <UserAvatar name={m.name} size="xs" />
              <span className="min-w-0 flex-1 truncate">{m.name}</span>
              {on && <Check size={12} className="shrink-0 text-[hsl(var(--amber))]" />}
            </button>
          );
        })}
      </div>
      {selected.length > 0 && (
        <div className="border-t border-border p-1">
          <button
            type="button"
            onClick={() => onChange([])}
            className="w-full rounded-lg px-2 py-1.5 text-[11px] font-medium text-muted-foreground hover:bg-muted"
          >
            Clear selection
          </button>
        </div>
      )}
    </div>
  ) : null;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={cn(
          "inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs transition-colors hover:bg-muted",
          selected.length ? "border-[hsl(var(--amber)/0.4)] bg-[hsl(var(--amber)/0.08)] text-foreground" : "border-border bg-card text-foreground",
        )}
      >
        <Users size={13} />
        {selected.length ? `${selected.length} people` : "People"}
      </button>
      {typeof document !== "undefined" && menu ? createPortal(menu, document.body) : null}
    </>
  );
}

function EventDetailModal({ event, currentUserId, onClose, onUpdated }: {
  event: CalendarEventView;
  currentUserId?: string;
  onClose: () => void;
  onUpdated: (event: CalendarEventView) => void;
}) {
  const [local, setLocal] = useState(event);
  const [pending, setPending] = useState<RsvpStatus | null>(null);
  const [syncMsg, setSyncMsg] = useState<{ type: "ok" | "warn"; text: string } | null>(null);

  useEffect(() => { setLocal(event); }, [event]);

  const isInvitee = local.attendees.some(a => a.userId === currentUserId);
  const canRsvp = !!local.pulseEventId && (isInvitee || local.myRsvp === "needsAction");
  const busy = pending !== null;

  async function respond(status: RsvpStatus) {
    if (!local.pulseEventId || busy) return;
    setPending(status);
    setSyncMsg({ type: "ok", text: "Updating Google Calendar…" });

    try {
      const res = await fetch(`/api/calendar/events/${local.pulseEventId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Failed to update response");

      const updated: CalendarEventView = {
        ...local,
        myRsvp: status,
        attendees: local.attendees.map(a =>
          a.userId === currentUserId ? { ...a, responseStatus: status } : a,
        ),
      };
      setLocal(updated);
      onUpdated(updated);

      if (data.googleSynced) {
        setSyncMsg({ type: "ok", text: "Synced to Google Calendar" });
      } else {
        setSyncMsg({
          type: "warn",
          text: data.googleError ?? "Saved in Pulse — Google Calendar sync did not complete",
        });
      }
    } catch (e) {
      setSyncMsg({
        type: "warn",
        text: e instanceof Error ? e.message : "Failed to update response",
      });
    } finally {
      setPending(null);
    }
  }

  return (
    <Modal open title={local.title} onClose={busy ? () => {} : onClose} size="lg">
      <div className="grid gap-4 sm:grid-cols-[1fr_240px]">
        <div className="space-y-3">
          {syncMsg && (
            <div className={cn(
              "flex items-center gap-2 rounded-lg px-3 py-2 text-xs",
              syncMsg.type === "ok"
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                : "bg-amber-500/10 text-amber-800 dark:text-amber-300",
            )}>
              {busy && <Loader2 size={13} className="animate-spin shrink-0" />}
              {syncMsg.text}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays size={15} />
              {fmtRange(local.startsAt, local.endsAt)}
            </span>
            {local.location && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin size={14} />
                {local.location}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/20 px-3 py-2.5">
            <UserAvatar name={local.organizerName} size="sm" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{local.organizerName}</p>
              <p className="text-xs text-muted-foreground">
                Organizer · {local.source === "pulse" ? "Pulse meeting" : "Google Calendar"}
              </p>
            </div>
          </div>

          {local.meetLink && (
            <a
              href={local.meetLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[hsl(var(--amber)/0.12)] px-3 py-2.5 text-sm font-medium text-[hsl(var(--amber))] hover:bg-[hsl(var(--amber)/0.18)] sm:w-auto"
            >
              <Video size={15} /> Join Google Meet
            </a>
          )}

          {local.description && (
            <p className="max-h-24 overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted/20 px-3 py-2 text-sm text-muted-foreground">
              {local.description}
            </p>
          )}

          {canRsvp && (
            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              <RsvpButton
                label="Accept"
                icon={Check}
                active={local.myRsvp === "accepted"}
                loading={pending === "accepted"}
                disabled={busy}
                onClick={() => respond("accepted")}
              />
              <RsvpButton
                label="Maybe"
                icon={HelpCircle}
                variant="secondary"
                active={local.myRsvp === "tentative"}
                loading={pending === "tentative"}
                disabled={busy}
                onClick={() => respond("tentative")}
              />
              <RsvpButton
                label="Decline"
                icon={X}
                variant="secondary"
                active={local.myRsvp === "declined"}
                loading={pending === "declined"}
                disabled={busy}
                onClick={() => respond("declined")}
              />
            </div>
          )}

          {local.myRsvp && local.myRsvp !== "needsAction" && !busy && (
            <p className="text-xs text-muted-foreground">
              Your response: <RsvpBadge status={local.myRsvp} />
            </p>
          )}
        </div>

        <div className="rounded-xl border border-border bg-muted/15 p-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Guests {local.attendees.length ? `(${local.attendees.length})` : ""}
          </p>
          {local.attendees.length === 0 ? (
            <p className="text-xs text-muted-foreground">No guests listed</p>
          ) : (
            <ul className="max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
              {local.attendees.map(a => (
                <li key={a.email} className="flex items-center gap-2 rounded-md px-1 py-0.5 text-sm">
                  <UserAvatar name={a.name} size="xs" />
                  <span className="min-w-0 flex-1 truncate text-xs">{a.name}</span>
                  {a.userId === currentUserId && pending ? (
                    <Loader2 size={12} className="animate-spin text-muted-foreground" />
                  ) : (
                    <RsvpBadge status={a.responseStatus} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}

function RsvpButton({ label, icon: Icon, active, loading, disabled, onClick, variant = "primary" }: {
  label: string;
  icon: typeof Check;
  active?: boolean;
  loading?: boolean;
  disabled?: boolean;
  onClick: () => void;
  variant?: "primary" | "secondary";
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50",
        active
          ? "bg-emerald-600 text-white shadow-sm"
          : variant === "secondary"
            ? "border border-border bg-card text-foreground hover:bg-muted"
            : "bg-[hsl(var(--amber))] text-[hsl(var(--amber-foreground))] hover:opacity-90",
      )}
    >
      {loading ? <Loader2 size={14} className="animate-spin" /> : <Icon size={14} />}
      {label}
    </button>
  );
}

function RsvpBadge({ status }: { status: RsvpStatus }) {
  const map: Record<RsvpStatus, { label: string; cls: string }> = {
    accepted: { label: "Accepted", cls: "text-emerald-600" },
    declined: { label: "Declined", cls: "text-red-600" },
    tentative: { label: "Maybe", cls: "text-amber-600" },
    needsAction: { label: "Awaiting", cls: "text-muted-foreground" },
  };
  const m = map[status];
  return <span className={cn("text-[11px] font-medium", m.cls)}>{m.label}</span>;
}

function CreateEventModal({ teams, members, defaultTeamId, slot, onClose, onCreated }: {
  teams: TeamOption[];
  members: MemberOption[];
  defaultTeamId?: string;
  slot: { day: Date; hour: number } | null;
  onClose: () => void;
  onCreated: () => void;
}) {
  const base = slot ? new Date(slot.day) : new Date();
  if (slot) base.setHours(slot.hour, 0, 0, 0);
  else { base.setMinutes(0, 0, 0); base.setHours(base.getHours() + 1); }
  const endBase = new Date(base);
  endBase.setHours(endBase.getHours() + 1);

  const toLocalInput = (d: Date) => toDateTimeLocalValue(d);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [startsAt, setStartsAt] = useState(toLocalInput(base));
  const [endsAt, setEndsAt] = useState(toLocalInput(endBase));
  const [teamId, setTeamId] = useState(defaultTeamId ?? "");
  const [inviteAll, setInviteAll] = useState(!!defaultTeamId);
  const [addMeetLink, setAddMeetLink] = useState(true);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (!title.trim()) { setError("Title is required"); return; }
    setBusy(true);
    setError("");
    const attendeeUserIds = inviteAll ? members.map(m => m.userId) : selected;
    try {
      const res = await fetch("/api/calendar/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          location,
          startsAt: parseDateTimeLocal(startsAt).toISOString(),
          endsAt: parseDateTimeLocal(endsAt).toISOString(),
          timeZone: getUserTimeZone(),
          teamId: teamId || null,
          attendeeUserIds,
          addMeetLink,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ?? "Failed to create event");
      }
      onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create event");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open title="Schedule meeting" onClose={onClose} size="lg">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-3 sm:col-span-2">
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
          <div><Label>Title</Label><Input value={title} onChange={setTitle} placeholder="Team sync" autoFocus /></div>
        </div>
        <div>
          <Label>Starts</Label>
          <input type="datetime-local" value={startsAt} onChange={e => setStartsAt(e.target.value)} className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm" />
        </div>
        <div>
          <Label>Ends</Label>
          <input type="datetime-local" value={endsAt} onChange={e => setEndsAt(e.target.value)} className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm" />
        </div>
        <div>
          <Label>Location</Label>
          <Input value={location} onChange={setLocation} placeholder="Optional" />
        </div>
        {teams.length > 0 && (
          <div>
            <Label>Team</Label>
            <Select value={teamId} onChange={setTeamId}>
              <option value="">No team</option>
              {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </div>
        )}
        <div className="sm:col-span-2">
          <Label>Description</Label>
          <Input value={description} onChange={setDescription} placeholder="Agenda, notes…" />
        </div>
        <div className="sm:col-span-2">
          <Label>Video conferencing</Label>
          <label
            className={cn(
              "mt-1 flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-3 transition-colors",
              addMeetLink
                ? "border-[hsl(var(--amber)/0.35)] bg-[hsl(var(--amber)/0.08)]"
                : "border-border bg-muted/20 hover:bg-muted/30",
            )}
          >
            <input
              type="checkbox"
              className="mt-0.5"
              checked={addMeetLink}
              onChange={e => setAddMeetLink(e.target.checked)}
            />
            <div className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                <Video size={15} className="text-[hsl(var(--amber))]" />
                Add Google Meet
              </span>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Creates a Meet link on the calendar invite so guests can join with one click.
              </p>
            </div>
          </label>
        </div>
        <div className="sm:col-span-2">
          <Label>Invite</Label>
          <label className="mb-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={inviteAll} onChange={e => setInviteAll(e.target.checked)} />
            Invite all {members.length ? `(${members.length})` : ""} team members
          </label>
          {!inviteAll && (
            <div className="grid max-h-28 grid-cols-2 gap-1 overflow-y-auto rounded-lg border border-border p-2 sm:grid-cols-3">
              {members.map(m => (
                <label key={m.userId} className="flex items-center gap-2 truncate text-sm">
                  <input
                    type="checkbox"
                    checked={selected.includes(m.userId)}
                    onChange={e => setSelected(prev => e.target.checked ? [...prev, m.userId] : prev.filter(x => x !== m.userId))}
                  />
                  <span className="truncate">{m.name}</span>
                </label>
              ))}
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>{busy ? "Scheduling…" : "Schedule & send invites"}</Button>
        </div>
      </div>
    </Modal>
  );
}

/** Banner shown when Google Calendar is not connected. */
export function CalendarConnectBanner() {
  const [status, setStatus] = useState<{ connected: boolean; googleEmail: string | null } | null>(null);

  useEffect(() => {
    fetch("/api/calendar/status").then(r => r.ok ? r.json() : null).then(setStatus);
  }, []);

  if (!status || status.connected) return null;

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[hsl(var(--amber)/0.25)] bg-[hsl(var(--amber)/0.06)] px-4 py-2.5 sm:px-5">
      <div>
        <p className="text-sm font-medium text-foreground">Connect Google Calendar</p>
        <p className="text-xs text-muted-foreground">See your events, schedule meetings, and check team availability.</p>
      </div>
      <a href="/api/calendar/connect" className="inline-flex items-center gap-1.5 rounded-lg bg-[hsl(var(--amber))] px-3 py-1.5 text-xs font-semibold text-[hsl(var(--amber-foreground))] hover:opacity-90">
        <Link2 size={13} /> Connect
      </a>
    </div>
  );
}

/** Settings panel for calendar connection management. */
export function CalendarSettingsPanel() {
  const [status, setStatus] = useState<{ connected: boolean; googleEmail: string | null } | null>(null);

  useEffect(() => {
    fetch("/api/calendar/status").then(r => r.ok ? r.json() : null).then(setStatus);
  }, []);

  async function disconnect() {
    await fetch("/api/calendar/status", { method: "DELETE" });
    setStatus({ connected: false, googleEmail: null });
  }

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Google Calendar</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Sync your events, schedule meetings with Google Meet, and share availability with your team.
          </p>
          {status?.connected && status.googleEmail && (
            <p className="mt-2 text-xs text-emerald-600">Connected as {status.googleEmail}</p>
          )}
        </div>
        {status?.connected ? (
          <Button variant="secondary" size="sm" onClick={disconnect}>
            <Unlink size={13} /> Disconnect
          </Button>
        ) : (
          <a href="/api/calendar/connect">
            <Button size="sm"><Link2 size={13} /> Connect</Button>
          </a>
        )}
      </div>
    </div>
  );
}
