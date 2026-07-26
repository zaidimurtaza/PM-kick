"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import { LoadingState, AccessDenied } from "@/components/ui";
import { PAGE_META } from "@/lib/page-meta";
import { CalendarApp, CalendarConnectBanner } from "@/components/calendar/calendar-app";
import { useUser } from "@/components/user-context";
import { canAccess } from "@/lib/rbac";
import type { Role } from "@/lib/types";

export default function CalendarPage() {
  // useSearchParams must sit under a Suspense boundary for static prerender.
  return (
    <Suspense fallback={<LoadingState />}>
      <CalendarPageInner />
    </Suspense>
  );
}

function CalendarPageInner() {
  const { user, loading: userLoading } = useUser();
  const params = useSearchParams();
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const connected = params.get("connected");
    const err = params.get("error");
    if (!connected && !err) return;
    queueMicrotask(() => {
      if (connected === "1") setToast("Google Calendar connected successfully");
      else if (err) setToast(`Connection failed: ${err.replace(/_/g, " ")}`);
    });
  }, [params]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  if (userLoading) return <LoadingState />;
  const role = (user?.role ?? "viewer") as Role;
  if (!user || !canAccess(role, "calendar")) return <AccessDenied />;

  return (
    <PageShell meta={PAGE_META.calendar} fullBleed contentClassName="flex min-h-0 flex-1 flex-col overflow-hidden p-0">
      {toast && (
        <div className="shrink-0 border-b border-[hsl(var(--amber)/0.3)] bg-[hsl(var(--amber)/0.08)] px-4 py-2 text-center text-sm text-foreground sm:px-5">
          {toast}
        </div>
      )}
      <CalendarConnectBanner />
      <CalendarApp />
    </PageShell>
  );
}
