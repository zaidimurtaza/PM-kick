"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, Video, ChevronRight } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { LoadingState, AccessDenied } from "@/components/ui";
import { PAGE_META } from "@/lib/page-meta";
import { teamBasePath } from "@/lib/team-utils";

interface TeamSummary {
  id: string; name: string; slug: string;
  epicCount: number; taskCount: number; inProgress: number;
  budgetAllocated: number; budgetActual: number;
}

interface Health { onTrack: number; atRisk: number; blocked: number; total: number }

interface UpcomingEvent {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  meetLink: string | null;
  teamSlug: string | null;
  teamName: string | null;
  myRsvp: string | null;
  organizerName: string;
}

export default function DashboardPage() {
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [upcomingEvents, setUpcomingEvents] = useState<UpcomingEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  useEffect(() => {
    fetch("/api/dashboard")
      .then(r => { if (r.status === 403) { setForbidden(true); throw new Error(); } return r.json(); })
      .then(d => {
        setTeams(d.teams || []);
        setHealth(d.health);
        setUpcomingEvents(d.upcomingEvents || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState />;
  if (forbidden) return <AccessDenied />;

  function fmtWhen(iso: string) {
    const d = new Date(iso);
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    if (d.toDateString() === today.toDateString()) return `Today · ${time}`;
    if (d.toDateString() === tomorrow.toDateString()) return `Tomorrow · ${time}`;
    return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) + ` · ${time}`;
  }

  return (
    <PageShell meta={PAGE_META.dashboard}>
      <div className="space-y-6 py-4">
        {upcomingEvents.length > 0 && (
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-medium text-muted-foreground">Upcoming meetings</h2>
              <Link href="/calendar" className="text-xs font-medium text-[hsl(var(--amber))] hover:underline">Open calendar</Link>
            </div>
            <div className="divide-y divide-border rounded-lg border border-border">
              {upcomingEvents.map(ev => (
                <div key={ev.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[hsl(var(--amber)/0.12)] text-[hsl(var(--amber))]">
                    <CalendarDays size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{ev.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {fmtWhen(ev.startsAt)} · {ev.organizerName}
                      {ev.teamName ? ` · ${ev.teamName}` : ""}
                    </p>
                  </div>
                  {ev.meetLink && (
                    <a href={ev.meetLink} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-[hsl(var(--amber))]" title="Join Meet">
                      <Video size={15} />
                    </a>
                  )}
                  <Link
                    href={ev.teamSlug ? `${teamBasePath(ev.teamSlug)}/calendar` : "/calendar"}
                    className="shrink-0 text-muted-foreground hover:text-foreground"
                  >
                    <ChevronRight size={16} />
                  </Link>
                </div>
              ))}
            </div>
          </div>
        )}

        {health && (
          <div className="grid grid-cols-3 gap-3 text-sm">
            <div className="rounded-lg border border-border px-4 py-3">
              <p className="text-muted-foreground">On track</p>
              <p className="text-2xl font-semibold text-emerald-600">{health.onTrack}</p>
            </div>
            <div className="rounded-lg border border-border px-4 py-3">
              <p className="text-muted-foreground">At risk</p>
              <p className="text-2xl font-semibold text-amber-600">{health.atRisk}</p>
            </div>
            <div className="rounded-lg border border-border px-4 py-3">
              <p className="text-muted-foreground">Blocked</p>
              <p className="text-2xl font-semibold text-red-600">{health.blocked}</p>
            </div>
          </div>
        )}

        <div>
          <h2 className="mb-2 text-sm font-medium text-muted-foreground">Teams</h2>
          <div className="divide-y divide-border rounded-lg border border-border">
            {teams.map(t => (
              <Link
                key={t.id}
                href={`${teamBasePath(t.slug)}/tasks`}
                className="flex items-center justify-between px-4 py-3 transition-colors hover:bg-muted/40"
              >
                <div>
                  <p className="text-sm font-medium">{t.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {t.epicCount} epics · {t.taskCount} tasks · {t.inProgress} in progress
                  </p>
                </div>
                <div className="text-right text-xs text-muted-foreground">
                  ${(t.budgetActual / 1000).toFixed(0)}k / ${(t.budgetAllocated / 1000).toFixed(0)}k
                </div>
              </Link>
            ))}
          </div>
        </div>

        <p className="text-xs text-muted-foreground">
          Epic → Sprint → Task. Create work only from a team&apos;s Tasks board.
        </p>
      </div>
    </PageShell>
  );
}
