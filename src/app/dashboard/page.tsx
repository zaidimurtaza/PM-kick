"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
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

export default function DashboardPage() {
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  useEffect(() => {
    fetch("/api/dashboard")
      .then(r => { if (r.status === 403) { setForbidden(true); throw new Error(); } return r.json(); })
      .then(d => { setTeams(d.teams || []); setHealth(d.health); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState />;
  if (forbidden) return <AccessDenied />;

  return (
    <PageShell meta={PAGE_META.dashboard}>
      <div className="space-y-6 py-4">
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
