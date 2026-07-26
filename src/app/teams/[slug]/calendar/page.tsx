"use client";

import { useEffect, useState } from "react";
import { PageShell } from "@/components/page-shell";
import { LoadingState, AccessDenied } from "@/components/ui";
import { CalendarApp, CalendarConnectBanner } from "@/components/calendar/calendar-app";
import { useUser } from "@/components/user-context";
import { canAccess } from "@/lib/rbac";
import type { Role } from "@/lib/types";

export default function TeamCalendarPage({ params }: { params: Promise<{ slug: string }> }) {
  const { user, loading: userLoading } = useUser();
  const [slug, setSlug] = useState<string>("");
  const [team, setTeam] = useState<{ id: string; name: string } | null>(null);
  const [forbidden, setForbidden] = useState(false);

  useEffect(() => {
    params.then(p => setSlug(p.slug));
  }, [params]);

  useEffect(() => {
    if (!slug) return;
    fetch("/api/teams")
      .then(r => r.ok ? r.json() : { teams: [] })
      .then(d => {
        const t = (d.teams ?? []).find((x: { slug: string }) => x.slug === slug);
        if (t) setTeam({ id: t.id, name: t.name });
        else setForbidden(true);
      })
      .catch(() => setForbidden(true));
  }, [slug]);

  if (userLoading || !slug) return <LoadingState />;
  const role = (user?.role ?? "viewer") as Role;
  if (!user || !canAccess(role, "teams")) return <AccessDenied />;
  if (forbidden) return <AccessDenied />;

  return (
    <PageShell
      meta={{
        title: team ? `${team.name} Calendar` : "Team Calendar",
        subtitle: "See who's available and schedule team meetings",
        guide: "View the full team's schedule. Each person's events appear in their color when they've connected Google Calendar.",
        steps: [
          "Connect your Google Calendar to share availability",
          "Filter by specific team members using the People dropdown",
          "Click any slot to schedule a meeting and invite the team",
        ],
      }}
      fullBleed
      contentClassName="flex min-h-0 flex-1 flex-col overflow-hidden p-0"
    >
      <CalendarConnectBanner />
      <CalendarApp teamSlug={slug} teamId={team?.id} teamName={team?.name} />
    </PageShell>
  );
}
